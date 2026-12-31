import physics from '../../../config/physics.json';
import type { ComfortStats } from '../../contracts';

const cfg = physics.comfort, dr = cfg.dr;

export function draftRate(speed: number, speed2: number, tempC: number): number {
  if (speed <= dr.vMin || tempC >= dr.tMaxC) return 0;
  const tu = (100 * Math.sqrt(Math.max(0, speed2 - speed * speed))) / speed;
  return Math.min(100, (dr.tMaxC - tempC) * (speed - dr.vMin) ** dr.exp * (dr.a * speed * tu + dr.b));
}

export function accumulate(c: number[], speed: number, tempC: number, sampleS: number): number[] {
  const held = c[3] + sampleS, w = Math.max(sampleS / cfg.tauS, sampleS / held);
  const mix = (a: number, b: number) => a + (b - a) * w;
  return [mix(c[0], speed), mix(c[1], speed * speed), mix(c[2], tempC), Math.min(held, 1e9)];
}

export interface ComfortLevels { dims: [number, number, number]; ankle: number; head: number; top: number; floor: number }

export function comfortRef(flags: Uint32Array, cs: Float32Array, lv: ComfortLevels): ComfortStats {
  const [nx, ny, nz] = lv.dims, at = (x: number, y: number, z: number) => x + nx * (y + ny * z), fluid = (i: number) => (flags[i] & 7) === 0;
  let band = 0, hot = 0, peak = 0, held = 0, cols = 0, strat = 0, dtMax = 0, floors = 0, cold = 0, floorMin = Infinity;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    for (let y = lv.ankle; y <= lv.top && y < ny; y++) {
      const i = at(x, y, z);
      if (!fluid(i)) continue;
      const d = cs[4 * i + 3] > 0 ? draftRate(cs[4 * i], cs[4 * i + 1], cs[4 * i + 2]) : 0;
      band++;
      if (d > cfg.draftMaxPct) hot++;
      peak = Math.max(peak, d);
      held = Math.max(held, cs[4 * i + 3]);
    }
    const lo = at(x, lv.ankle, z), hi = at(x, lv.head, z), f = at(x, lv.floor, z);
    if (fluid(lo) && fluid(hi) && cs[4 * lo + 3] > 0 && cs[4 * hi + 3] > 0) {
      const dt = cs[4 * hi + 2] - cs[4 * lo + 2];
      cols++;
      if (dt > cfg.dtHeadC) strat++;
      dtMax = Math.max(dtMax, dt);
    }
    if (fluid(f) && cs[4 * f + 3] > 0) {
      floors++;
      const surface = cs[4 * at(x, Math.max(lv.floor, 1) - 1, z) + 2]; // temperature of the floor surface
      if (surface < cfg.floorMinC) cold++;
      floorMin = Math.min(floorMin, surface);
    }
  }
  const pct = (a: number, b: number) => (b > 0 ? (100 * a) / b : 0);
  return {
    draftPct: pct(hot, band), draftMaxPct: peak, stratPct: pct(strat, cols), stratMaxC: dtMax,
    floorPct: pct(cold, floors), floorMinC: floors > 0 ? floorMin : 0, averagedS: Math.min(cfg.tauS, held),
  };
}
