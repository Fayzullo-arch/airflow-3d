import editor from '../../config/editor.json';
import physics from '../../config/physics.json';
import type { Project, Vec3 } from '../contracts';
import { withKitchen } from '../kitchen/layout';
import { breathOf, isPerson, peopleOf, poseOf } from '../people/body';
import type { AirVolume } from '../solver/air/air';
import { quantile } from '../render/colormaps';
import { grade } from '../solver/air/ref';
import { CELL, type VoxelGrid, type VoxelMeta } from '../voxel/voxelizer';

const cfg = physics.airq.person;
export interface PersonCells { id: string; co2Lh: number; source: number[]; breath: number[] }

// source: cells in front of the face where breath leaves; breath: cells around the head (except above) where air is inhaled
export function peopleCells({ types, meta: { nx, ny, nz, dx, origin } }: Pick<VoxelGrid, 'types' | 'meta'>, project: Project): PersonCells[] {
  const near = (p: Vec3, reach: number): { cell: number; d: number; y: number }[] => {
    const lo = p.map((v, a) => Math.max(0, Math.floor((v - reach - origin[a]) / dx))), hi = p.map((v, a) => Math.min([nx, ny, nz][a] - 1, Math.floor((v + reach - origin[a]) / dx))), out: { cell: number; d: number; y: number }[] = [];
    for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
      const cell = i + nx * (j + ny * k), y = origin[1] + (j + 0.5) * dx, d = Math.hypot(origin[0] + (i + 0.5) * dx - p[0], y - p[1], origin[2] + (k + 0.5) * dx - p[2]);
      if (types[cell] === CELL.FLUID && d <= reach) out.push({ cell, d, y });
    }
    return out.sort((a, b) => a.d - b.d);
  };
  const thin = (list: number[]) => { const step = Math.max(1, Math.ceil(list.length / cfg.samples)); return list.filter((_, q) => q % step === 0); };
  return peopleOf(project).map((o) => {
    const { id, mouth, source: at, co2Lh } = breathOf(o), [r0, r1] = cfg.breathR, close = near(at, cfg.sourceR), source = (close.length ? close : near(at, 2 * r1).slice(0, 1)).map((q) => q.cell), own = new Set(source);
    const around = near(mouth, r1).filter((q) => !own.has(q.cell)), top = mouth[1] + (poseOf(o) === 'sleep' ? r0 : 0) + dx / 2, best = around.filter((q) => q.d >= r0 && q.y <= top);
    return { id, co2Lh, source, breath: thin((best.length ? best : around).map((q) => q.cell)) };
  });
}

// Cells of the human body: not a surface, no settled dust is drawn (the body is the heater `<id>-body`, the rest is the person object)
export function bodyCells(project: Project): (type: number, index: number) => boolean {
  const { heaters, objects } = withKitchen(project), warm = new Set(heaters.flatMap((h, k) => (h.id.endsWith('-body') ? [k + 1] : []))), solid = new Set(objects.flatMap((o, k) => (isPerson(o) ? [k + 1] : [])));
  return (type, index) => (type === CELL.HEATER ? warm : type === CELL.SOLID ? solid : null)?.has(index) ?? false;
}

// Fog threshold (level): the worst `top` share of the air at breathing height; places below the limit are not colored. The first is for the light, the second for the dark violet fog
export function worstLevels({ data }: Pick<AirVolume, 'data'>, top: number): [number, number] {
  const n = data.length / 8, step = Math.max(1, Math.floor(n / editor.volume.rangeSamples)), values = new Float32Array(Math.ceil(n / step));
  let count = 0;
  for (let i = 0; i < n; i += step) if (data[8 * i + 3] === 0 && data[8 * i] >= 0) values[count++] = data[8 * i];
  const from = count ? quantile(values, count, 1 - top) : 0;
  return [Math.max(1, from), Math.max(2, from)];
}

// Worst places: the largest value in the band for each sign; if none is above its limit, only the most stale spot
export function peaksOf(v: AirVolume, meta: VoxelMeta): { sign: number; value: number; at: Vec3 }[] {
  const { dims: [cx, cy], data, factor } = v, cell = factor * meta.dx, best = [0, 1, 2].map((sign) => ({ sign, value: 0, i: -1 }));
  for (let i = 0; i * 8 < data.length; i++) {
    if (data[8 * i + 3] !== 0 || data[8 * i] < 0) continue;
    [data[8 * i + 1], data[8 * i + 2], data[8 * i + 4]].forEach((value, q) => { if (value > best[q].value) best[q] = { sign: q, value, i }; });
  }
  const mark = (q: { sign: number; value: number }) => grade([0, 1, 2].map((k) => (k === q.sign ? q.value : 0))), found = best.filter((q) => q.i >= 0), bad = found.filter((q) => mark(q) >= 1).sort((a, b) => mark(b) - mark(a));
  const at = (i: number): Vec3 => [i % cx, Math.floor(i / cx) % cy, Math.floor(i / (cx * cy))].map((q, a) => meta.origin[a] + (q + 0.5) * cell) as Vec3, out: { sign: number; value: number; at: Vec3 }[] = [];
  for (const q of bad.length ? bad : found.filter((p) => p.sign === 1)) {
    const p = at(q.i);
    if (out.length < editor.air.peaks && out.every((o) => Math.hypot(o.at[0] - p[0], o.at[1] - p[1], o.at[2] - p[2]) > editor.air.peakGapM)) out.push({ sign: q.sign, value: q.value, at: p });
  }
  return out;
}
