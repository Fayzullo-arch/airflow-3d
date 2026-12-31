import maps from '../../config/colormaps.json';
import editor from '../../config/editor.json';
import type { Layer } from '../contracts';

const SIZE = 256, cfg = editor.field;
const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function build(stops: string[]): Uint8Array {
  const colors = stops.map(rgb), out = new Uint8Array(SIZE * 3);
  for (let i = 0; i < SIZE; i++) {
    const x = (i / (SIZE - 1)) * (colors.length - 1), k = Math.min(colors.length - 2, Math.floor(x)), f = x - k;
    for (let c = 0; c < 3; c++) out[3 * i + c] = Math.round(colors[k][c] + (colors[k + 1][c] - colors[k][c]) * f);
  }
  return out;
}

const LUT: Record<Layer, Uint8Array> = { temperature: build(maps.temperature), velocity: build(maps.velocity), dust: build(maps.dust) };

export function lutIndex(value: number, min: number, max: number): number {
  const k = (value - min) / Math.max(max - min, 1e-9);
  return 3 * Math.round(Math.min(1, Math.max(0, k)) * (SIZE - 1));
}

export const lutOf = (layer: Layer): Uint8Array => LUT[layer];

export function quantile(values: Float32Array, count: number, q: number): number {
  if (count === 0) return 0;
  const sorted = values.subarray(0, count).sort();
  return sorted[Math.min(count - 1, Math.max(0, Math.floor(q * count)))];
}

export function autoRange(values: Float32Array, count: number, layer: Layer, minSpan = cfg.minSpan[layer]): [number, number] {
  if (count === 0) return [0, minSpan];
  const sorted = values.subarray(0, count).sort(), cut = Math.floor(count * cfg.percentile);
  let min = layer === 'velocity' ? 0 : sorted[cut], max = sorted[count - 1 - cut];
  const span = minSpan;
  if (max - min < span) { const mid = (min + max) / 2; min = layer === 'velocity' ? 0 : mid - span / 2; max = min + span; }
  return [Number(min.toFixed(2)), Number(max.toFixed(2))];
}
