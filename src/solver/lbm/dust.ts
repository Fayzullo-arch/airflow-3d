import physics from '../../../config/physics.json';
import { KELVIN, THERMO } from '../core/reference';
import { HEAD } from './shaders';

// DSurf: k = ks, gInf, gPur, gOut (chang qadamiga; PORT yozuvida k.zw = parda ushlaydigan F, C, mkg/m3); cin = kirish konsentratsiyasi F, C (mkg/m3), tozalash ulushi, 1 / u0 (panjara birligida; 0 = tezlikka bog'liq emas);
// ex = elektr dreyfi F, C (panjara / chang qadami), termoforez a, b: havodan yuzaga konvektiv oqim = a h_c (T - T_s) + b (K / oqim qadami)
export const DEPO_WGSL = `struct DSurf { k: vec4f, cin: vec4f, ex: vec4f }
const TH = vec2f(${THERMO[0].toPrecision(9)}, ${THERMO[1].toPrecision(9)});
const KELVIN = ${KELVIN.toPrecision(9)};
fn wallK(k: f32, speed: f32, up: bool) -> f32 { return select(clamp(speed * k, ${physics.dust.wall.min.toFixed(4)}, ${physics.dust.wall.max.toFixed(4)}), 1.0, up || k <= 0.0); }
fn depoV(ds: DSurf, speed: f32, ey: i32, tC: f32, ts: f32) -> vec2f {
  let up = ey > 0;
  var v = vec2f(ds.k.x * p.e.z * wallK(ds.cin.w, speed, up)) + TH * (p.d.w * (ds.ex.z * hconv(ey, tC - ts) * (tC - ts) + ds.ex.w) / (tC + KELVIN));
  if (up) { v += p.e.xy; }
  return 0.5 * (max(v + ds.ex.xy, vec2f(0.0)) + max(v - ds.ex.xy, vec2f(0.0)));
}`;

export const DUST_WGSL = `${HEAD}
${DEPO_WGSL}
const AX = array<vec3i, 3>(vec3i(1, 0, 0), vec3i(0, 1, 0), vec3i(0, 0, 1));
@group(0) @binding(1) var<storage, read> csrc: array<vec2f>; // F, C konsentratsiya, mkg/m3
@group(0) @binding(2) var<storage, read_write> cdst: array<vec2f>;
@group(0) @binding(3) var<storage, read> mac: array<vec4f>;
@group(0) @binding(4) var<storage, read> flags: array<u32>;
@group(0) @binding(5) var<storage, read> dsurf: array<DSurf>;
@group(0) @binding(6) var<storage, read_write> acc: array<vec4f>;
@group(0) @binding(7) var<storage, read> surf: array<Surf>; // uw: ventilyator yo'nalishi (so'rish / chiqish yuzasi) // cho'kkan, tozalangan, port, manba + infiltratsiya (F + C)
@group(0) @binding(8) var<storage, read> tsrc: array<f32>; // joriy harorat, C
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= p.dims.xyz)) { return; }
  let i = g.x + p.dims.x * (g.y + p.dims.y * g.z);
  if ((flags[i] & 7u) != 0u) { return; }
  let ci = csrc[i];
  let mi = mac[i];
  let k = p.d.w;
  let d0 = (p.a.x - 0.5) / 3.0 * p.e.w * k;
  var d = vec2f(0.0);
  var tot = vec4f(0.0);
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
        let un = 0.5 * (mi[a] + mj[a]) * f32(s) * k;
        let cj = csrc[j];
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
          let a1 = cu - csrc[far];
          let b1 = cd - cu;
          let ok = a1 * b1 > vec2f(0.0);
          phi = select(vec2f(0.0), 2.0 * a1 * b1 / select(vec2f(1.0), a1 + b1, ok), ok);
        }
        d += -un * (cu + 0.5 * phi) + (d0 + 0.5 * (mi.w + mj.w) * p.e.w * k) * (cj - ci);
        div += un;
        if (a == 1u) {
          if (s > 0) { d += p.e.xy * cj; } else { d -= p.e.xy * ci; }
        }
      } else if (kind == 2u) {
        let un = mi[a] * f32(s) * k;
        var cf = ci;
        var cap = vec2f(0.0);
        if (un <= 0.0) {
          cf = dsurf[fj >> 8u].cin.xy;
          cap = -un * dsurf[fj >> 8u].k.zw;
        }
        tot += vec4f(cap.x + cap.y, 0.0, 0.0, cap.x + cap.y);
        let flux = -un * cf;
        d += flux;
        div += un;
        tot.z += flux.x + flux.y;
      } else {
        let ds = dsurf[fj >> 8u];
        let loss = depoV(ds, length(mi.xyz), -e.y, tsrc[i], tsrc[j]) * ci;
        let leak = ds.k.y * (ds.cin.xy - ci);
        let sw = surf[fj >> 8u].uw.xyz;
        let fin = -dot(sw, vec3f(e));
        let inl = select(0.0, 1.0, -fin > FACE_K * length(sw));
        let outl = select(0.0, 1.0, fin > FACE_K * length(sw));
        let clean = inl * ds.k.z * ci - outl * ds.k.w * ((1.0 - ds.cin.z) * p.f.zw + ds.cin.xy);
        d += leak - loss - clean;
        div += inl * ds.k.z - outl * ds.k.w;
        tot += vec4f(loss.x + loss.y, clean.x + clean.y, 0.0, leak.x + leak.y);
      }
    }
  }
  if (g.y >= 1u && f32(g.y) <= p.d.z) {
    d += p.f.xy;
    tot.w += p.f.x + p.f.y;
  }
  let fix = p.f.zw * div;
  tot.z += fix.x + fix.y;
  cdst[i] = ci + d + fix;
  acc[i] += tot;
}`;

// Ko'chirish: eski to'rdan yangisiga uch chiziqli interpolatsiya (CPU etalon: carry/carry.ts carryState); h = muvozanat (u), cho'kkan chang eng yaqin katakdan
export const carryWgsl = (half: boolean): string => `${half ? 'enable f16;\nalias HF = f16;' : 'alias HF = f32;'}
${HEAD}
struct CP { od: vec4u, b: vec4f, m: vec4f, s: vec4f } // od = eski nx, ny, nz; b = siljish (eski katak), w = dx_yangi / dx_eski; m = o'rtacha T, F, C, tezlik ko'paytmasi; s = cho'kkan chang ko'paytmasi
struct Hit { o: i32, w: f32 }
const REACH = ${physics.walls.carryReach};
@group(0) @binding(1) var<storage, read> ot: array<f32>;
@group(0) @binding(2) var<storage, read> om: array<vec4f>;
@group(0) @binding(3) var<storage, read> oflag: array<u32>;
@group(0) @binding(4) var<storage, read> nf: array<u32>;
@group(0) @binding(5) var<storage, read_write> nt: array<f32>;
@group(0) @binding(6) var<storage, read_write> nm: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> nh: array<HF>;
@group(0) @binding(8) var<storage, read> oc: array<vec2f>;
@group(0) @binding(9) var<storage, read> oa: array<vec4f>;
@group(0) @binding(10) var<storage, read_write> nc: array<vec2f>;
@group(0) @binding(11) var<storage, read_write> na: array<vec4f>;
@group(0) @binding(15) var<uniform> cp: CP;
fn hit(g: vec3u, q: u32) -> Hit {
  let f = vec3f(g) * cp.b.w + cp.b.xyz;
  let f0 = floor(f);
  let d = vec3f(f32(q & 1u), f32((q >> 1u) & 1u), f32(q >> 2u));
  let o = vec3i(f0 + d);
  if (any(o < vec3i(0)) || any(o >= vec3i(cp.od.xyz))) { return Hit(-1, 0.0); }
  let oi = u32(o.x) + cp.od.x * (u32(o.y) + cp.od.y * u32(o.z));
  if (oflag[oi] != 0u) { return Hit(-1, 0.0); }
  let wv = mix(1.0 - (f - f0), f - f0, d);
  return Hit(i32(oi), max(1e-6, wv.x * wv.y * wv.z));
}
@compute @workgroup_size(8, 8, 4)
fn carryA(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= p.dims.xyz)) { return; }
  let c = g.x + p.dims.x * (g.y + p.dims.y * g.z);
  var t = cp.m.x;
  var u = vec3f(0.0);
  if (nf[c] == 0u) {
    var sw = 0.0;
    var st = 0.0;
    var su = vec3f(0.0);
    for (var q = 0u; q < 8u; q++) {
      let h = hit(g, q);
      if (h.o < 0) { continue; }
      sw += h.w;
      st += h.w * ot[h.o];
      su += h.w * om[h.o].xyz;
    }
    if (sw > 0.0) { t = st / sw; u = su / sw * cp.m.w; }
  }
  nt[c] = t;
  nm[c] = vec4f(u, 0.0);
  if ((nf[c] & 7u) == 1u) {
    let f = vec3f(g) * cp.b.w + cp.b.xyz;
    let o0 = clamp(vec3i(floor(f + 0.5)), vec3i(0), vec3i(cp.od.xyz) - 1);
    var bd = 1e9;
    for (var z = -REACH; z <= REACH; z++) { for (var y = -REACH; y <= REACH; y++) { for (var x = -REACH; x <= REACH; x++) {
      let o = o0 + vec3i(x, y, z);
      if (any(o < vec3i(0)) || any(o >= vec3i(cp.od.xyz))) { continue; }
      let oi = u32(o.x) + cp.od.x * (u32(o.y) + cp.od.y * u32(o.z));
      let r = vec3f(o) - f;
      if (om[oi].w == -1.0 && dot(r, r) < bd) { bd = dot(r, r); nt[c] = ot[oi]; nm[c] = om[oi]; }
    } } }
  }
  let u2 = dot(u, u);
  for (var q = 0u; q < 19u; q++) {
    let cu = dot(vec3f(C[q]), u);
    nh[q * p.dims.w + c] = HF(W[q] * (3.0 * cu + 4.5 * cu * cu - 1.5 * u2));
  }
}
@compute @workgroup_size(8, 8, 4)
fn carryB(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= p.dims.xyz)) { return; }
  let c = g.x + p.dims.x * (g.y + p.dims.y * g.z);
  var cc = cp.m.yz;
  var a = vec4f(0.0);
  if (nf[c] == 0u) {
    var sw = 0.0;
    var sc = vec2f(0.0);
    var best = -1;
    var bw = -1.0;
    for (var q = 0u; q < 8u; q++) {
      let h = hit(g, q);
      if (h.o < 0) { continue; }
      sw += h.w;
      sc += h.w * oc[h.o];
      if (h.w > bw) { bw = h.w; best = h.o; }
    }
    if (sw > 0.0) { cc = sc / sw; a = oa[best] * cp.s.x; }
  }
  nc[c] = cc;
  na[c] = a;
}
@compute @workgroup_size(8, 8, 4)
fn scaleAcc(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= p.dims.xyz)) { return; }
  let c = g.x + p.dims.x * (g.y + p.dims.y * g.z);
  na[c] *= cp.s;
}`;
