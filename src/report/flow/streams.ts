import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';
import { at, isOpen, type Field } from '../calc/scan';

const cfg = editor.report.flow, S = 8;
export type Stream = Float32Array; // x, y, z, temperature of every point, from the tail to the head

// Air speed in m/s between the cell centers; solid cells count as still air
export function velocityAt(f: Field, p: Vec3): Vec3 {
  const q = p.map((v, a) => (v - f.origin[a]) / f.cell - 0.5), base = q.map(Math.floor), out: Vec3 = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    const c = base.map((b, a) => b + ((k >> a) & 1)), w = c.reduce((m, v, a) => m * (1 - Math.abs(q[a] - v)), 1);
    if (w <= 0 || c.some((v, a) => v < 0 || v >= f.dims[a])) continue;
    const i = c[0] + f.dims[0] * (c[1] + f.dims[1] * c[2]);
    if (isOpen(f, i)) for (const a of [0, 1, 2]) out[a] += w * f.flow[S * i + 4 + a] * f.toMs;
  }
  return out;
}

// Lines along the air flow, evenly spread: the fastest places first, no line starts or runs next to another one
export function streamsOf(f: Field): Stream[] {
  const gap = cfg.gapM, taken = new Set<string>(), key = (p: Vec3) => p.map((v) => Math.floor(v / gap)).join(), step = f.cell / 2, seeds: { p: Vec3; speed: number }[] = [], out: Stream[] = [];
  const hi = f.origin.map((o, a) => o + f.dims[a] * f.cell);
  for (let x = f.origin[0] + gap / 2; x < hi[0]; x += gap) for (let y = gap / 2; y < hi[1]; y += gap) for (let z = f.origin[2] + gap / 2; z < hi[2]; z += gap) {
    const p: Vec3 = [x, y, z], speed = isOpen(f, at(f, p)) ? Math.hypot(...velocityAt(f, p)) : 0;
    if (speed >= cfg.minMs) seeds.push({ p, speed });
  }
  const walk = (from: Vec3, sign: number): Vec3[] => {
    const list: Vec3[] = [];
    let p = from;
    for (let d = step; d <= cfg.lengthM / 2; d += step) {
      const u = velocityAt(f, p), size = Math.hypot(...u);
      if (size < cfg.minMs / 2) break;
      const next = p.map((v, a) => v + (sign * u[a] * step) / size) as Vec3;
      if (!isOpen(f, at(f, next)) || (taken.has(key(next)) && key(next) !== key(from))) break;
      list.push((p = next));
    }
    return list;
  };
  for (const { p } of seeds.sort((a, b) => b.speed - a.speed)) {
    if (out.length >= cfg.max || taken.has(key(p))) continue;
    const line = [...walk(p, -1).reverse(), p, ...walk(p, 1)];
    if (line.length * step < cfg.shortM) continue;
    line.forEach((q) => taken.add(key(q)));
    out.push(Float32Array.from(line.flatMap((q) => [...q, f.flow[S * at(f, q)]])));
  }
  return out;
}
