import type { Project } from '../../contracts';
import { isPerson } from '../../people/body';
import { KIND } from '../core/reference';
import { HEAD } from '../lbm/shaders';
import { Q, WT } from '../lbmProbe';

// When a person moves the calculation goes on: only cells whose state changed are corrected. List of [cell, source]: an opened cell is filled from the nearest air cell, a covered one from itself (source = itself)
const still = (p: Project): string => JSON.stringify({ ...p, env: null, objects: p.objects.filter((o) => !isPerson(o)) });
export const onlyPeople = (a: Project, b: Project): boolean => a === b || still(a) === still(b);

export function fillList([nx, ny]: readonly number[], from: Uint32Array, to: Uint32Array): Uint32Array<ArrayBuffer> {
  const steps = [1, -1, nx, -nx, nx * ny, -nx * ny], air = (f: number) => f === KIND.FLUID, kept = (i: number) => air(from[i]) && air(to[i]);
  const source = new Map<number, number>(), opened: number[] = [], out: number[] = [];
  let any = -1, front: number[] = [];
  for (let i = 0; i < to.length; i++) {
    if (kept(i)) { if (any < 0) any = i; } else if (air(to[i])) opened.push(i); else if (air(from[i])) out.push(i, i);
  }
  for (const i of opened) {
    const step = steps.find((s) => kept(i + s));
    if (step !== undefined) { source.set(i, i + step); front.push(i); }
  }
  while (front.length) {
    const next: number[] = [];
    for (const i of front) for (const s of steps) {
      const j = i + s;
      if (air(to[j]) && !air(from[j]) && !source.has(j)) { source.set(j, source.get(i) as number); next.push(j); }
    }
    front = next;
  }
  opened.forEach((i) => out.push(i, source.get(i) ?? (any < 0 ? i : any)));
  return Uint32Array.from(out);
}

// CPU reference; h = f - w: the pressure part comes from the source, velocity 0
export function fillState(s: { h: Float32Array; t: Float32Array; macro: Float32Array; dust: Float32Array }, list: Uint32Array): void {
  const n = s.t.length;
  for (let k = 0; k < list.length; k += 2) {
    const [d, o] = [list[k], list[k + 1]];
    s.t[d] = s.t[o];
    s.macro.fill(0, 4 * d, 4 * d + 4);
    if (d === o) continue;
    let rho = 0;
    for (let q = 0; q < Q; q++) rho += s.h[q * n + o];
    for (let q = 0; q < Q; q++) s.h[q * n + d] = WT[q] * rho;
    s.dust[2 * d] = s.dust[2 * o]; s.dust[2 * d + 1] = s.dust[2 * o + 1];
  }
}

export const fillWgsl = (half: boolean): string => `${half ? 'enable f16;\nalias HF = f16;' : 'alias HF = f32;'}
${HEAD}
@group(0) @binding(1) var<storage, read> list: array<vec2u>; // cell, source
@group(0) @binding(2) var<storage, read_write> t0: array<f32>; // current temperature, C
@group(0) @binding(3) var<storage, read_write> t1: array<f32>;
@group(0) @binding(4) var<storage, read_write> mac: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> h: array<HF>;
@group(0) @binding(6) var<storage, read_write> c0: array<vec2f>; // current dust, ug/m3
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= arrayLength(&list)) { return; }
  let d = list[g.x].x;
  let o = list[g.x].y;
  let t = t0[o];
  t0[d] = t;
  t1[d] = t;
  mac[d] = vec4f(0.0);
  if (d == o) { return; }
  let n = p.dims.w;
  var rho = 0.0;
  for (var q = 0u; q < 19u; q++) { rho += f32(h[q * n + o]); }
  for (var q = 0u; q < 19u; q++) { h[q * n + d] = HF(W[q] * rho); }
  c0[d] = c0[o];
}`;
