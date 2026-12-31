import physics from '../../../config/physics.json';
import type { Heater, Project, Rot, Vec3 } from '../../contracts';
import { hasHood, hoodOf } from '../../kitchen/layout';
import type { LeakFlow } from '../../leaks/flow';
import { CELL, type VoxelGrid } from '../../voxel/voxelizer';
import type { Surface } from '../core/reference';
import { ventFlow, ventNet, type Supply, type VentNet, type ZoneNode } from './vent';

const { air, lbm, room: cfg } = physics, fan = cfg.fans;
export const FAN_PARTS = 11;
export type FanKind = 'purifier' | 'laptop' | 'pc' | 'ac' | 'vent' | 'hood'; // hood: ostidan so'radi, havo tashqariga chiqadi; o'chiq payti cherdakka tabiiy tortish
// vent: xona ventilyatsiyasi — 1..4 qism = eshik tagi tirqishlari (havo kiradi, supply), 5..9 = teshik kataklari (havo chiqadi; suyuq qo'shni +x, -x, +z, -z, pastda)
export interface Fan { kind: FanKind; type: number; index: number; heater: number; flowM3h: number; powerW: number; on: boolean; clean: number; pos: Vec3; size: Vec3; rotY: Rot; supply?: Supply[]; net?: VentNet }
const VENT_OUT = 4, VENT_DIRS: [number, number, number][] = [[-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1], [0, 1, 0]];
export const isOut = (f: Fan, part: number): boolean => (f.kind === 'vent' ? part >= 1 && part <= VENT_OUT : part === 1);
export interface FanFlow { m3s: number; out: number; inFaces: number; speed: number; jetMs: number; probe: number; supply?: number[]; reverse?: boolean } // jetMs = haqiqiy chiqish tezligi; vent: supply = har eshik tirqishidan kiradigan sarf (manfiy = chiqadi), m3/s; reverse = havo quvurdan ichkariga kiradi
type V = [number, number, number];
const JET = fan.outletM2 as Partial<Record<FanKind, number>>;

const FAN_HEATERS: Heater['kind'][] = ['laptop', 'pc', 'ac'];
export const isFanHeater = (h: Heater): boolean => FAN_HEATERS.includes(h.kind);
const front = (rot: Rot): V => (rot === 90 ? [1, 0, 0] : rot === 180 ? [0, 0, -1] : rot === 270 ? [-1, 0, 0] : [0, 0, 1]);
const neg = (v: V): V => [-v[0], -v[1], -v[2]];
const dot = (a: V | number[], b: V | number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const DIRS: V[] = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];

export function fansOf(project: Project, nodes?: ZoneNode[]): Fan[] {
  const out: Fan[] = [];
  project.objects.forEach((o, index) => {
    if (o.kind === 'purifier') out.push({ kind: 'purifier', type: CELL.PURIFIER, index, heater: -1, flowM3h: o.flowM3h ?? 0, powerW: 0, on: true, clean: 1, pos: o.pos, size: o.size, rotY: o.rotY });
  });
  const net = ventNet(project, VENT_OUT, nodes);
  project.objects.forEach((o, index) => {
    if (hasHood(o)) out.push({ kind: 'hood', type: CELL.PURIFIER, index, heater: -1, flowM3h: hoodOf(o), powerW: 0, on: true, clean: 0, pos: o.pos, size: o.size, rotY: o.rotY, net });
  });
  project.heaters.forEach((h, index) => {
    if (isFanHeater(h)) out.push({ kind: h.kind as FanKind, type: CELL.HEATER, index, heater: index, flowM3h: h.flowM3h ?? 0, powerW: h.powerW, on: h.on, clean: 0, pos: h.pos, size: h.size, rotY: h.rotY });
  });
  if (net.supply.length || net.ducts.length || net.leaks.length || net.hood) out.push({ kind: 'vent', type: CELL.VENT, index: -1, heater: -1, flowM3h: 0, powerW: 0, on: true, clean: 0, pos: [0, 0, 0], size: [0, 0, 0], rotY: 0, supply: net.supply, net });
  return out;
}

export function fanDir(f: Fan, part: number): V {
  const fr = front(f.rotY), tilt = (fan.acTiltDeg * Math.PI) / 180;
  if (f.kind === 'vent') return (part <= VENT_OUT ? f.supply?.[part - 1]?.n : VENT_DIRS[part - VENT_OUT - 1]) ?? [0, 0, 0];
  if (f.kind === 'hood') return [0, 1, 0];
  if (f.kind === 'purifier') {
    if (part === 1) return [0, 1, 0];
    const code = part - 2, sx = Math.floor(code / 3) - 1, sz = (code % 3) - 1, len = Math.hypot(sx, sz) || 1;
    return [-sx / len, 0, -sz / len];
  }
  if (f.kind === 'ac') return part === 1 ? [fr[0] * Math.cos(tilt), -Math.sin(tilt), fr[2] * Math.cos(tilt)] : [0, -1, 0];
  if (f.kind === 'laptop') {
    const up = (fan.laptopTiltDeg * Math.PI) / 180;
    return part === 1 ? [-fr[0] * Math.cos(up), Math.sin(up), -fr[2] * Math.cos(up)] : [0, -1, 0];
  }
  return neg(fr);
}

export function createFanGrid(grid: VoxelGrid, fans: Fan[]) {
  const { nx, ny, dx, origin } = grid.meta, { types, aux } = grid;
  const step = (v: V | number[]) => v[0] + nx * (v[1] + ny * v[2]);
  const fluid = (i: number) => types[i] === CELL.FLUID;
  const lookup = new Map(fans.map((f, n) => [`${f.type}:${f.index}`, n]));
  const vent = fans.findIndex((f) => f.kind === 'vent');
  const fanOf = (i: number): number => (types[i] === CELL.VENT || types[i] === CELL.GAP ? vent : lookup.get(`${types[i]}:${(aux[i] & 0x0fff) - 1}`) ?? -1);
  const part = (f: Fan, i: number): number => {
    if (f.kind === 'vent') {
      if (types[i] === CELL.GAP) return (f.supply ?? []).findIndex((s) => s.opening === (aux[i] & 0x0fff) - 1) + 1;
      const side = [1, -1, nx * ny, -nx * ny, -nx].findIndex((d) => fluid(i + d));
      return side < 0 ? 0 : VENT_OUT + 1 + side;
    }
    if (f.kind === 'purifier') {
      if (fluid(i + nx)) return 1;
      const y = origin[1] + ((Math.floor(i / nx) % ny) + 0.5) * dx - f.pos[1];
      if (y < cfg.purifier.intake[0] * f.size[1] || y > cfg.purifier.intake[1] * f.size[1]) return 0;
      const open = [-1, 1, -nx * ny, nx * ny].map((d) => Number(fluid(i + d))), sx = open[1] - open[0], sz = open[3] - open[2];
      return sx || sz ? 2 + 3 * (sx + 1) + sz + 1 : 0;
    }
    if (f.kind === 'hood') return fluid(i - nx) ? 2 : 0;
    const fr = front(f.rotY);
    if (f.kind === 'laptop') {
      const c = [(i % nx) + 0.5, 0, (Math.floor(i / (nx * ny)) + 0.5)], depth = (origin[0] + c[0] * dx - f.pos[0]) * fr[0] + (origin[2] + c[2] * dx - f.pos[2]) * fr[2];
      const rear = depth < -f.size[2] / 2 + f.size[2] * fan.laptopRear, open = fluid(i + nx) || fluid(i + step(neg(fr)));
      return rear && open ? 1 : fluid(i + nx) ? 2 : 0;
    }
    const out = f.kind === 'ac' ? -nx : step(neg(fr)), inn = f.kind === 'pc' ? step(fr) : nx;
    return fluid(i + out) ? 1 : fluid(i + inn) ? 2 : 0;
  };
  return { fanOf, part, step, fluid };
}

const hoodWant = (fans: Fan[], flows: { inFaces: number }[], area: number): number[] => fans.map((f, k) => (f.kind === 'hood' ? Math.min(f.flowM3h / 3600, fan.vMaxMs * flows[k].inFaces * area) : 0));

// Butun tarmoq birga yechiladi; to'rda katagi yo'q element oldindan chiqariladi, shuning uchun port yo'q bo'lsa sum Q = 0 (massa saqlanadi). Tezlik chegarasidan oshsa hammasi bir xil ulushga kamayadi
export function retuneVents(fans: Fan[], m: { through: number[]; flows: FanFlow[] }, intakeC: number[], dx: number, leak?: LeakFlow): void {
  const at = fans.findIndex((f) => f.kind === 'vent' && f.net), net = fans[at]?.net, area = dx * dx, most = fan.vMaxMs * area;
  if (!net) return;
  const faces = net.supply.map((_, p) => m.through[FAN_PARTS * at + p + 1]), hoodAt = (object: number) => fans.findIndex((f) => f.kind === 'hood' && f.index === object), ductFaces = net.ducts.map((d) => m.flows[d.hood ? hoodAt(d.object) : at]?.inFaces ?? 0);
  const want = hoodWant(fans, m.flows, area), all = want.reduce((s, w) => s + w, 0);
  const flow = ventFlow(net, intakeC[at] ?? net.tDesign, all, { gaps: faces.map((n) => n > 0), ducts: ductFaces.map((n) => n > 0), leaks: net.leaks.map((_, k) => (leak?.faces[k] ?? 0) > 0) });
  const vent = flow.ducts.reduce((s, q, k) => s + (net.ducts[k].hood ? 0 : q), 0), load = Math.max(0, ...flow.gaps.map((q, p) => (faces[p] ? Math.abs(q) / (most * faces[p]) : 0)), ...flow.leaks.map((q, k) => (leak?.faces[k] ? Math.abs(q) / (most * leak.faces[k]) : 0)), m.flows[at].inFaces ? Math.abs(vent) / (most * m.flows[at].inFaces) : 0, ...flow.ducts.map((q, k) => (net.ducts[k].hood && ductFaces[k] ? Math.abs(q) / (most * ductFaces[k]) : 0)));
  const share = load > 1 ? 1 / load : 1, supply = flow.gaps.map((q) => q * share), hood = flow.hood * (net.ports.length ? 1 : share), pace = (q: number, n: number) => (n ? Math.abs(q) / (n * area) : 0);
  Object.assign(m.flows[at], { m3s: Math.abs(vent) * share, reverse: vent > 0, supply, speed: Math.max(pace(vent * share, m.flows[at].inFaces), ...supply.map((q, p) => pace(q, faces[p])), ...flow.leaks.map((q, k) => pace(q * share, leak?.faces[k] ?? 0))) });
  fans.forEach((f, k) => {
    if (f.kind !== 'hood') return;
    const duct = net.ducts.findIndex((d) => d.hood && d.object === f.index), q = duct >= 0 ? flow.ducts[duct] * share : all > 0 ? (-hood * want[k]) / all : 0;
    Object.assign(m.flows[k], { m3s: Math.abs(q), reverse: q > 0, speed: pace(q, m.flows[k].inFaces) });
  });
  if (leak) leak.m3s = flow.leaks.map((q) => q * share);
}

export function measureFans(grid: VoxelGrid, fans: Fan[], flags: Uint32Array, base: number) {
  const { nx, ny, dx } = grid.meta, n = FAN_PARTS * fans.length;
  const through = new Array<number>(n).fill(0), intake = fans.map((): number[] => []);
  const step = (v: V) => v[0] + nx * (v[1] + ny * v[2]);
  for (let i = 0; i < flags.length; i++) {
    const s = (flags[i] >>> 8) - base;
    if ((flags[i] & 7) !== 1 || s < 0 || s >= n || s % FAN_PARTS === 0) continue;
    const k = Math.floor(s / FAN_PARTS), p = s % FAN_PARTS, d = fanDir(fans[k], p), blows = isOut(fans[k], p);
    for (const dir of DIRS) {
      const j = i + step(dir);
      if (flags[j] !== 0) continue;
      const c = dot(d, dir);
      if (blows && c > fan.faceK) through[s]++;
      if (!blows && c < -fan.faceK) { through[s]++; intake[k].push(j); }
    }
  }
  const flows: FanFlow[] = fans.map((f, k) => {
    const count = (blows: boolean) => through.slice(FAN_PARTS * k, FAN_PARTS * (k + 1)).reduce((sum, faces, p) => sum + (p > 0 && isOut(f, p) === blows ? faces : 0), 0);
    const out = count(true), inFaces = count(false);
    const want = out && inFaces && (f.on || f.kind === 'ac') ? f.flowM3h / 3600 : 0, m3s = Math.min(want, fan.vMaxMs * out * dx * dx), probe = intake[k].length ? intake[k][intake[k].length >> 1] : -1;
    if (f.kind === 'vent') return { m3s: 0, out, inFaces, probe, speed: 0, jetMs: 0 };
    const face = out ? m3s / (out * dx * dx) : 0, slot = JET[f.kind], jetMs = slot ? Math.max(face, Math.min(fan.jetMaxMs, m3s / slot)) : face;
    return { m3s, out, inFaces, speed: Math.max(face, (Math.sqrt(face * jetMs) * lbm.maU) / lbm.maJet), jetMs, probe };
  });
  return { through, flows };
}

// flow = yuz orqali o'tish (- puflaydi, + so'radi), u = yo'nalish; puflashda uzunligi haqiqiy chiqish tezligi (lattice)
export function fanSurfaces(fans: Fan[], m: ReturnType<typeof measureFans>, dt: number, dx: number, intakeC: number[], active: boolean[], t0: number, faces: number[]): Surface[] {
  const list: Surface[] = [];
  fans.forEach((f, k) => {
    const { m3s, out, inFaces, supply, reverse, jetMs } = m.flows[k], lat = (m3s * dt) / (dx * dx * dx), s0 = FAN_PARTS * k, turn = reverse ? -1 : 1;
    const heat = f.kind === 'ac' ? (f.on && active[f.heater] !== false ? -f.powerW : 0) : f.kind === 'purifier' ? 0 : f.powerW;
    if (m3s === 0 && !supply?.some((g) => g !== 0)) {
      const all = faces.slice(s0, s0 + FAN_PARTS).reduce((a, b) => a + b, 0), q = all && f.on ? (heat * dt) / (air.rhoCp * dx * dx * dx * all) : 0;
      for (let p = 0; p < FAN_PARTS; p++) list.push({ q });
      return;
    }
    const along = (p: number, size: number): V => { const d = fanDir(f, p); return [d[0] * size, d[1] * size, d[2] * size]; };
    list.push({});
    for (let p = 1; p < FAN_PARTS; p++) {
      const count = m.through[s0 + p];
      if (!count) list.push({});
      else if (isOut(f, p)) {
        const flow = supply ? -((supply[p - 1] ?? 0) * dt) / (dx * dx * dx * count) : -lat / out;
        list.push(flow !== 0 ? { t: f.supply ? f.supply[p - 1].t : (intakeC[k] ?? t0) + heat / (air.rhoCp * m3s), u: along(p, supply ? -flow : (jetMs * dt) / dx), flow } : {});
      }
      else list.push(lat > 0 ? { t: f.net?.tOut, u: along(p, (turn * lat) / inFaces), flow: (turn * lat) / inFaces } : {});
    }
  });
  return list;
}

export function fanDust(fans: Fan[], m: ReturnType<typeof measureFans>, dtd: number, dx: number, put: (s: number, gPur: number, gOut: number, clean: number, source?: 'room' | 'outside') => void): void {
  fans.forEach((f, k) => {
    const { m3s, out, inFaces, supply, reverse } = m.flows[k], lat = (m3s * dtd) / (dx * dx * dx), s0 = FAN_PARTS * k;
    for (let p = 1; p < FAN_PARTS; p++) {
      const faces = m.through[s0 + p], from = f.supply?.[p - 1];
      if (f.kind !== 'vent' && f.kind !== 'hood') { if (isOut(f, p)) { if (out) put(s0 + p, 0, lat / out, f.clean); } else if (inFaces) put(s0 + p, lat / inFaces, 0, f.clean); continue; }
      const enter = !faces ? 0 : isOut(f, p) ? ((supply?.[p - 1] ?? 0) * dtd) / (dx * dx * dx) : ((reverse ? 1 : -1) * lat * faces) / inFaces;
      if (enter > 0) put(s0 + p, 0, enter / faces, 1, from && !from.outside ? 'room' : 'outside'); else put(s0 + p, faces ? -enter / faces : 0, 0, 0);
    }
  });
}
