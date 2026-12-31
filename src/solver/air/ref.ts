import physics from '../../../config/physics.json';
import { DSURF_STRIDE, KIND, SURF_STRIDE, type SimSetup } from '../core/reference';

const cfg = physics.airq, FACE_K = physics.room.fans.faceK, [c1, c2] = cfg.levels.co2Ppm, [a1, a2] = cfg.levels.ageMin, [d1, d2] = cfg.levels.pm25;
export const LEVEL1 = [c1 - cfg.outdoorPpm, a1 * 60, d1] as const, LEVEL2 = [c2 - cfg.outdoorPpm, a2 * 60, d2] as const;
export const o2Pct = (extraPpm: number): number => cfg.outdoorO2Pct - extraPpm / cfg.rq / 1e4;
// 1 = birinchi chegara, 2 = ikkinchi chegara (uch belgidan eng yomoni); v = CO2 ortig'i ppm, yosh s, PM2.5
export const grade = (v: readonly number[]): number => Math.max(...v.map((x, q) => (x < LEVEL1[q] ? x / LEVEL1[q] : 1 + (x - LEVEL1[q]) / (LEVEL2[q] - LEVEL1[q]))));
export const levelOf = (g: number): 0 | 1 | 2 => (g >= 2 ? 2 : g >= 1 ? 1 : 0);
export const emitPpm = (litersH: number, cells: number, cellM3: number, seconds: number): number => ((litersH / 3.6e6) * seconds * 1e6) / (cells * cellM3);

const grown = (m: number, rate: number, gain: number, s: number): number => { const e = Math.exp(-rate * s); return m * e + gain * (rate * s > 1e-4 ? (1 - e) / rate : s); };
export interface Ahead { extraS: number; kCo2: number; kAge: number; gain: number } // qo'shimcha soat, almashinuv 1/s, manba ppm/s
export function aheadRef(c: [number, number], mean: [number, number], q: Ahead): [number, number] {
  const to = [Math.min(cfg.maxPpm, grown(mean[0], q.kCo2, q.gain, q.extraS)), grown(mean[1], q.kAge, 1, q.extraS)], share = mean[1] > 1 ? c[1] / mean[1] : 1;
  return [to[0] >= mean[0] ? c[0] + (to[0] - mean[0]) * share : (c[0] * to[0]) / Math.max(mean[0], 1e-6), mean[1] > 1 ? (c[1] * to[1]) / mean[1] : to[1]];
}

export interface Loop { base: number; parts: number }
export interface AirInput { macro: Float32Array; sup: Float32Array; mean: [number, number]; list: [number, number][] } // sup: yuza bo'yicha chiqish; list: katak, ppm / qadam
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export function cpuAirStep(setup: SimSetup, src: Float32Array, q: AirInput): Float32Array {
  const dust = setup.dust, { dims: [nx, ny, nz], flags, params, surf } = setup, out = Float32Array.from(src), m = q.macro;
  if (!dust) return out;
  const at = (x: number, y: number, z: number) => ((x + nx) % nx) + nx * (((y + ny) % ny) + ny * ((z + nz) % nz)), k = dust.params.every, inv = k / cfg.scT, d0 = ((params.tau0 - 0.5) / 3) * inv;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z);
    if ((flags[i] & 7) !== KIND.FLUID) continue;
    for (let c = 0; c < 2; c++) {
      const ci = src[2 * i + c];
      let d = 0, div = 0;
      for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
        const [ex, ey, ez] = AXES[a].map((v) => v * s), j = at(x + ex, y + ey, z + ez), fj = flags[j], kind = fj & 7;
        if (kind === KIND.FLUID) {
          const un = 0.5 * (m[4 * i + a] + m[4 * j + a]) * s * k, cj = src[2 * j + c], ahead = un > 0, cu = ahead ? ci : cj, cd = ahead ? cj : ci;
          const far = ahead ? at(x - ex, y - ey, z - ez) : at(x + 2 * ex, y + 2 * ey, z + 2 * ez), p1 = cu - src[2 * far + c], p2 = cd - cu;
          const phi = (flags[far] & 7) === KIND.FLUID && p1 * p2 > 0 ? (2 * p1 * p2) / (p1 + p2) : 0;
          d += -un * (cu + 0.5 * phi) + (d0 + 0.5 * (m[4 * i + 3] + m[4 * j + 3]) * inv) * (cj - ci);
          div += un;
        } else if (kind === KIND.PORT) {
          const un = m[4 * i + a] * s * k;
          d -= Math.max(0, un) * ci + Math.min(0, un) * q.sup[2 * (fj >>> 8) + c]; // tashqi havoda 0, qo'shni xonada uning qiymati
          div += un;
        } else {
          const fs = fj >>> 8, o = fs * SURF_STRIDE + 4, fin = -(surf[o] * ex + surf[o + 1] * ey + surf[o + 2] * ez), lim = FACE_K * Math.hypot(surf[o], surf[o + 1], surf[o + 2]);
          const gin = -fin > lim ? dust.dsurf[fs * DSURF_STRIDE + 2] : 0, gout = fin > lim ? dust.dsurf[fs * DSURF_STRIDE + 3] : 0;
          d += gout * q.sup[2 * fs + c] - gin * ci;
          div += gin - gout;
        }
      }
      out[2 * i + c] = ci + d + q.mean[c] * div + (c === 1 ? k * setup.dt : 0);
    }
  }
  for (const [cell, ppm] of q.list) if (out[2 * cell] < cfg.maxPpm) out[2 * cell] += ppm;
  return out;
}

export interface LoopFaces { faces: Uint32Array; loops: Uint32Array; count: number }
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// Havoni xonaning o'ziga qaytaradigan qurilmalar (tozalagich, konditsioner, noutbuk, PC): so'rish yuzlari
export function loopFaces(dims: SimSetup['dims'], flags: Uint32Array, list: Loop[]): LoopFaces {
  const [nx, ny, nz] = dims, per = list.map((): number[] => []);
  if (list.length) for (let i = 0; i < flags.length; i++) {
    if ((flags[i] & 7) !== KIND.FLUID) continue;
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
    DIRS.forEach(([ex, ey, ez], q) => {
      const a = x + ex, b = y + ey, c = z + ez;
      if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) return;
      const f = flags[a + nx * (b + ny * c)], fs = f >>> 8;
      if ((f & 7) !== KIND.SOLID || !fs) return;
      const l = list.findIndex((v) => fs >= v.base && fs < v.base + v.parts);
      if (l >= 0) per[l].push(i, fs, q, 0);
    });
  }
  let at = 0;
  const loops = Uint32Array.from(list.flatMap((l, k) => { const row = [at, per[k].length / 4, l.base, l.parts]; at += per[k].length / 4; return row; }));
  return { faces: Uint32Array.from(per.flat()), loops, count: list.length };
}
