import { edgeTable, triTable } from 'three/addons/objects/MarchingCubes.js';
import editor from '../../config/editor.json';
import type { Layer, ScaleSpec } from '../contracts';
import { autoRange, quantile } from '../render/colormaps';

const cfg = editor.volume, STRIDE = 8;
const EDGE_BITS = edgeTable as unknown as Int32Array, TRIANGLES = triTable as unknown as Int32Array;
const CORNER = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const EDGE = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];

export interface VolumeRequest {
  id: number; dims: [number, number, number]; factor: number; data: Float32Array; origin: number[]; dx: number; toMs: number;
  iso: { layer: Layer; channel: 0 | 1; level: number; scale: ScaleSpec; auto: boolean; hot: boolean; cold: boolean } | null;
  flow: { scale: ScaleSpec; temperature: ScaleSpec } | null;
  comfort?: [number, number][];
}
export type IsoTone = 'dust' | 'hot' | 'warm' | 'cold' | 'cool';
export interface IsoBand { positions: Float32Array; normals: Float32Array; vertices: number; level: number; share: number; real: [number, number]; tone: IsoTone }
export interface VolumeResult {
  id: number; data: Float32Array;
  iso: { bands: IsoBand[]; range: [number, number] } | null;
  flow: { fluid: Uint32Array; weight: Float32Array; range: [number, number]; tRange: [number, number] } | null;
  comfort?: ReturnType<typeof polygonize>[];
}

function samplesOf(data: Float32Array, n: number, pick: (o: number) => number) {
  const step = Math.max(1, Math.floor(n / cfg.rangeSamples)), values = new Float32Array(Math.ceil(n / step));
  let count = 0;
  for (let i = 0; i < n; i += step) if (data[i * STRIDE + 3] === 0) values[count++] = pick(i * STRIDE);
  return { values, count };
}

function rangeOf(data: Float32Array, n: number, pick: (o: number) => number, layer: Layer, scale: ScaleSpec, minSpan?: number): [number, number] {
  if (!scale.auto) return [scale.min, scale.max];
  const { values, count } = samplesOf(data, n, pick);
  return autoRange(values, count, layer, minSpan);
}

function polygonize(req: VolumeRequest, channel: number, iso: number, sign: 1 | -1) {
  const { dims: [cx, cy, cz], data, factor, origin } = req, n = cx * cy * cz, cell = factor * req.dx;
  const g = new Float32Array(n), solid = new Uint8Array(n);
  let fluid = 0, above = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (data[i * STRIDE + 3] !== 0) continue;
    const c = data[i * STRIDE + channel];
    fluid++; lo = Math.min(lo, c); hi = Math.max(hi, c);
    if (sign * (c - iso) > 0) above++;
  }
  for (let i = 0; i < n; i++) {
    solid[i] = data[i * STRIDE + 3] === 0 ? 0 : 1;
    g[i] = solid[i] ? 1 : sign * (iso - data[i * STRIDE + channel]);
  }
  const at = (x: number, y: number, z: number) => x + cx * (y + cy * z);
  const side = (x: number, y: number, z: number, own: number) => {
    const i = at(Math.min(cx - 1, Math.max(0, x)), Math.min(cy - 1, Math.max(0, y)), Math.min(cz - 1, Math.max(0, z)));
    return solid[i] ? own : g[i];
  };
  const grad = (x: number, y: number, z: number, out: number[]) => {
    const own = g[at(x, y, z)];
    out[0] = side(x + 1, y, z, own) - side(x - 1, y, z, own);
    out[1] = side(x, y + 1, z, own) - side(x, y - 1, z, own);
    out[2] = side(x, y, z + 1, own) - side(x, y, z - 1, own);
  };
  let positions = new Float32Array(9 * 8192), normals = new Float32Array(9 * 8192);
  const vert = new Float32Array(36), norm = new Float32Array(36), ga = [0, 0, 0], gb = [0, 0, 0], idx = new Int32Array(8);
  let count = 0;
  for (let z = 0; z < cz - 1; z++) for (let y = 0; y < cy - 1; y++) for (let x = 0; x < cx - 1; x++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      idx[c] = at(x + CORNER[c][0], y + CORNER[c][1], z + CORNER[c][2]);
      if (g[idx[c]] < 0) mask |= 1 << c;
    }
    const bits = EDGE_BITS[mask];
    if (bits === 0) continue;
    for (let e = 0; e < 12; e++) {
      if (!(bits & (1 << e))) continue;
      const [a, b] = EDGE[e], ia = idx[a], ib = idx[b], cap = solid[ia] || solid[ib];
      const t = cap ? 0.5 : g[ia] / (g[ia] - g[ib]), ca = CORNER[a], cb = CORNER[b];
      if (cap) for (let k = 0; k < 3; k++) norm[3 * e + k] = (solid[ib] ? 1 : -1) * (cb[k] - ca[k]);
      else {
        grad(x + ca[0], y + ca[1], z + ca[2], ga);
        grad(x + cb[0], y + cb[1], z + cb[2], gb);
        const nx = ga[0] + (gb[0] - ga[0]) * t, ny = ga[1] + (gb[1] - ga[1]) * t, nz = ga[2] + (gb[2] - ga[2]) * t, len = Math.hypot(nx, ny, nz) || 1;
        norm[3 * e] = nx / len; norm[3 * e + 1] = ny / len; norm[3 * e + 2] = nz / len;
      }
      vert[3 * e] = origin[0] + (x + ca[0] + (cb[0] - ca[0]) * t + 0.5) * cell;
      vert[3 * e + 1] = origin[1] + (y + ca[1] + (cb[1] - ca[1]) * t + 0.5) * cell;
      vert[3 * e + 2] = origin[2] + (z + ca[2] + (cb[2] - ca[2]) * t + 0.5) * cell;
    }
    for (let i = mask * 16; TRIANGLES[i] !== -1 && count < cfg.isoMaxTriangles * 3; i++) {
      if (count * 3 + 3 > positions.length) {
        const grow = (old: Float32Array) => { const next = new Float32Array(old.length * 2); next.set(old); return next; };
        positions = grow(positions); normals = grow(normals);
      }
      const e = TRIANGLES[i] * 3;
      positions.set(vert.subarray(e, e + 3), count * 3);
      normals.set(norm.subarray(e, e + 3), count * 3);
      count++;
    }
  }
  return {
    positions: positions.slice(0, count * 3), normals: normals.slice(0, count * 3), vertices: count,
    share: above / Math.max(1, fluid), real: (fluid > 0 ? [lo, hi] : [0, 0]) as [number, number],
  };
}

self.onmessage = ({ data: req }: MessageEvent<VolumeRequest>) => {
  const n = req.dims[0] * req.dims[1] * req.dims[2], d = req.data;
  const out: VolumeResult = { id: req.id, data: d, iso: null, flow: null };
  if (req.iso) {
    const { layer, channel, scale, auto, hot, cold } = req.iso, dust = layer === 'dust', pick = (o: number) => d[o + channel], s = cfg.isoTemp.share;
    const range = rangeOf(d, n, pick, layer, scale, dust ? cfg.isoDust.minSpan : undefined);
    const sample = auto || !dust ? samplesOf(d, n, pick) : null, q = (p: number) => (sample ? quantile(sample.values, sample.count, p) : req.iso?.level ?? 0);
    const plan: [IsoTone, number, 1 | -1][] = dust ? [['dust', auto ? q(1 - cfg.isoDust.topShare) : req.iso.level, 1]]
      : [...(hot ? [['hot', q(1 - s), 1], ['warm', q(1 - 2 * s), 1]] as [IsoTone, number, 1][] : []), ...(cold ? [['cold', q(s), -1], ['cool', q(2 * s), -1]] as [IsoTone, number, -1][] : [])];
    out.iso = { bands: plan.map(([tone, level, sign]) => ({ ...polygonize(req, channel, level, sign), level, tone })), range };
  }
  if (req.flow) {
    const speed = (o: number) => Math.hypot(d[o + 4], d[o + 5], d[o + 6]);
    let count = 0, top = 1e-12;
    for (let i = 0; i < n; i++) if (d[i * STRIDE + 3] === 0) count++;
    const fluid = new Uint32Array(count), weight = new Float32Array(count);
    for (let i = 0, k = 0; i < n; i++) if (d[i * STRIDE + 3] === 0) { fluid[k] = i; weight[k] = speed(i * STRIDE); top = Math.max(top, weight[k++]); }
    for (let k = 0; k < count; k++) weight[k] /= top;
    out.flow = { fluid, weight, range: rangeOf(d, n, (o) => speed(o) * req.toMs, 'velocity', req.flow.scale), tRange: rangeOf(d, n, (o) => d[o], 'temperature', req.flow.temperature) };
  }
  if (req.comfort) out.comfort = req.comfort.map(([channel, level]) => polygonize(req, channel, level, 1));
  const transfer = [d.buffer, ...(out.comfort ?? []).flatMap((b) => [b.positions.buffer, b.normals.buffer]), ...(out.iso ? out.iso.bands.flatMap((b) => [b.positions.buffer, b.normals.buffer]) : []), ...(out.flow ? [out.flow.fluid.buffer, out.flow.weight.buffer] : [])];
  (self as unknown as { postMessage(message: VolumeResult, transfer: Transferable[]): void }).postMessage(out, transfer as Transferable[]);
};
