import physics from '../../../config/physics.json';
import { CX, CY, CZ, OPP, WT } from '../lbmProbe';

const { hc } = physics.walls;
export const HEAD = `
struct P { dims: vec4u, a: vec4f, b: vec4f, c: vec4f, d: vec4f, e: vec4f, f: vec4f }
struct Surf { th: vec4f, uw: vec4f, wa: vec4f, wb: vec4f }
const C = array<vec3i, 19>(${CX.map((cx, q) => `vec3i(${cx}, ${CY[q]}, ${CZ[q]})`).join(', ')});
const W = array<f32, 19>(${WT.map((w) => w.toPrecision(9)).join(', ')});
const FACE_K = ${physics.room.fans.faceK.toFixed(4)};
const W_BULK = ${physics.lbm.rates.bulk.toFixed(4)};
const W_ODD = ${physics.lbm.rates.odd.toFixed(4)};
const W_HIGH = ${physics.lbm.rates.high.toFixed(4)};
const OPP = array<u32, 19>(${OPP.map((o) => `${o}u`).join(', ')});
// dims = nx, ny, nz, n; a = tau0, les, gBeta (lattice), tRef (C); b = alpha0, 1/Pr_t, yRef (cell), zeta (port loss); c = tBadMin, tBadMax (C), uBad^2, W/(m2 K) -> lattice
// dust: d = breathing zone y0, y1, source y1 (cell), k (flow steps / dust step); e = vsF, vsC, vt (lattice / dust step), 1/Sc_t; f = source F, C (ug/m3 / dust step), cRef F, C (ug/m3)
@group(0) @binding(0) var<uniform> p: P;
fn hconv(ey: i32, d: f32) -> f32 { return select(select(${hc.down.toFixed(4)}, ${hc.up.toFixed(4)}, f32(ey) * d < 0.0), ${hc.side.toFixed(4)}, ey == 0); } // ey: from the surface to the air, d = T_air - T_surface
fn cell(s: vec3i) -> u32 {
  let d = vec3i(p.dims.xyz);
  let w = (s + d) % d;
  return u32(w.x) + p.dims.x * (u32(w.y) + p.dims.y * u32(w.z));
}`;

// HF = storage type of the distributions: f16 (half the memory traffic) or f32; the calculation is in f32
export const flowWgsl = (half: boolean): string => `${half ? 'enable f16;\nalias HF = f16;' : 'alias HF = f32;'}
${HEAD}
@group(0) @binding(1) var<storage, read> src: array<HF>; // h = f - w, SoA: h[q * n + x + nx * (y + ny * z)]
@group(0) @binding(2) var<storage, read_write> dst: array<HF>;
@group(0) @binding(3) var<storage, read> tin: array<f32>; // temperature, C
@group(0) @binding(4) var<storage, read_write> mac: array<vec4f>; // u (lattice), nu_t (lattice)
@group(0) @binding(5) var<storage, read> flags: array<u32>; // lowest 3 bits: 0 FLUID, 1 SOLID, 2 PORT; 8 = a PORT open to a neighboring room; >> 8 = face index
@group(0) @binding(6) var<storage, read> surf: array<Surf>; // th = T_s (C), G (lattice), Q (K/step/face; for PORT wind pressure, an addition to density), zeta (port); uw = wall or blowing velocity (lattice), w = transfer through the face (lattice / step; + draws, - blows)
// wa = dt_wall / C (3 layers, m2 K / W; 0 = no capacity), light on the surface (W/m2); wb = K12, K23, K3 (W/(m2 K)), T_out (C)
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= p.dims.xyz)) { return; }
  let n = p.dims.w;
  let i = g.x + p.dims.x * (g.y + p.dims.y * g.z);
  if ((flags[i] & 7u) != 0u) { return; }
  let ub = mac[i].xyz;
  let ub2 = dot(ub, ub);
  var f: array<f32, 19>;
  var drho = 0.0;
  var m = vec3f(0.0);
  var rs = 0.0;
  var rb = 0.0;
  var jb = vec3f(0.0);
  for (var q = 0u; q < 19u; q++) {
    let c = vec3f(C[q]);
    let j = cell(vec3i(g) - C[q]);
    let fj = flags[j];
    let kind = fj & 7u;
    var v: f32;
    if (kind == 0u) {
      v = f32(src[q * n + j]);
    } else if (kind == 1u) {
      let uw = surf[fj >> 8u].uw;
      v = f32(src[OPP[q] * n + i]);
      if (uw.w == 0.0) {
        v += 6.0 * W[q] * dot(c, uw.xyz);
      } else if (q < 7u && -sign(uw.w) * dot(c, uw.xyz) > FACE_K * length(uw.xyz)) {
        if (uw.w > 0.0) { rs += uw.w; } else { rb -= uw.w; jb -= uw.w * uw.xyz; }
      }
    } else {
      let cb = dot(c, ub);
      let sf = surf[fj >> 8u].th;
      let rw = 1.0 + 3.0 * p.a.z * (sf.x - p.a.w) * (f32(i32(g.y) - C[q].y) - p.b.z) - 1.5 * (p.b.w + sf.w) * cb * abs(cb) + sf.z;
      v = -f32(src[OPP[q] * n + i]) + 2.0 * W[q] * (rw * (1.0 + 4.5 * cb * cb - 1.5 * ub2) - 1.0);
    }
    f[q] = v;
    drho += v;
    m += v * c;
  }
  if (rs + rb > 0.0) {
    let cut = rs / (1.0 + drho);
    for (var q = 0u; q < 19u; q++) { f[q] = f[q] * (1.0 - cut) + W[q] * (rb - cut + 3.0 * dot(vec3f(C[q]), jb)); }
    drho += rb - rs;
    m = m * (1.0 - cut) + jb;
  }
  let rho = 1.0 + drho;
  let fy = rho * p.a.z * (tin[i] - p.a.w);
  let u = (m + vec3f(0.0, 0.5 * fy, 0.0)) / rho;
  let usq = dot(u, u);
  var neq: array<f32, 19>;
  var pd = vec3f(0.0);
  var po = vec3f(0.0);
  for (var q = 0u; q < 19u; q++) {
    let c = vec3f(C[q]);
    let cu = dot(c, u);
    let e = f[q] - W[q] * (drho + rho * (3.0 * cu + 4.5 * cu * cu - 1.5 * usq));
    neq[q] = e;
    pd += e * c * c;
    po += e * vec3f(c.x * c.y, c.y * c.z, c.x * c.z);
  }
  let pin = sqrt(dot(pd, pd) + 2.0 * dot(po, po));
  let tau = 0.5 * (p.a.x + sqrt(p.a.x * p.a.x + p.a.y * pin / rho));
  let ws = 1.0 / tau;
  let tr = (pd.x + pd.y + pd.z) / 3.0;
  let gt = 2.0 * u.y * fy / 3.0;
  let cd = (W_HIGH - ws) * (pd - tr) + (W_HIGH - W_BULK) * tr + (1.0 - 0.5 * ws) * (vec3f(0.0, 3.0 * gt, 0.0) - gt) + (1.0 - 0.5 * W_BULK) * gt;
  let co = (W_HIGH - ws) * po + (1.0 - 0.5 * ws) * fy * vec3f(u.x, u.z, 0.0);
  for (var q = 0u; q < 19u; q++) {
    let c = vec3f(C[q]);
    let e = neq[q];
    let o = neq[OPP[q]];
    let sec = dot(c * c - 1.0 / 3.0, cd) + 2.0 * (c.x * c.y * co.x + c.y * c.z * co.y + c.x * c.z * co.z);
    dst[q * n + i] = HF(f[q] - e + 0.5 * ((1.0 - W_ODD) * (e - o) + (1.0 - W_HIGH) * (e + o)) + W[q] * (4.5 * sec + 1.5 * (2.0 - W_ODD) * c.y * fy));
  }
  mac[i] = vec4f(u, (tau - p.a.x) / 3.0);
}`;

export const TEMP_WGSL = `${HEAD}
const AX = array<vec3i, 3>(vec3i(1, 0, 0), vec3i(0, 1, 0), vec3i(0, 0, 1));
@group(0) @binding(1) var<storage, read> tsrc: array<f32>; // temperature, C
@group(0) @binding(2) var<storage, read_write> tdst: array<f32>;
@group(0) @binding(3) var<storage, read> mac: array<vec4f>;
@group(0) @binding(4) var<storage, read> flags: array<u32>;
@group(0) @binding(5) var<storage, read> surf: array<Surf>;
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= p.dims.xyz)) { return; }
  let i = g.x + p.dims.x * (g.y + p.dims.y * g.z);
  if ((flags[i] & 7u) != 0u) { return; }
  let ti = tsrc[i];
  let mi = mac[i];
  var acc = 0.0;
  var div = 0.0;
  for (var a = 0u; a < 3u; a++) {
    for (var sd = 0; sd < 2; sd++) {
      let s = 1 - 2 * sd;
      let e = AX[a] * s;
      let j = cell(vec3i(g) + e);
      let fj = flags[j];
      let kind = fj & 7u;
      if (kind == 0u) {
        let mj = mac[j];
        let un = 0.5 * (mi[a] + mj[a]) * f32(s);
        let tj = tsrc[j];
        var tu = ti;
        var td = tj;
        var k = cell(vec3i(g) - e);
        if (un <= 0.0) {
          tu = tj;
          td = ti;
          k = cell(vec3i(g) + 2 * e);
        }
        var phi = 0.0;
        if ((flags[k] & 7u) == 0u) {
          let a1 = tu - tsrc[k];
          let b1 = td - tu;
          if (a1 * b1 > 0.0) { phi = 2.0 * a1 * b1 / (a1 + b1); }
        }
        acc += -un * (tu + 0.5 * phi) + (p.b.x + 0.5 * (mi.w + mj.w) * p.b.y) * (tj - ti);
        div += un;
      } else if (kind == 2u) {
        let un = mi[a] * f32(s);
        if (un > 0.0) { acc -= un * ti; } else { acc -= un * surf[fj >> 8u].th.x; }
        div += un;
      } else {
        let sf = surf[fj >> 8u].th;
        let sw = surf[fj >> 8u].uw;
        let r = select(0.0, sw.w, -sign(sw.w) * -dot(sw.xyz, vec3f(e)) > FACE_K * length(sw.xyz));
        let lim = select(1.0, clamp((sf.x - ti) / max(sf.w, 1e-6), 0.0, 1.0), sf.w > 0.0);
        acc += sf.y * (sf.x - ti) + sf.z * lim - r * select(sf.x, ti, r > 0.0);
        if (surf[fj >> 8u].wa.x > 0.0) { acc += p.c.w * hconv(-e.y, ti - tsrc[j]) * (tsrc[j] - ti); }
        div += r;
      }
    }
  }
  tdst[i] = ti + acc + p.a.w * div;
}`;

// Section: sp = axis (0 x, 1 y, 2 z), index, width, height. x: (u, v) = (z, y); y: (x, z); z: (x, y)
export const SLICE_WGSL = `${HEAD}
struct Cell { a: vec4f, u: vec4f } // a = T (C), PM2.5, PM10 (ug/m3), type; u = velocity (lattice)
@group(0) @binding(1) var<storage, read> tsrc: array<f32>;
@group(0) @binding(2) var<storage, read> mac: array<vec4f>;
@group(0) @binding(3) var<storage, read> flags: array<u32>;
@group(0) @binding(4) var<storage, read> dustC: array<vec2f>;
@group(0) @binding(5) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(6) var<uniform> sp: vec4u;
@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= sp.z || g.y >= sp.w) { return; }
  var pos = vec3u(g.x, g.y, sp.y);
  if (sp.x == 0u) { pos = vec3u(sp.y, g.y, g.x); } else if (sp.x == 1u) { pos = vec3u(g.x, sp.y, g.y); }
  let i = pos.x + p.dims.x * (pos.y + p.dims.y * pos.z);
  let c = dustC[i];
  cells[g.x + sp.z * g.y] = Cell(vec4f(tsrc[i], c.x, c.x + c.y, f32(flags[i] & 7u)), vec4f(select(mac[i].xyz, vec3f(0.0), (flags[i] & 7u) == 1u), 0.0));
}`;

// Statistics: row (along x) -> 64 parts -> 1 record; record = count, sum T, min T, max T, sum E_k, max u^2, bad, inflow from the outer port (sum u_lat)
export const STATS_WGSL = `${HEAD}
// c = sum F, sum C, breathing zone sum F, breathing zone cells; d = settled, cleaned, net in through the port, source + infiltration (ug/m3 * cell)
// e = front, side and top faces of heaters: heat to be given and heat held back by the guard (zeta); the next two are for all faces (K / step)
struct S { a: vec4f, b: vec4f, c: vec4f, d: vec4f, e: vec4f }
struct Total { s: S, probes: array<f32, 16> } // probes = T at the thermostat points, C
const AX = array<vec3i, 3>(vec3i(1, 0, 0), vec3i(0, 1, 0), vec3i(0, 0, 1));
@group(0) @binding(1) var<storage, read> tsrc: array<f32>;
@group(0) @binding(2) var<storage, read> mac: array<vec4f>;
@group(0) @binding(3) var<storage, read> flags: array<u32>;
@group(0) @binding(4) var<storage, read_write> rows: array<S>;
@group(0) @binding(5) var<storage, read_write> parts: array<S, 64>;
@group(0) @binding(6) var<storage, read_write> total: Total;
@group(0) @binding(7) var<storage, read> probeCells: array<u32, 16>;
@group(0) @binding(8) var<storage, read> dustC: array<vec2f>;
@group(0) @binding(9) var<storage, read> dustAcc: array<vec4f>;
@group(0) @binding(10) var<storage, read> surf: array<Surf>;
fn empty() -> S { return S(vec4f(0.0, 0.0, 1e30, -1e30), vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0)); }
fn held(f: u32, t: f32, open: bool) -> vec4f {
  let q = surf[f >> 8u].th;
  if ((f & 7u) != 1u || q.w <= 0.0 || q.z <= 0.0) { return vec4f(0.0); }
  let one = vec2f(q.z, q.z * (1.0 - clamp((q.x - t) / q.w, 0.0, 1.0)));
  return vec4f(select(vec2f(0.0), one, open), one);
}
fn join(x: S, y: S) -> S {
  return S(vec4f(x.a.xy + y.a.xy, min(x.a.z, y.a.z), max(x.a.w, y.a.w)), vec4f(x.b.x + y.b.x, max(x.b.y, y.b.y), x.b.zw + y.b.zw), x.c + y.c, x.d + y.d, x.e + y.e);
}
@compute @workgroup_size(8, 8, 1)
fn rowPass(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= p.dims.y || g.y >= p.dims.z) { return; }
  var s = empty();
  let base = p.dims.x * (g.x + p.dims.y * g.y);
  for (var x = 0u; x < p.dims.x; x++) {
    let i = base + x;
    s.d += dustAcc[i]; // dust in a cell covered by a person stays in the sum too
    if ((flags[i] & 7u) != 0u) { continue; }
    let t = tsrc[i];
    let u2 = dot(mac[i].xyz, mac[i].xyz);
    if (t > p.c.x && t < p.c.y && u2 < p.c.z) {
      var inflow = 0.0;
      var heat = vec4f(0.0);
      for (var a = 0u; a < 3u; a++) {
        let e = AX[a];
        let pos = vec3i(vec3u(x, g.x, g.y));
        let up = flags[cell(pos + e)];
        let down = flags[cell(pos - e)];
        if ((up & 15u) == 2u) { inflow += max(0.0, -mac[i][a]); }
        if ((down & 15u) == 2u) { inflow += max(0.0, mac[i][a]); }
        heat += held(up, t, a != 1u) + held(down, t, true);
      }
      s = join(s, S(vec4f(1.0, t, t, t), vec4f(0.5 * u2, u2, 0.0, inflow), vec4f(0.0), vec4f(0.0), heat));
    } else {
      s.a.x += 1.0;
      s.b.z += 1.0;
    }
    let breath = f32(g.x) >= p.d.x && f32(g.x) <= p.d.y;
    s.c += vec4f(dustC[i], select(vec2f(0.0), vec2f(dustC[i].x, 1.0), breath));
  }
  rows[g.x + p.dims.y * g.y] = s;
}
@compute @workgroup_size(64)
fn partPass(@builtin(global_invocation_id) g: vec3u) {
  var s = empty();
  for (var r = g.x; r < p.dims.y * p.dims.z; r += 64u) { s = join(s, rows[r]); }
  parts[g.x] = s;
}
@compute @workgroup_size(1)
fn totalPass() {
  var s = empty();
  for (var k = 0u; k < 64u; k++) { s = join(s, parts[k]); }
  total.s = s;
  for (var k = 0u; k < 16u; k++) { total.probes[k] = tsrc[probeCells[k]]; }
}`;
