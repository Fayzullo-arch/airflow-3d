// K: dims = nx, ny, nz, n; y = ankle, head, top, first cell above the floor (y index); a = factor to m/s (dx / dt), sampling interval (s), tau (s), 0
// dr = tMax (C), vMin (m/s), exponent, a; lim = b, DR limit (%), dT limit (K), floor limit (C)
const K_WGSL = `
struct K { dims: vec4u, y: vec4u, a: vec4f, dr: vec4f, lim: vec4f }
@group(0) @binding(0) var<uniform> k: K;
fn at(x: u32, y: u32, z: u32) -> u32 { return x + k.dims.x * (y + k.dims.y * z); }
fn fluid(f: u32) -> bool { return (f & 7u) == 0u; }
fn draft(c: vec4f) -> f32 {
  let v = c.x;
  if (c.w <= 0.0 || v <= k.dr.y || c.z >= k.dr.x) { return 0.0; }
  let tu = 100.0 * sqrt(max(0.0, c.y - v * v)) / v;
  return min(100.0, (k.dr.x - c.z) * pow(v - k.dr.y, k.dr.z) * (k.dr.w * v * tu + k.lim.x));
}
fn strat(x: u32, z: u32) -> f32 {
  let lo = at(x, k.y.x, z);
  let hi = at(x, k.y.y, z);
  if (!fluid(flags[lo]) || !fluid(flags[hi]) || cs[lo].w <= 0.0 || cs[hi].w <= 0.0) { return -1e3; }
  return cs[hi].z - cs[lo].z;
}
fn cold(x: u32, z: u32) -> f32 {
  let i = at(x, k.y.w, z);
  if (!fluid(flags[i]) || cs[i].w <= 0.0) { return -1e3; }
  return k.lim.w - cs[at(x, max(k.y.w, 1u) - 1u, z)].z;
}`;

// cs: for each cell (<|u|> m/s, <|u|^2>, <T> C, collected time s)
export const ACC_WGSL = `
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read_write> cs: array<vec4f>;
@group(0) @binding(3) var<storage, read> mac: array<vec4f>;
@group(0) @binding(4) var<storage, read> tin: array<f32>;
${K_WGSL}
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= k.dims.xyz)) { return; }
  let i = at(g.x, g.y, g.z);
  if (!fluid(flags[i])) {
    if (g.y + 1u == k.y.w) { cs[i] = vec4f(0.0, 0.0, tin[i], 0.0); } // temperature of the floor surface
    return;
  }
  let s = length(mac[i].xyz) * k.a.x;
  let t = tin[i];
  let c = cs[i];
  let held = c.w + k.a.y;
  let w = max(k.a.y / k.a.z, k.a.y / held);
  var next = vec4f(mix(c.xyz, vec3f(s, s * s, t), w), min(held, 1e9));
  if (any(next != next) || any(abs(next.xyz) > vec3f(1e6))) { next = vec4f(s, s * s, t, k.a.y); }
  cs[i] = next;
}`;

// out: 0 band cells, 1 DR > limit, 2 columns, 3 dT > limit, 4 floor columns, 5 cold floor, 6 max DR, 7 max dT, 8 min floor T + 300, 9 max collected time (f32 bits)
export const STATS_WGSL = `
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read> cs: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> out: array<atomic<u32>, 10>;
${K_WGSL}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= k.dims.x || g.y >= k.dims.z) { return; }
  var band = 0u;
  var hot = 0u;
  var peak = 0.0;
  var held = 0.0;
  for (var y = k.y.x; y <= k.y.z && y < k.dims.y; y++) {
    let i = at(g.x, y, g.y);
    if (!fluid(flags[i])) { continue; }
    let d = draft(cs[i]);
    band++;
    if (d > k.lim.y) { hot++; }
    peak = max(peak, d);
    held = max(held, cs[i].w);
  }
  if (band > 0u) {
    atomicAdd(&out[0], band);
    atomicAdd(&out[1], hot);
    atomicMax(&out[6], bitcast<u32>(peak));
    atomicMax(&out[9], bitcast<u32>(held));
  }
  let dt = strat(g.x, g.y);
  if (dt > -1e2) {
    atomicAdd(&out[2], 1u);
    if (dt > k.lim.z) { atomicAdd(&out[3], 1u); }
    atomicMax(&out[7], bitcast<u32>(max(0.0, dt)));
  }
  let c = cold(g.x, g.y);
  if (c > -1e2) {
    atomicAdd(&out[4], 1u);
    if (c > 0.0) { atomicAdd(&out[5], 1u); }
    atomicMin(&out[8], bitcast<u32>(k.lim.w - c + 300.0));
  }
}`;

// Scan for the conclusion: a = mean (|u|, |u|^2, T), share of fluid cells; u = mean temperature of the solid surface cells, 1 if there are any
export const SCAN_WGSL = `
struct Cell { a: vec4f, u: vec4f }
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read> cs: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(4) var<uniform> vp: vec4u;
@group(0) @binding(5) var<storage, read> tin: array<f32>;
${K_WGSL}
fn open(x: u32, y: u32, z: u32) -> bool { return x < k.dims.x && y < k.dims.y && z < k.dims.z && fluid(flags[at(x, y, z)]); }
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vp.xyz)) { return; }
  var v = vec3f(0.0);
  var s = vec2f(0.0);
  var n = 0.0;
  var all = 0.0;
  for (var dz = 0u; dz < vp.w; dz++) { for (var dy = 0u; dy < vp.w; dy++) { for (var dx = 0u; dx < vp.w; dx++) {
    let q = g * vp.w + vec3u(dx, dy, dz);
    if (any(q >= k.dims.xyz)) { continue; }
    let i = at(q.x, q.y, q.z);
    all += 1.0;
    if (fluid(flags[i])) { if (cs[i].w > 0.0) { v += cs[i].xyz; n += 1.0; } continue; }
    if (open(q.x + 1u, q.y, q.z) || open(q.x - 1u, q.y, q.z) || open(q.x, q.y + 1u, q.z) || open(q.x, q.y - 1u, q.z) || open(q.x, q.y, q.z + 1u) || open(q.x, q.y, q.z - 1u)) { s += vec2f(tin[i], 1.0); }
  } } }
  cells[g.x + vp.x * (g.y + vp.y * g.z)] = Cell(vec4f(v / max(n, 1.0), n / max(all, 1.0)), vec4f(s.x / max(s.y, 1.0), min(s.y, 1.0), 0.0, 0.0));
}`;

// Volume: vp = coarse grid (cx, cy, cz) and factor f; a = (max DR %, max dT K, max coldness K, solid 1), u = 0
export const VOLUME_WGSL = `
struct Cell { a: vec4f, u: vec4f }
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read> cs: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(4) var<uniform> vp: vec4u;
${K_WGSL}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vp.xyz)) { return; }
  var v = vec3f(-1e3);
  var n = 0u;
  for (var dz = 0u; dz < vp.w; dz++) { for (var dy = 0u; dy < vp.w; dy++) { for (var dx = 0u; dx < vp.w; dx++) {
    let q = g * vp.w + vec3u(dx, dy, dz);
    if (any(q >= k.dims.xyz)) { continue; }
    let i = at(q.x, q.y, q.z);
    if (!fluid(flags[i])) { continue; }
    n++;
    if (q.y >= k.y.x && q.y <= k.y.z) { v.x = max(v.x, draft(cs[i])); }
    if (q.y >= k.y.x && q.y <= k.y.y) { v.y = max(v.y, strat(q.x, q.z)); }
    if (q.y >= k.y.w && q.y <= k.y.x) { v.z = max(v.z, cold(q.x, q.z)); }
  } } }
  cells[g.x + vp.x * (g.y + vp.y * g.z)] = Cell(vec4f(v, select(0.0, 1.0, n == 0u)), vec4f(0.0));
}`;
