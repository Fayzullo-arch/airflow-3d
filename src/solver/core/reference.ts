import physics from '../../../config/physics.json';
import { CX, CY, CZ, OPP, Q, WT } from '../lbmProbe';

export const KIND = { FLUID: 0, SOLID: 1, PORT: 2 } as const;
export const SURF_STRIDE = 16, DSURF_STRIDE = 12;
export const BYTES_PER_CELL = 2 * Q * 4 + 8 + 4 + 16 + 32;
export const BACKUP_BYTES_PER_CELL = Q * 4 + 4 + 16 + 8 + 16; // copy for recovery from NaN: h, T, macro, dust, acc
export const COMFORT_BYTES_PER_CELL = 16; // comfort averages: |u|, |u|^2, T, collected time
export const cellBytes = (half: boolean): number => BYTES_PER_CELL + BACKUP_BYTES_PER_CELL + COMFORT_BYTES_PER_CELL - (half ? 3 * Q * 2 : 0); // h in 16 bits: 3 copies x 19 x 2 B less
export interface CoreParams { tau0: number; les: number; gBeta: number; tRef: number; alpha0: number; invPrt: number; yRef: number; zeta: number; toG?: number } // toG: W/(m2 K) -> lattice (dt / (rho cp dx))
type Pair = [number, number];
// vs, vt, src: per dust step (every * dt) in lattice units; srcTop, breath: cell index (y); dsurf: 12 f32 = ks, gInf, gPur, gOut, cInF, cInC, cleaned share, 1 / u0, electric drift F, C, thermophoresis a, b (heat flux from air to surface = a h_c (T - T_s) + b, K / step)
export interface DustParams { every: number; vs: Pair; vt: number; invSc: number; src: Pair; srcTop: number; breath: Pair; c0: Pair; cRef: Pair }
export interface DustSetup { params: DustParams; dsurf: Float32Array; loops?: { base: number; parts: number }[]; zone?: number } // loops: faces of devices that return air to the room (first face, count); zone: start of the neighboring room link faces
export interface DustStats { sum: Pair; breathF: number; breathN: number; dep: number; pur: number; port: number; src: number }
export interface SimSetup {
  dims: [number, number, number]; flags: Uint32Array; surf: Float32Array; params: CoreParams; t0: number; dt: number; probes?: number[]; dust?: DustSetup; walls?: WallSetup;
}
// every: wall step (in flow steps), start: initial surface temperature of each face, mrt: mean surface temperature
export interface WallSetup { every: number; start: Float32Array; mrt: number }
export interface CoreState {
  h: Float32Array; hNext: Float32Array; t: Float32Array; tNext: Float32Array; macro: Float32Array;
  c: Float32Array; cNext: Float32Array; acc: Float32Array; steps: number; mrt: number;
}
export interface CoreStats {
  count: number; meanT: number; minT: number; maxT: number; ek: number; maxU: number; bad: number; portIn: number; probes: number[]; dust: DustStats; heat: HeatHeld;
}
// Share of heat held back by the heater guard (heaterLimit): open = front, side and top faces (trapped air underneath is not counted), all = all faces
export interface HeatHeld { open: number; all: number }
export const heatHeld = ([want, held, wantAll, heldAll]: number[]): HeatHeld => ({ open: want > 0 ? held / want : 0, all: wantAll > 0 ? heldAll / wantAll : 0 });
// flow: transfer through the face, lattice / step (+ leaves, - enters); wall: 3 layers, c = dt_wall / C (m2 K / W), k = conductance between layers and to the outside (W/(m2 K)); rad = light on the surface (W/m2)
export interface Surface { t?: number; g?: number; q?: number; zeta?: number; u?: [number, number, number]; flow?: number; wall?: { c: number[]; k: number[]; tOut: number }; rad?: number }

export const flagOf = (kind: number, surface = 0): number => kind | (surface << 8);
export const cellsOf = (setup: SimSetup): number => setup.dims[0] * setup.dims[1] * setup.dims[2];

export function packSurfaces(list: Surface[]): Float32Array {
  const out = new Float32Array(list.length * SURF_STRIDE);
  list.forEach((s, i) => out.set([s.t ?? 0, s.g ?? 0, s.q ?? 0, s.zeta ?? 0, ...(s.u ?? [0, 0, 0]), s.flow ?? 0, ...(s.wall ? [...s.wall.c, s.rad ?? 0, ...s.wall.k, s.wall.tOut] : [])], i * SURF_STRIDE));
  return out;
}

export const startT = ({ flags, walls, t0 }: SimSetup): Float32Array<ArrayBuffer> => Float32Array.from(flags, (f) => ((f & 7) === KIND.SOLID ? walls?.start[f >>> 8] ?? t0 : t0));

export function createState(setup: SimSetup): CoreState {
  const n = cellsOf(setup);
  return {
    h: new Float32Array(Q * n), hNext: new Float32Array(Q * n),
    t: startT(setup), tNext: startT(setup), macro: new Float32Array(4 * n),
    c: new Float32Array(2 * n).map((_, i) => setup.dust?.params.c0[i % 2] ?? 0), cNext: new Float32Array(2 * n).map((_, i) => setup.dust?.params.c0[i % 2] ?? 0),
    acc: new Float32Array(4 * n), steps: 0, mrt: setup.walls?.mrt ?? 0,
  };
}

function indexer([nx, ny, nz]: SimSetup['dims']) {
  return (x: number, y: number, z: number): number => ((x + nx) % nx) + nx * (((y + ny) % ny) + ny * ((z + nz) % nz));
}

// Collision: shear 1/tau, the other moments at fixed rates (PHYSICS.md)
const { bulk, odd, high } = physics.lbm.rates;
export function cpuFlowStep(setup: SimSetup, s: CoreState): void {
  const { dims: [nx, ny, nz], flags, surf, params: p } = setup;
  const n = nx * ny * nz, at = indexer(setup.dims);
  const f = new Float64Array(Q), neq = new Float64Array(Q);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z);
    if ((flags[i] & 7) !== KIND.FLUID) continue;
    const bx = s.macro[4 * i], by = s.macro[4 * i + 1], bz = s.macro[4 * i + 2], b2 = bx * bx + by * by + bz * bz;
    let drho = 0, mx = 0, my = 0, mz = 0, rs = 0, rb = 0, jx = 0, jy = 0, jz = 0;
    for (let q = 0; q < Q; q++) {
      const j = at(x - CX[q], y - CY[q], z - CZ[q]), fj = flags[j], kind = fj & 7;
      let v: number;
      if (kind === KIND.FLUID) v = s.h[q * n + j];
      else if (kind === KIND.SOLID) {
        const o = (fj >>> 8) * SURF_STRIDE + 4;
        const cw = CX[q] * surf[o] + CY[q] * surf[o + 1] + CZ[q] * surf[o + 2], w = surf[o + 3];
        v = s.h[OPP[q] * n + i] + (w === 0 ? 6 * WT[q] * cw : 0);
        if (w !== 0 && q < 7 && -Math.sign(w) * cw > FACE_K * Math.hypot(surf[o], surf[o + 1], surf[o + 2])) {
          if (w > 0) rs += w; else { rb -= w; jx -= w * surf[o]; jy -= w * surf[o + 1]; jz -= w * surf[o + 2]; }
        }
      } else {
        const cu = CX[q] * bx + CY[q] * by + CZ[q] * bz;
        const o = (fj >>> 8) * SURF_STRIDE;
        const rhoW = 1 + 3 * p.gBeta * (surf[o] - p.tRef) * (y - CY[q] - p.yRef) - 1.5 * (p.zeta + surf[o + 3]) * cu * Math.abs(cu) + surf[o + 2];
        v = -s.h[OPP[q] * n + i] + 2 * WT[q] * (rhoW * (1 + 4.5 * cu * cu - 1.5 * b2) - 1);
      }
      f[q] = v; drho += v; mx += v * CX[q]; my += v * CY[q]; mz += v * CZ[q];
    }
    if (rs + rb > 0) {
      const cut = rs / (1 + drho);
      for (let q = 0; q < Q; q++) f[q] = f[q] * (1 - cut) + WT[q] * (rb - cut + 3 * (CX[q] * jx + CY[q] * jy + CZ[q] * jz));
      drho += rb - rs; mx = mx * (1 - cut) + jx; my = my * (1 - cut) + jy; mz = mz * (1 - cut) + jz;
    }
    const rho = 1 + drho, fy = rho * p.gBeta * (s.t[i] - p.tRef);
    const ux = mx / rho, uy = (my + 0.5 * fy) / rho, uz = mz / rho, usq = ux * ux + uy * uy + uz * uz;
    let xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, xz = 0;
    for (let q = 0; q < Q; q++) {
      const cu = CX[q] * ux + CY[q] * uy + CZ[q] * uz;
      const e = (neq[q] = f[q] - WT[q] * (drho + rho * (3 * cu + 4.5 * cu * cu - 1.5 * usq)));
      xx += e * CX[q] * CX[q]; yy += e * CY[q] * CY[q]; zz += e * CZ[q] * CZ[q];
      xy += e * CX[q] * CY[q]; yz += e * CY[q] * CZ[q]; xz += e * CX[q] * CZ[q];
    }
    const pin = Math.sqrt(xx * xx + yy * yy + zz * zz + 2 * (xy * xy + yz * yz + xz * xz));
    const tau = 0.5 * (p.tau0 + Math.sqrt(p.tau0 * p.tau0 + (p.les * pin) / rho)), ws = 1 / tau, tr = (xx + yy + zz) / 3, gt = (2 * uy * fy) / 3;
    const a = high - ws, b = 1 - 0.5 * ws, all = (high - bulk) * tr + (1 - 0.5 * bulk) * gt;
    const dx = a * (xx - tr) - b * gt + all, dy = a * (yy - tr) + 2 * b * gt + all, dz = a * (zz - tr) - b * gt + all, exy = a * xy + b * fy * ux, eyz = a * yz + b * fy * uz, exz = a * xz;
    for (let q = 0; q < Q; q++) {
      const qx = CX[q], qy = CY[q], qz = CZ[q], e = neq[q], o = neq[OPP[q]];
      const sec = (qx * qx - 1 / 3) * dx + (qy * qy - 1 / 3) * dy + (qz * qz - 1 / 3) * dz + 2 * (qx * qy * exy + qy * qz * eyz + qx * qz * exz);
      s.hNext[q * n + i] = f[q] - e + 0.5 * ((1 - odd) * (e - o) + (1 - high) * (e + o)) + WT[q] * (4.5 * sec + 1.5 * (2 - odd) * qy * fy);
    }
    s.macro.set([ux, uy, uz, (tau - p.tau0) / 3], 4 * i);
  }
  [s.h, s.hNext] = [s.hNext, s.h];
}

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const;
const FACE_K = Math.fround(physics.room.fans.faceK), WALL_MIN = Math.fround(physics.dust.wall.min), WALL_MAX = Math.fround(physics.dust.wall.max);
// Thermophoresis (Talbot et al., 1980): K_th = 2 Cs (kr + Ct Kn) Cc / ((1 + 3 Cm Kn)(1 + 2 kr + 2 Ct Kn)), Kn = 2 lambda / d; THERMO = K_th x Pr, convective heat flux
export const KELVIN = Math.fround(physics.air.kelvin);
export const THERMO = physics.dust.diameterM.map((d) => {
  const { cs, ct, cm, kRatio } = physics.dust.thermo, kn = (2 * physics.dust.meanFreePathM) / d, cc = 1 + (2.52 * physics.dust.meanFreePathM) / d;
  return Math.fround(((2 * cs * (kRatio + ct * kn) * cc) / ((1 + 3 * cm * kn) * (1 + 2 * kRatio + 2 * ct * kn))) * physics.air.pr);
});
// Convective coefficient between a surface and the air (ISO 6946): ey - direction from the surface to the air, d = T_air - T_surface
const { hc } = physics.walls;
const hConv = (ey: number, d: number): number => (ey === 0 ? hc.side : ey * d < 0 ? hc.up : hc.down);
export const H_RAD = 4 * physics.walls.emissivity * physics.walls.sigma * physics.walls.tK ** 3; // linear radiation, W/(m2 K)
export const WALL_MARK = -1; // macro of a solid cell: T2, T3, 0, mark
const fanIn = (surf: Float32Array, o: number, ex: number, ey: number, ez: number) => -(surf[o + 4] * ex + surf[o + 5] * ey + surf[o + 6] * ez);

export function cpuTempStep(setup: SimSetup, s: CoreState): void {
  const { dims: [nx, ny, nz], flags, surf, params: p } = setup;
  const at = indexer(setup.dims), src = s.t, m = s.macro;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z);
    if ((flags[i] & 7) !== KIND.FLUID) continue;
    const ti = src[i];
    let acc = 0, div = 0;
    for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
      const ex = AXES[a][0] * sg, ey = AXES[a][1] * sg, ez = AXES[a][2] * sg;
      const j = at(x + ex, y + ey, z + ez), fj = flags[j], kind = fj & 7, o = (fj >>> 8) * SURF_STRIDE;
      if (kind === KIND.FLUID) {
        const un = 0.5 * (m[4 * i + a] + m[4 * j + a]) * sg, tj = src[j];
        const out = un > 0, tu = out ? ti : tj, td = out ? tj : ti;
        const k = out ? at(x - ex, y - ey, z - ez) : at(x + 2 * ex, y + 2 * ey, z + 2 * ez);
        let phi = 0;
        if ((flags[k] & 7) === KIND.FLUID) {
          const a1 = tu - src[k], b1 = td - tu;
          if (a1 * b1 > 0) phi = (2 * a1 * b1) / (a1 + b1);
        }
        acc += -un * (tu + 0.5 * phi) + (p.alpha0 + 0.5 * (m[4 * i + 3] + m[4 * j + 3]) * p.invPrt) * (tj - ti);
        div += un;
      } else if (kind === KIND.PORT) {
        const un = m[4 * i + a] * sg;
        acc -= un * (un > 0 ? ti : surf[o]);
        div += un;
      } else {
        const rw = surf[o + 7], r = -Math.sign(rw) * fanIn(surf, o, ex, ey, ez) > FACE_K * Math.hypot(surf[o + 4], surf[o + 5], surf[o + 6]) ? rw : 0;
        const lim = surf[o + 3] > 0 ? Math.min(1, Math.max(0, (surf[o] - ti) / surf[o + 3])) : 1;
        acc += surf[o + 1] * (surf[o] - ti) + surf[o + 2] * lim - r * (r > 0 ? ti : surf[o]);
        if (surf[o + 8] > 0) acc += (p.toG ?? 0) * hConv(-ey, ti - src[j]) * (src[j] - ti);
        div += r;
      }
    }
    s.tNext[i] = ti + acc + p.tRef * div;
  }
  [s.t, s.tNext] = [s.tNext, s.t];
}

// Walls and furniture: the surface and two inner layers (surface in t, inner ones in macro), radiation between surfaces through the mean surface temperature
export function cpuWallStep(setup: SimSetup, s: CoreState): void {
  const { dims: [nx, ny, nz], flags, surf } = setup, at = indexer(setup.dims);
  let sum = 0, area = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z), o = (flags[i] >>> 8) * SURF_STRIDE;
    if ((flags[i] & 7) !== KIND.SOLID || !(surf[o + 8] > 0)) continue;
    const ts = s.t[i];
    let m = 0, q = 0;
    for (const [ax, ay, az] of AXES) for (const sg of [1, -1]) {
      const j = at(x + ax * sg, y + ay * sg, z + az * sg), d = s.t[j] - ts;
      if ((flags[j] & 7) === KIND.FLUID) { m++; q += hConv(ay * sg, d) * d; }
    }
    if (!m) continue;
    const [g1, g2, g3, rad, k12, k23, k3, tOut] = surf.subarray(o + 8, o + 16);
    const flux = k3 > 0 ? (ts - tOut) / (1 / k12 + 1 / k23 + 1 / k3) : 0, old = s.macro[4 * i + 3] === WALL_MARK;
    const t2 = old ? s.macro[4 * i] : ts - flux / k12, t3 = old ? s.macro[4 * i + 1] : t2 - flux / k23, a = k12 * (t2 - ts), b = k23 * (t3 - t2);
    s.t[i] = s.tNext[i] = ts + g1 * (q / m + H_RAD * (s.mrt - ts) + rad + a);
    s.macro.set([t2 + g2 * (b - a), t3 + g3 * (k3 * (tOut - t3) - b), 0, WALL_MARK], 4 * i);
    sum += s.t[i] * m; area += m;
  }
  if (area) s.mrt = sum / area;
}

export function cpuDustStep(setup: SimSetup, s: CoreState): void {
  const dust = setup.dust;
  if (!dust) return;
  const { dims: [nx, ny, nz], flags, params } = setup, { params: p, dsurf } = dust;
  const at = indexer(setup.dims), m = s.macro, src = s.c, k = p.every, d0 = ((params.tau0 - 0.5) / 3) * p.invSc * k;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z);
    if ((flags[i] & 7) !== KIND.FLUID) continue;
    let dep = 0, pur = 0, port = 0, gain = 0;
    const speed = Math.hypot(m[4 * i], m[4 * i + 1], m[4 * i + 2]), tC = s.t[i];
    for (let c = 0; c < 2; c++) {
      const ci = src[2 * i + c];
      let d = 0, div = 0;
      for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
        const ex = AXES[a][0] * sg, ey = AXES[a][1] * sg, ez = AXES[a][2] * sg;
        const j = at(x + ex, y + ey, z + ez), fj = flags[j], kind = fj & 7, o = (fj >>> 8) * DSURF_STRIDE;
        if (kind === KIND.FLUID) {
          const un = 0.5 * (m[4 * i + a] + m[4 * j + a]) * sg * k, cj = src[2 * j + c];
          const out = un > 0, cu = out ? ci : cj, cd = out ? cj : ci;
          const far = out ? at(x - ex, y - ey, z - ez) : at(x + 2 * ex, y + 2 * ey, z + 2 * ez);
          let phi = 0;
          if ((flags[far] & 7) === KIND.FLUID) {
            const a1 = cu - src[2 * far + c], b1 = cd - cu;
            if (a1 * b1 > 0) phi = (2 * a1 * b1) / (a1 + b1);
          }
          d += -un * (cu + 0.5 * phi) + (d0 + 0.5 * (m[4 * i + 3] + m[4 * j + 3]) * p.invSc * k) * (cj - ci);
          div += un;
          if (a === 1) d += sg > 0 ? p.vs[c] * cj : -p.vs[c] * ci;
        } else if (kind === KIND.PORT) {
          const un = m[4 * i + a] * sg * k, flux = -un * (un > 0 ? ci : dsurf[o + 4 + c]);
          d += flux; port += flux; div += un;
          if (un <= 0) { const cap = -un * dsurf[o + 2 + c]; dep += cap; gain += cap; }
        } else {
          const os = (fj >>> 8) * SURF_STRIDE, fin = fanIn(setup.surf, os, ex, ey, ez), lim = FACE_K * Math.hypot(setup.surf[os + 4], setup.surf[os + 5], setup.surf[os + 6]);
          const inl = -fin > lim ? 1 : 0, outl = fin > lim ? 1 : 0;
          const up = a === 1 && sg < 0, wf = up || !(dsurf[o + 7] > 0) ? 1 : Math.min(WALL_MAX, Math.max(WALL_MIN, speed * dsurf[o + 7]));
          const v0 = dsurf[o] * p.vt * wf + (up ? p.vs[c] : 0) + (THERMO[c] * k * (dsurf[o + 10] * hConv(-ey, tC - s.t[j]) * (tC - s.t[j]) + dsurf[o + 11])) / (tC + KELVIN), ve = dsurf[o + 8 + c];
          const loss = 0.5 * (Math.max(0, v0 + ve) + Math.max(0, v0 - ve)) * ci, leak = dsurf[o + 1] * (dsurf[o + 4 + c] - ci);
          const clean = inl * dsurf[o + 2] * ci - outl * dsurf[o + 3] * ((1 - dsurf[o + 6]) * p.cRef[c] + dsurf[o + 4 + c]);
          d += leak - loss - clean; dep += loss; gain += leak; pur += clean; div += inl * dsurf[o + 2] - outl * dsurf[o + 3];
        }
      }
      if (y >= 1 && y <= p.srcTop) { d += p.src[c]; gain += p.src[c]; }
      port += p.cRef[c] * div;
      s.cNext[2 * i + c] = ci + d + p.cRef[c] * div;
    }
    s.acc[4 * i] += dep; s.acc[4 * i + 1] += pur; s.acc[4 * i + 2] += port; s.acc[4 * i + 3] += gain;
  }
  [s.c, s.cNext] = [s.cNext, s.c];
}

export function cpuStep(setup: SimSetup, state: CoreState, steps = 1): void {
  for (let k = 0; k < steps; k++) {
    cpuFlowStep(setup, state);
    cpuTempStep(setup, state);
    state.steps++;
    if (setup.walls && state.steps % setup.walls.every === 0) cpuWallStep(setup, state);
    if (setup.dust && state.steps % setup.dust.params.every === 0) cpuDustStep(setup, state);
  }
}

export function cpuStats(setup: SimSetup, s: CoreState, tBad: readonly number[], uBad: number): CoreStats {
  const [nx, ny] = setup.dims, steps = [1, nx, nx * ny];
  let count = 0, sum = 0, minT = Infinity, maxT = -Infinity, ek = 0, maxU2 = 0, bad = 0, portIn = 0;
  const heat = [0, 0, 0, 0];
  const dust: DustStats = { sum: [0, 0], breathF: 0, breathN: 0, dep: 0, pur: 0, port: 0, src: 0 }, breath = setup.dust?.params.breath ?? [1, 0];
  for (let i = 0; i < setup.flags.length; i++) {
    dust.dep += s.acc[4 * i]; dust.pur += s.acc[4 * i + 1]; dust.port += s.acc[4 * i + 2]; dust.src += s.acc[4 * i + 3];
    if ((setup.flags[i] & 7) !== KIND.FLUID) continue;
    const y = Math.floor(i / nx) % ny;
    dust.sum[0] += s.c[2 * i]; dust.sum[1] += s.c[2 * i + 1];
    if (y >= breath[0] && y <= breath[1]) { dust.breathF += s.c[2 * i]; dust.breathN++; }
    const t = s.t[i], u2 = s.macro[4 * i] ** 2 + s.macro[4 * i + 1] ** 2 + s.macro[4 * i + 2] ** 2;
    count++;
    if (!(t > tBad[0] && t < tBad[1] && u2 < uBad * uBad)) { bad++; continue; }
    sum += t; minT = Math.min(minT, t); maxT = Math.max(maxT, t); ek += 0.5 * u2; maxU2 = Math.max(maxU2, u2);
    for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
      const f = setup.flags[i + sg * steps[a]], o = (f >>> 8) * SURF_STRIDE, q = setup.surf[o + 2], band = setup.surf[o + 3];
      if ((f & 15) === KIND.PORT) portIn += Math.max(0, -sg * s.macro[4 * i + a]);
      if ((f & 7) !== KIND.SOLID || !(band > 0) || !(q > 0)) continue;
      const held = q * (1 - Math.min(1, Math.max(0, (setup.surf[o] - t) / band))), open = a !== 1 || sg < 0 ? 1 : 0;
      [q * open, held * open, q, held].forEach((v, k) => { heat[k] += v; });
    }
  }
  const probes = (setup.probes ?? []).map((i) => s.t[i]);
  return { count, meanT: sum / Math.max(1, count - bad), minT, maxT, ek, maxU: Math.sqrt(maxU2), bad, portIn, probes, dust, heat: heatHeld(heat) };
}
