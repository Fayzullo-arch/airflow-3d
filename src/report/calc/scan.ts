import physics from '../../../config/physics.json';
import type { PersonPose, Project, Rot, StayPlace, Vec2, Vec3 } from '../../contracts';
import { breathOf, peopleOf, poseOf, poseSize } from '../../people/body';
import { seatsOf } from '../../people/seats';
import { boxOf, partBox } from '../../placement/parts';
import { draftRate } from '../../solver/comfort/ref';
import { stayOf, type Stay } from './exposure';

const cfg = physics.stay, airq = physics.airq, S = 8;
// Three volumes on one coarse grid: scan = (v, v2, T, fluid share, surface T, has surface), air = (-, CO2 excess, age, -, dust), flow = (T, PM2.5, -, solid, ux, uy, uz)
export interface Field { dims: Vec3; cell: number; origin: Vec3; scan: Float32Array; air: Float32Array | null; flow: Float32Array; toMs: number }
export interface RoomNow { co2: number; ageS: number; pm25: number; k: number; peopleLh: number; volumeM3: number } // room means: CO2 excess ppm, age s; exchange 1/h; CO2 breathed out by the people in the room, l/h
export interface Spot { pose: PersonPose; at: Vec3; rotY: Rot; host?: string; person?: string }
export interface Rated extends StayPlace { load: number }
export interface Tile { x: number; z: number; rank: number; safeH: number }
export interface Mean { v: number; t: number; dr: number; co2: number; age: number; pm25: number; n: number }

export const at = (f: Field, p: Vec3): number => {
  const q = [0, 1, 2].map((a) => Math.floor((p[a] - f.origin[a]) / f.cell));
  return q.every((v, a) => v >= 0 && v < f.dims[a]) ? q[0] + f.dims[0] * (q[1] + f.dims[1] * q[2]) : -1;
};
export const isOpen = (f: Field, i: number): boolean => i >= 0 && f.scan[S * i + 3] >= 0.5;

// Mean of the air cells within r of a point
export function meanAt(f: Field, p: Vec3, r = cfg.aroundM): Mean {
  const out: Mean = { v: 0, t: 0, dr: 0, co2: 0, age: 0, pm25: 0, n: 0 }, k = Math.ceil(r / f.cell);
  for (let z = -k; z <= k; z++) for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) {
    if (Math.hypot(x, y, z) * f.cell > r) continue;
    const i = at(f, [p[0] + x * f.cell, p[1] + y * f.cell, p[2] + z * f.cell]);
    if (!isOpen(f, i)) continue;
    const [v, v2, t] = f.scan.subarray(S * i, S * i + 3);
    out.v += v; out.t += t; out.dr += draftRate(v, v2, t); out.n++;
    out.co2 += f.air?.[S * i + 1] ?? 0; out.age += f.air?.[S * i + 2] ?? 0; out.pm25 += f.flow[S * i + 1];
  }
  if (out.n) for (const key of ['v', 't', 'dr', 'co2', 'age', 'pm25'] as const) out[key] /= out.n;
  return out;
}

// Even directions on a sphere; mean radiant temperature = mean of the fourth powers of the surfaces the body sees
const DIRS = Array.from({ length: cfg.rays }, (_, k): Vec3 => { const y = 1 - (2 * k + 1) / cfg.rays, r = Math.sqrt(1 - y * y), a = k * Math.PI * (3 - Math.sqrt(5)); return [r * Math.cos(a), y, r * Math.sin(a)]; });
export function radiantAt(f: Field, p: Vec3, airC: number): number {
  const K = physics.air.kelvin, far = Math.hypot(...f.dims);
  let sum = 0;
  for (const d of DIRS) {
    let seen = airC, inside = !isOpen(f, at(f, p));
    for (let s = 1; s < far; s++) {
      const i = at(f, [p[0] + d[0] * s * f.cell, p[1] + d[1] * s * f.cell, p[2] + d[2] * s * f.cell]);
      if (i < 0) break;
      if (isOpen(f, i)) { inside = false; continue; }
      if (inside && s * f.cell < 0.45) continue; // the body itself is solid in the grid
      if (f.scan[S * i + 5] > 0) seen = f.scan[S * i + 4];
      break;
    }
    sum += (seen + K) ** 4;
  }
  return (sum / DIRS.length) ** 0.25 - K;
}

// Measuring points of a body (ISO 7726 heights): three along it, the middle one first
function pointsOf({ pose, at: [x, y, z], rotY }: Spot): Vec3[] {
  if (pose === 'sleep') return [0, -0.72, 0.7].map((d) => partBox({ pos: [x, y, z], size: poseSize('sleep'), rotY }, { size: [0, 0, 0], at: [0, 0.3, d] }).min);
  const { ankle, waist, neck } = cfg.partsM;
  return pose === 'sit' ? [[x, y + waist, z], [x, ankle, z], [x, y + neck, z]] : [[x, neck, z], [x, ankle, z], [x, 1.7, z]];
}

export function rate(f: Field, room: RoomNow, spot: Spot, outdoorC: number): (Rated & { stay: Stay }) | null {
  const points = pointsOf(spot), list = points.map((p) => meanAt(f, p)).filter((m) => m.n > 0);
  if (!list.length) return null;
  const mean = (key: 'v' | 't') => list.reduce((s, m) => s + m[key], 0) / list.length, airC = mean('t'), speed = mean('v'), head = list[list.length - 1], draftPct = Math.max(...list.map((m) => m.dr));
  const mouth = spot.pose === 'sleep' ? points[1] : spot.pose === 'sit' ? points[2] : ([spot.at[0], 1.6, spot.at[2]] as Vec3), breath = meanAt(f, mouth), air = breath.n ? breath : head;
  const ageShare = f.air && room.ageS > 0 ? Math.min(cfg.ageShare[1], Math.max(cfg.ageShare[0], air.age / room.ageS)) : 1;
  const stay = stayOf(spot.pose, { airC, radiantC: radiantAt(f, points[0], airC), speed, draftPct, pm25: air.pm25, co2: room.co2, ageShare }, { k: room.k, gain: ((room.peopleLh || airq.person.co2Lh[spot.pose]) * 1000) / room.volumeM3 }, outdoorC);
  return { ...spot, safeH: stay.safeH, cause: stay.cause, after: stay.after, load: stay.load, stay, tempC: airC, pmv: stay.pmv, speed, draftPct, co2Ppm: (f.air ? air.co2 : room.co2) + airq.outdoorPpm, pm25: air.pm25, ageMin: (f.air ? air.age : room.ageS) / 60 };
}

const NEED: Record<PersonPose, [number, number, number]> = { stand: [0.45, 1.75, 0.45], sit: [0.55, 1.3, 0.95], sleep: [0.75, 0.9, 1.95] }; // free space for a place that is not on furniture, m
export const BED_Y = 0.45; // a bed is assumed there
function roomy(f: Field, [x, z]: Vec2, pose: PersonPose, rotY: Rot): boolean {
  const b = boxOf({ pos: [x, 0.06, z], size: NEED[pose], rotY });
  for (let px = b.min[0]; px <= b.max[0] + 1e-6; px += f.cell / 2) for (let pz = b.min[2]; pz <= b.max[2] + 1e-6; pz += f.cell / 2) for (let py = b.min[1] + f.cell / 2; py < b.max[1]; py += f.cell) if (!isOpen(f, at(f, [px, py, pz]))) return false;
  return true;
}

export interface Scan { places: (Rated & { stay: Stay })[]; people: (Rated & { stay: Stay })[]; tiles: Tile[] }
export function scanRoom(f: Field, room: RoomNow, project: Project, tileM: number): Scan {
  const out = project.env.outdoorTempC, places: Scan['places'] = [], tiles: { x: number; z: number; loads: number[]; safeH: number }[] = [], add = (spot: Spot) => { const r = rate(f, room, spot, out); if (r) places.push(r); return r; };
  const people = peopleOf(project).flatMap((o) => { const r = rate(f, room, { pose: poseOf(o), at: poseOf(o) === 'sleep' ? [o.pos[0], breathOf(o).mouth[1] - 0.24, o.pos[2]] : o.pos, rotY: o.rotY, ...(o.attachTo ? { host: o.attachTo } : {}), person: o.id }, out); return r ? [r] : []; });
  for (const o of project.objects) for (const s of seatsOf(o)) add({ pose: s.pose, at: s.pos, rotY: s.rotY, host: o.id });
  const [nx, , nz] = f.dims, [ox, , oz] = f.origin;
  for (let x = ox + tileM / 2; x < ox + nx * f.cell; x += tileM) for (let z = oz + tileM / 2; z < oz + nz * f.cell; z += tileM) {
    const loads: number[] = [];
    let safeH: number = cfg.capH;
    for (const pose of ['stand', 'sit', 'sleep'] as PersonPose[]) {
      const turns: Rot[] = pose === 'stand' ? [0] : pose === 'sit' ? [0, 90, 180, 270] : [0, 90], rotY = turns.find((r) => roomy(f, [x, z], pose, r));
      if (rotY === undefined) continue;
      const r = add({ pose, at: [x, pose === 'sleep' ? BED_Y : 0, z], rotY });
      if (r && pose !== 'sleep') { loads.push(r.load); safeH = Math.min(safeH, r.safeH); }
    }
    if (loads.length) tiles.push({ x, z, loads, safeH });
  }
  // rank 0 = best, 1 = worst: the mean place of a tile among all tiles, standing and sitting
  const ranks = [0, 1].map((q) => { const order = tiles.filter((c) => c.loads.length > q).sort((a, b) => a.loads[q] - b.loads[q]); return new Map(order.map((c, k) => [c, order.length > 1 ? k / (order.length - 1) : 0])); });
  return { places, people, tiles: tiles.map((c) => { const list = ranks.flatMap((m) => m.get(c) ?? []); return { x: c.x, z: c.z, safeH: c.safeH, rank: list.reduce((s, v) => s + v, 0) / list.length }; }) };
}

// The best and the worst place for every posture; furniture that is already there is preferred. same = difference of the load that does not matter (share of one limit): such places are equal and none of them is called harmful.
// Places of different postures are kept gapM apart if that costs at most the share spread of the whole difference
export function pickPlaces({ places }: Scan, { gapM, same, spread }: { gapM: number; same: number; spread: number }): { best: Rated[]; worst: Rated[] } {
  const best: Rated[] = [], worst: Rated[] = [];
  const choose = (into: Rated[], list: Rated[], tol: number) => { // list: the most fitting place first
    const off = (p: Rated) => Math.abs(p.load - list[0].load), free = list.filter((p) => off(p) <= tol && into.every((q) => Math.hypot(q.at[0] - p.at[0], q.at[2] - p.at[2]) >= gapM));
    into.push(free.find((p) => p.host && off(p) <= same) ?? free[0] ?? list[0]);
  };
  for (const pose of ['stand', 'sit', 'sleep'] as PersonPose[]) {
    const list = places.filter((p) => p.pose === pose).sort((a, b) => a.load - b.load);
    if (!list.length) continue;
    const low = list[0].load, tol = Math.max(same, spread * (list[list.length - 1].load - low)), bad = list.filter((p) => p.load > low + same).reverse();
    choose(best, list, tol);
    if (bad.length) choose(worst, bad, tol);
  }
  return { best, worst };
}
