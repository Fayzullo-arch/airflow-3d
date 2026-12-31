import physics from '../../config/physics.json';

const cfg = physics.airq.ahead;
export interface Means { co2: number; age: number } // room average: CO2 excess ppm, age s
export interface Exchange { kCo2: number; kAge: number } // 1/s

// Air exchange comes from the calculation: k_age = (1 - d age / dt) / age, k_CO2 = (source - dM / dt) / M; limits around the ACH
export function createExchange() {
  let held: Exchange | null = null;
  const now = (ach: number): Exchange => { const base = Math.max(cfg.minAch, ach) / 3600; return held ?? { kCo2: base, kAge: base }; };
  const smooth = (at: Means, was: Means | null, passedS: number, ach: number, gain: number): Exchange => {
    const base = Math.max(cfg.minAch, ach) / 3600, fit = (v: number) => Math.min(cfg.band[1] * base, Math.max(cfg.band[0] * base, v));
    held ??= { kCo2: base, kAge: base };
    if (!was || passedS <= 0) return held;
    const kAge = at.age > cfg.smoothS ? fit((1 - (at.age - was.age) / passedS) / at.age) : fit(held.kAge), kCo2 = at.co2 > cfg.minPpm ? fit((gain - (at.co2 - was.co2) / passedS) / at.co2) : kAge;
    const w = 1 - Math.exp(-passedS / cfg.smoothS), mix = (a: number, b: number) => a + (b - a) * w;
    return (held = { kCo2: fit(mix(held.kCo2, kCo2)), kAge: fit(mix(held.kAge, kAge)) });
  };
  return { now, smooth, reset: () => { held = null; } };
}

// Mixed room: age of air since the start of the run, s (initial value when the layer is turned on later)
export const mixedAge = (clockS: number, ach: number): number => { const k = Math.max(cfg.minAch, ach) / 3600; return k * clockS > 1e-4 ? (1 - Math.exp(-k * clockS)) / k : clockS; };
