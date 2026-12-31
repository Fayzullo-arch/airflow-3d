import type { AnnexStats } from '../contracts';

// Qo'shni xonadagi CO2 ortig'i (ppm) va havo yoshi (s): to'liq aralashgan havo balansi, V dC/dt = Q_bizdan (C_biz - C) + Q_tashqi (0 - C); yosh har soniyada 1 s ga oshadi
export interface Gas { co2: number; age: number }
const HOUR = 3600;

export function stepGas(g: Gas, s: Pick<AnnexStats, 'outM3h' | 'outdoorM3h'>, volumeM3: number, room: Gas, dt: number): void {
  const from = s.outM3h / HOUR / volumeM3, rate = from + s.outdoorM3h / HOUR / volumeM3, e = Math.exp(-rate * dt), grow = rate * dt > 1e-6 ? (1 - e) / rate : dt;
  g.co2 = g.co2 * e + from * room.co2 * grow;
  g.age = rate > 0 ? g.age * e + (1 + from * room.age) * grow : g.age + dt;
}
