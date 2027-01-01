import editor from '../../../config/editor.json';
import physics from '../../../config/physics.json';
import type { StayCause, Vec3 } from '../../contracts';
import { draftRate } from '../../solver/comfort/ref';
import type { DraftTile } from '../calc/drafts';
import { CAUSES, CO2_ROOM, co2At, hoursTo, sharesAt, type Around, type RoomAir } from '../calc/exposure';
import { at, isOpen, radiantAt, type Field, type RoomNow } from '../calc/scan';

const cfg = editor.report.fog, stay = physics.stay, S = 8;
export type Puffs = Float32Array; // x, y, z, strength 0..1 of every soft cloud
export interface HarmFog { cause: StayCause; hours: [number, number]; puffs: Puffs } // safe time by this cause at the edge and in the densest part
export interface Fog { harm: HarmFog[]; whole: { cause: StayCause; hours: number }[]; areaM2: number; cellM: number; hidden: Puffs } // whole: too much even in the best part of the room, so it is told in words
interface Blocks { dims: Vec3; cell: number; origin: Vec3; n: number; air: Float32Array } // air: v, draft rate, T, CO2 excess, age, PM2.5, -, 1 = a place where people are

// The coarse grid once more in blocks of ~cellM; the body feels the air around it, so every block is the mean with its neighbours
function blocksOf(f: Field): Blocks {
  const g = Math.max(1, Math.round(cfg.cellM / f.cell)), dims = f.dims.map((d) => Math.ceil(d / g)) as Vec3, cell = g * f.cell, n = dims[0] * dims[1] * dims[2], raw = new Float32Array(n * S), air = new Float32Array(n * S);
  for (let z = 0; z < f.dims[2]; z++) for (let y = 0; y < f.dims[1]; y++) for (let x = 0; x < f.dims[0]; x++) {
    const i = x + f.dims[0] * (y + f.dims[1] * z), o = S * (Math.floor(x / g) + dims[0] * (Math.floor(y / g) + dims[1] * Math.floor(z / g)));
    if (!isOpen(f, i)) continue;
    const [v, v2, t] = f.scan.subarray(S * i, S * i + 3);
    [v, draftRate(v, v2, t), t, f.air?.[S * i + 1] ?? 0, f.air?.[S * i + 2] ?? 0, f.flow[S * i + 1]].forEach((q, k) => { raw[o + k] += q; });
    raw[o + 7]++;
  }
  for (let z = 0; z < dims[2]; z++) for (let y = 0; y < dims[1]; y++) for (let x = 0; x < dims[0]; x++) {
    const o = S * (x + dims[0] * (y + dims[1] * z)), high = f.origin[1] + (y + 0.5) * cell;
    if (raw[o + 7] < (g * g * g) / 2) continue;
    let count = 0;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const [p, q, r] = [x + a, y + b, z + c], j = S * (p + dims[0] * (q + dims[1] * r));
      if (p < 0 || q < 0 || r < 0 || p >= dims[0] || q >= dims[1] || r >= dims[2] || !raw[j + 7]) continue;
      for (let k = 0; k < 6; k++) air[o + k] += raw[j + k];
      count += raw[j + 7];
    }
    for (let k = 0; k < 6; k++) air[o + k] /= count;
    air[o + 6] = raw[o + 1] / raw[o + 7]; // draft rate of the block itself
    if (high > 0 && high < physics.comfort.topM) air[o + 7] = 1;
  }
  return { dims, cell, origin: f.origin, n, air };
}

// Mean radiant temperature on a wide net (it changes slowly), linear in between; points inside walls and furniture hardly count
function radiantNet(f: Field, airC: number): (p: Vec3) => number {
  const step = cfg.nodeM, [nx, nz] = [0, 2].map((a) => Math.ceil((f.dims[a] * f.cell) / step) + 1), [low, high] = cfg.nodeY;
  const nodes = Array.from({ length: nx * nz }, (_, k) => {
    const [lower, upper] = [low, high].map((y): Vec3 => [f.origin[0] + (k % nx) * step, y, f.origin[2] + Math.floor(k / nx) * step]);
    return { weight: isOpen(f, at(f, upper)) ? 1 : 1e-3, t: [radiantAt(f, lower, airC), radiantAt(f, upper, airC)] };
  });
  return ([x, y, z]) => {
    const u = (x - f.origin[0]) / step, w = (z - f.origin[2]) / step, [i, j] = [Math.floor(u), Math.floor(w)], up = Math.min(1, Math.max(0, (y - low) / (high - low)));
    let sum = 0, all = 0;
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const node = nodes[Math.min(nx - 1, i + a) + nx * Math.min(nz - 1, j + b)], share = (a ? u - i : 1 - u + i) * (b ? w - j : 1 - w + j) * node.weight;
      sum += share * (node.t[0] * (1 - up) + node.t[1] * up); all += share;
    }
    return all > 0 ? sum / all : airC;
  };
}

// The places where a sitting person can stay the shortest (PHYSICS.md 12), at most maxShare of the space for people: a limit is used up within harmH hours and clearly sooner than in the best part of the room
export function harmFog(f: Field, room: RoomNow, outdoorC: number, hidden: DraftTile[], tileM: number): Fog {
  const b = blocksOf(f), harmH = editor.report.harmH, here = Array.from({ length: b.n }, (_, i) => i).filter((i) => b.air[S * i + 7] === 1), radiant = radiantNet(f, here.reduce((s, i) => s + b.air[S * i + 2], 0) / Math.max(1, here.length));
  const gas: RoomAir = { k: room.k, gain: ((room.peopleLh || physics.airq.person.co2Lh.sit) * 1000) / room.volumeM3 }, shares = Object.fromEntries(CAUSES.map((c) => [c, new Float32Array(b.n)])) as Record<StayCause, Float32Array>;
  const point = (i: number): Vec3 => [b.origin[0] + ((i % b.dims[0]) + 0.5) * b.cell, b.origin[1] + ((Math.floor(i / b.dims[0]) % b.dims[1]) + 0.5) * b.cell, b.origin[2] + (Math.floor(i / (b.dims[0] * b.dims[1])) + 0.5) * b.cell];
  for (const i of here) {
    const [speed, draftPct, airC, , age, pm25] = b.air.subarray(S * i, S * i + 6), ageShare = f.air && room.ageS > 0 ? Math.min(stay.ageShare[1], Math.max(stay.ageShare[0], age / room.ageS)) : 1;
    const around: Around = { airC, radiantC: radiant(point(i)), speed, draftPct, pm25, co2: room.co2, ageShare }, own = sharesAt('sit', around, gas, outdoorC, harmH);
    for (const c of CAUSES) shares[c][i] = own[c];
  }
  const columns = new Set<number>();
  const hoursAt = (c: StayCause, share: number): number => {
    if (c !== 'co2') return harmH / share;
    const mean: Around = { airC: 0, radiantC: 0, speed: 0, draftPct: 0, pm25: 0, co2: room.co2, ageShare: 1 };
    return hoursTo(CO2_ROOM, (h) => (co2At(mean, gas, h) * share * CO2_ROOM) / co2At(mean, gas, harmH));
  };
  const levels = CAUSES.map((cause) => { const low = here.map((i) => shares[cause][i]).sort((x, y) => x - y)[Math.floor(cfg.bestShare * here.length)] ?? 0; return { cause, low, level: Math.max(1, low + cfg.overShare) }; });
  const spots = here.flatMap((i) => { // the cause that acts first gives the colour
    const list = levels.filter((l) => shares[l.cause][i] >= l.level).map((l) => ({ i, cause: l.cause, hours: hoursAt(l.cause, shares[l.cause][i]) }));
    return list.length ? [list.reduce((x, y) => (y.hours < x.hours ? y : x))] : [];
  }).sort((x, y) => x.hours - y.hours).slice(0, Math.ceil(cfg.maxShare * here.length));
  const edge = spots[spots.length - 1]?.hours ?? 0, peak = Math.min(edge / (1 + cfg.minSpan), spots[Math.floor((1 - cfg.peakShare) * spots.length)]?.hours ?? 0);
  const harm = CAUSES.flatMap((cause): HarmFog[] => {
    const own = spots.filter((p) => p.cause === cause), flat = new Set(own.map(({ i }) => (i % b.dims[0]) + b.dims[0] * Math.floor(i / (b.dims[0] * b.dims[1]))));
    if (flat.size * b.cell ** 2 < cfg.minM2) return [];
    flat.forEach((c) => columns.add(c));
    return [{ cause, hours: [own[own.length - 1].hours, own[Math.floor((1 - cfg.peakShare) * own.length)].hours], puffs: Float32Array.from(own.flatMap(({ i, hours }) => [...point(i), Math.min(1, (1 / hours - 1 / edge) / (1 / peak - 1 / edge))])) }];
  }).sort((x, y) => x.hours[1] - y.hours[1]);
  const slow = here.flatMap((i) => { // the hidden draft at its real height: air above the lower limit over the marked tiles
    const p = point(i), dr = Math.max(b.air[S * i + 6], b.air[S * i + 1]), [low, high] = stay.hiddenPct, near = hidden.some((c) => Math.max(Math.abs(c.x - p[0]), Math.abs(c.z - p[2])) <= (tileM + b.cell) / 2);
    return near && dr >= low ? [...p, Math.min(1, (dr - low) / (high - low))] : [];
  });
  return {
    harm, areaM2: columns.size * b.cell ** 2, cellM: b.cell, hidden: Float32Array.from(slow),
    whole: levels.filter((l) => l.low >= 1).map((l) => ({ cause: l.cause, hours: hoursAt(l.cause, l.low) })).sort((x, y) => x.hours - y.hours),
  };
}
