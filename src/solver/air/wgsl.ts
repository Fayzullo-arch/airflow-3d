import physics from '../../../config/physics.json';

// A: dims = nx, ny, nz, n; y = lower and upper row of the band, number of source cells, 0; a = time of a dust step (s), laminar D (lattice / step), k / Sc_t, k (flow steps);
// l1, l2 = level 1 and 2 limits: CO2 (above outdoor, ppm), age (s), PM2.5; l1.w = CO2 clamp; v = extra clock time (s), k CO2, k age (1/s), source (ppm / s)
// air: x = CO2 above outdoor air (ppm), y = age of air (s). Tot.m = mean CO2, mean age, number of fluid cells
const HEAD = `
struct A { dims: vec4u, y: vec4u, a: vec4f, l1: vec4f, l2: vec4f, v: vec4f }
struct Tot { a: vec4f, b: vec4f, c: vec4f, m: vec4f }
struct Surf { th: vec4f, uw: vec4f, wa: vec4f, wb: vec4f }
struct DSurf { k: vec4f, cin: vec4f, ex: vec4f }
const FACE_K = ${physics.room.fans.faceK.toFixed(4)};
const DIR = array<vec3i, 6>(vec3i(1, 0, 0), vec3i(-1, 0, 0), vec3i(0, 1, 0), vec3i(0, -1, 0), vec3i(0, 0, 1), vec3i(0, 0, -1));
@group(0) @binding(0) var<uniform> k: A;
fn cell(s: vec3i) -> u32 {
  let d = vec3i(k.dims.xyz);
  let w = (s + d) % d;
  return u32(w.x) + k.dims.x * (u32(w.y) + k.dims.y * u32(w.z));
}
fn grade(v: vec3f) -> f32 {
  let q = select(1.0 + (v - k.l1.xyz) / (k.l2.xyz - k.l1.xyz), v / k.l1.xyz, v < k.l1.xyz);
  return max(q.x, max(q.y, q.z));
}`;

export const MOVE_WGSL = `${HEAD}
@group(0) @binding(1) var<storage, read> src: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec2f>;
@group(0) @binding(3) var<storage, read> mac: array<vec4f>;
@group(0) @binding(4) var<storage, read> flags: array<u32>;
@group(0) @binding(5) var<storage, read> dsurf: array<DSurf>;
@group(0) @binding(6) var<storage, read> surf: array<Surf>;
@group(0) @binding(7) var<storage, read> sup: array<vec2f>; // air leaving through a face (mean of the air drawn in by the device; 0 for outdoor air; its own value at a neighboring room link)
@group(0) @binding(8) var<storage, read> tot: Tot;
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= k.dims.xyz)) { return; }
  let i = g.x + k.dims.x * (g.y + k.dims.y * g.z);
  if ((flags[i] & 7u) != 0u) { return; }
  let ci = src[i];
  let mi = mac[i];
  var d = vec2f(0.0);
  var div = 0.0;
  for (var q = 0u; q < 6u; q++) {
    let e = DIR[q];
    let a = q / 2u;
    let s = f32(1 - 2 * i32(q % 2u));
    let j = cell(vec3i(g) + e);
    let fj = flags[j];
    let kind = fj & 7u;
    if (kind == 0u) {
      let mj = mac[j];
      let un = 0.5 * (mi[a] + mj[a]) * s * k.a.w;
      let cj = src[j];
      var cu = ci;
      var cd = cj;
      var far = cell(vec3i(g) - e);
      if (un <= 0.0) {
        cu = cj;
        cd = ci;
        far = cell(vec3i(g) + 2 * e);
      }
      var phi = vec2f(0.0);
      if ((flags[far] & 7u) == 0u) {
        let a1 = cu - src[far];
        let b1 = cd - cu;
        let ok = a1 * b1 > vec2f(0.0);
        phi = select(vec2f(0.0), 2.0 * a1 * b1 / select(vec2f(1.0), a1 + b1, ok), ok);
      }
      d += -un * (cu + 0.5 * phi) + (k.a.y + 0.5 * (mi.w + mj.w) * k.a.z) * (cj - ci);
      div += un;
    } else if (kind == 2u) {
      let un = mi[a] * s * k.a.w;
      d -= max(0.0, un) * ci + min(0.0, un) * sup[fj >> 8u];
      div += un;
    } else {
      let ds = dsurf[fj >> 8u].k;
      let sw = surf[fj >> 8u].uw.xyz;
      let fin = -dot(sw, vec3f(e));
      let lim = FACE_K * length(sw);
      let gin = select(0.0, ds.z, -fin > lim);
      let gout = select(0.0, ds.w, fin > lim);
      d += gout * sup[fj >> 8u] - gin * ci;
      div += gin - gout;
    }
  }
  var next = ci + d + tot.m.xy * div + vec2f(0.0, k.a.x);
  if (any(next != next) || any(abs(next) > vec2f(1e9))) { next = tot.m.xy; }
  dst[i] = next;
}`;

// list: cell, CO2 to add (ppm / step, f32 bits)
export const EMIT_WGSL = `${HEAD}
@group(0) @binding(1) var<storage, read_write> air: array<vec2f>;
@group(0) @binding(2) var<storage, read> list: array<vec2u>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= k.y.z) { return; }
  let c = air[list[g.x].x];
  if (c.x < k.l1.w) { air[list[g.x].x] = vec2f(c.x + bitcast<f32>(list[g.x].y), c.y); }
}`;

// loops: list start, count, first face of the device, number of parts; faces: cell, face, direction (DIR)
export const LOOP_WGSL = `${HEAD}
@group(0) @binding(1) var<storage, read> air: array<vec2f>;
@group(0) @binding(2) var<storage, read> faces: array<vec4u>;
@group(0) @binding(3) var<storage, read> loops: array<vec4u>;
@group(0) @binding(4) var<storage, read> dsurf: array<DSurf>;
@group(0) @binding(5) var<storage, read> surf: array<Surf>;
@group(0) @binding(6) var<storage, read_write> sup: array<vec2f>;
@group(0) @binding(7) var<storage, read> tot: Tot;
var<workgroup> part: array<vec3f, 64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) me: u32) {
  let l = loops[w.x];
  var sum = vec3f(0.0);
  for (var q = me; q < l.y; q += 64u) {
    let f = faces[l.x + q];
    let sw = surf[f.y].uw.xyz;
    let g = select(0.0, dsurf[f.y].k.z, dot(sw, vec3f(DIR[f.z])) > FACE_K * length(sw));
    sum += vec3f(g * air[f.x], g);
  }
  part[me] = sum;
  workgroupBarrier();
  if (me != 0u) { return; }
  var all = vec3f(0.0);
  for (var q = 0u; q < 64u; q++) { all += part[q]; }
  let mean = select(tot.m.xy, all.xy / max(all.z, 1e-30), all.z > 0.0);
  for (var q = 0u; q < l.w; q++) { sup[l.z + q] = mean; }
}`;

// rows: a sum for each (y, z) row (difference from the mean, for f32 accuracy); a = CO2, age, fluid cells, band cells; b = those above the limit: CO2, age, dust, level 2; c = largest values in the band and the level
export const ROW_WGSL = `${HEAD}
struct Row { a: vec4f, b: vec4f, c: vec4f }
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read> air: array<vec2f>;
@group(0) @binding(3) var<storage, read> dust: array<vec2f>;
@group(0) @binding(4) var<storage, read_write> rows: array<Row>;
@group(0) @binding(5) var<storage, read> tot: Tot;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= k.dims.y || g.y >= k.dims.z) { return; }
  var r = Row(vec4f(0.0), vec4f(0.0), vec4f(0.0));
  let band = g.x >= k.y.x && g.x <= k.y.y;
  for (var x = 0u; x < k.dims.x; x++) {
    let i = x + k.dims.x * (g.x + k.dims.y * g.y);
    if ((flags[i] & 7u) != 0u) { continue; }
    r.a += vec4f(air[i] - tot.m.xy, 1.0, select(0.0, 1.0, band));
    if (!band) { continue; }
    let v = vec3f(air[i], dust[i].x);
    let s = grade(v);
    r.b += select(vec4f(0.0), vec4f(1.0), vec4<bool>(v >= k.l1.xyz, s >= 2.0));
    r.c = max(r.c, vec4f(v, s));
  }
  rows[g.x + k.dims.y * g.y] = r;
}`;

export const TOTAL_WGSL = `${HEAD}
struct Row { a: vec4f, b: vec4f, c: vec4f }
@group(0) @binding(1) var<storage, read> rows: array<Row>;
@group(0) @binding(2) var<storage, read_write> tot: Tot;
var<workgroup> part: array<Row, 64>;
@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) me: u32) {
  var r = Row(vec4f(0.0), vec4f(0.0), vec4f(0.0));
  for (var q = me; q < k.dims.y * k.dims.z; q += 64u) { r.a += rows[q].a; r.b += rows[q].b; r.c = max(r.c, rows[q].c); }
  part[me] = r;
  workgroupBarrier();
  if (me != 0u) { return; }
  for (var q = 1u; q < 64u; q++) { r.a += part[q].a; r.b += part[q].b; r.c = max(r.c, part[q].c); }
  tot.a = r.a;
  tot.b = r.b;
  tot.c = r.c;
  tot.m = vec4f(tot.m.xy + r.a.xy / max(r.a.z, 1.0), r.a.z, 0.0);
}`;

// Accelerated clock (PHYSICS.md 9): balance over the room, the local share follows the age of air
export const AHEAD_WGSL = `${HEAD}
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read_write> air: array<vec2f>;
@group(0) @binding(3) var<storage, read> tot: Tot;
fn grown(m: f32, rate: f32, gain: f32) -> f32 {
  let e = exp(-rate * k.v.x);
  return m * e + gain * select(k.v.x, (1.0 - e) / rate, rate * k.v.x > 1e-4);
}
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= k.dims.xyz)) { return; }
  let i = g.x + k.dims.x * (g.y + k.dims.y * g.z);
  if ((flags[i] & 7u) != 0u) { return; }
  let m = tot.m.xy;
  let to = vec2f(min(k.l1.w, grown(m.x, k.v.y, k.v.w)), grown(m.y, k.v.z, 1.0));
  let c = air[i];
  let share = select(1.0, c.y / m.y, m.y > 1.0);
  air[i] = vec2f(select(c.x * to.x / max(m.x, 1e-6), c.x + (to.x - m.x) * share, to.x >= m.x), select(to.y, c.y * to.y / m.y, m.y > 1.0));
}`;

// heads: cells of the breathing zone; spans: start, count; out: mean CO2, age, PM2.5, count
export const BREATH_WGSL = `${HEAD}
@group(0) @binding(1) var<storage, read> heads: array<u32>;
@group(0) @binding(2) var<storage, read> spans: array<vec2u>;
@group(0) @binding(3) var<storage, read> air: array<vec2f>;
@group(0) @binding(4) var<storage, read> dust: array<vec2f>;
@group(0) @binding(5) var<storage, read_write> out: array<vec4f>;
var<workgroup> part: array<vec4f, 64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) me: u32) {
  let s = spans[w.x];
  var sum = vec4f(0.0);
  for (var q = me; q < s.y; q += 64u) { let i = heads[s.x + q]; sum += vec4f(air[i], dust[i].x, 1.0); }
  part[me] = sum;
  workgroupBarrier();
  if (me != 0u) { return; }
  for (var q = 1u; q < 64u; q++) { sum += part[q]; }
  out[w.x] = vec4f(sum.xyz / max(sum.w, 1.0), sum.w);
}`;

// Volume (a volumeWorker cell): vp = coarse grid and factor; a = level (-1000 outside the band), CO2, age, solid 1; u.x = PM2.5
export const FOG_WGSL = `${HEAD}
struct Cell { a: vec4f, u: vec4f }
@group(0) @binding(1) var<storage, read> flags: array<u32>;
@group(0) @binding(2) var<storage, read> air: array<vec2f>;
@group(0) @binding(3) var<storage, read> dust: array<vec2f>;
@group(0) @binding(4) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(5) var<uniform> vp: vec4u;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vp.xyz)) { return; }
  var v = vec4f(-1e3, 0.0, 0.0, 0.0);
  var n = 0u;
  for (var dz = 0u; dz < vp.w; dz++) { for (var dy = 0u; dy < vp.w; dy++) { for (var dx = 0u; dx < vp.w; dx++) {
    let q = g * vp.w + vec3u(dx, dy, dz);
    if (any(q >= k.dims.xyz)) { continue; }
    let i = q.x + k.dims.x * (q.y + k.dims.y * q.z);
    if ((flags[i] & 7u) != 0u) { continue; }
    n++;
    if (q.y < k.y.x || q.y > k.y.y) { continue; }
    let c = vec3f(air[i], dust[i].x);
    v = max(v, vec4f(grade(c), c));
  } } }
  cells[g.x + vp.x * (g.y + vp.y * g.z)] = Cell(vec4f(v.xyz, select(0.0, 1.0, n == 0u)), vec4f(v.w, 0.0, 0.0, 0.0));
}`;

// When the quality changes: trilinear from the old grid (cp.b = shift in old cells, w = dx_new / dx_old; cp.od = old size), the mean if there is no fluid neighbor
export const CARRY_WGSL = `${HEAD}
struct CP { od: vec4u, b: vec4f }
@group(0) @binding(1) var<storage, read> oflag: array<u32>;
@group(0) @binding(2) var<storage, read> old: array<vec2f>;
@group(0) @binding(3) var<storage, read> otot: Tot;
@group(0) @binding(4) var<storage, read_write> air: array<vec2f>;
@group(0) @binding(5) var<uniform> cp: CP;
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= k.dims.xyz)) { return; }
  let f = vec3f(g) * cp.b.w + cp.b.xyz;
  let f0 = floor(f);
  var sum = vec3f(0.0);
  for (var q = 0u; q < 8u; q++) {
    let d = vec3f(f32(q & 1u), f32((q >> 1u) & 1u), f32(q >> 2u));
    let o = vec3i(f0 + d);
    if (any(o < vec3i(0)) || any(o >= vec3i(cp.od.xyz))) { continue; }
    let i = u32(o.x) + cp.od.x * (u32(o.y) + cp.od.y * u32(o.z));
    if ((oflag[i] & 7u) != 0u) { continue; }
    let w = mix(1.0 - (f - f0), f - f0, d);
    sum += vec3f(old[i], 1.0) * max(1e-6, w.x * w.y * w.z);
  }
  air[g.x + k.dims.x * (g.y + k.dims.y * g.z)] = select(otot.m.xy, sum.xy / max(sum.z, 1e-30), sum.z > 0.0);
}`;

// A cell opened when a person moves: the value comes from the nearest air cell (list from carry/fill.ts)
export const FILL_WGSL = `
@group(0) @binding(0) var<storage, read> list: array<vec2u>;
@group(0) @binding(1) var<storage, read_write> f: array<vec2f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x < arrayLength(&list)) { f[list[g.x].x] = f[list[g.x].y]; }
}`;
