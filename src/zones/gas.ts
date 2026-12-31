import type { AnnexStats } from '../contracts';

// CO2 excess (ppm) and age of air (s) in the neighboring room: balance of fully mixed air, V dC/dt = Q_from_us (C_ours - C) + Q_out (0 - C); the age grows by 1 s every second
export interface Gas { co2: number; age: number }
const HOUR = 3600;

export function stepGas(g: Gas, s: Pick<AnnexStats, 'outM3h' | 'outdoorM3h'>, volumeM3: number, room: Gas, dt: number): void {
  const from = s.outM3h / HOUR / volumeM3, rate = from + s.outdoorM3h / HOUR / volumeM3, e = Math.exp(-rate * dt), grow = rate * dt > 1e-6 ? (1 - e) / rate : dt;
  g.co2 = g.co2 * e + from * room.co2 * grow;
  g.age = rate > 0 ? g.age * e + (1 + from * room.age) * grow : g.age + dt;
}
