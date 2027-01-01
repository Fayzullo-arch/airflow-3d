import editor from '../../../config/editor.json';
import physics from '../../../config/physics.json';
import type { DraftSource, HiddenDraft, LeakDraft, Opening, Project, Vec3 } from '../../contracts';
import { isShared } from '../../annex/plan';
import { openWidth, wallPoint } from '../../geometry/openings';
import { roomWalls, type Wall } from '../../geometry/shape';
import { bandOf, leaksOf } from '../../leaks/cracks';
import { boxOf, type Box } from '../../placement/parts';
import { nodesOf, ventFlow, ventNet } from '../../solver/fans/vent';
import { at, isOpen, meanAt, type Field } from './scan';

const cfg = editor.report, stay = physics.stay, S = 8;
type Part = HiddenDraft['part'];
const PARTS = Object.entries(stay.partsM) as [Part, number][];

// Air coming in through joints, cracks and under doors, the strongest first
export function leakDrafts(project: Project, meanC: number): LeakDraft[] {
  const walls = roomWalls(project.room), net = ventNet(project, Infinity, nodesOf(project, meanC)), flow = ventFlow(net, meanC), { leaks, cracks } = leaksOf(project), tempC = project.env.outdoorTempC, found = new Map<string, LeakDraft>();
  const add = (key: string, d: LeakDraft) => { const was = found.get(key); if (d.flowM3h > 0) found.set(key, was ? { ...(d.flowM3h > was.flowM3h ? d : was), flowM3h: was.flowM3h + d.flowM3h } : d); };
  leaks.forEach((l, k) => {
    const m3h = flow.leaks[k] * 3600, wall = walls[l.wall], o = project.openings[l.index];
    if (l.kind === 'window') { const [x, z] = wallPoint(wall, o.offset + o.width / 2, 0.02); return add(`w${l.index}`, { at: [x, l.y, z], kind: 'window', flowM3h: m3h, tempC }); }
    const own = cracks.filter((c) => c.wall === l.wall && bandOf(c.y, project.room.height) === l.band);
    for (const c of own) { const mid = c.pts[c.pts.length >> 1], [x, z] = wallPoint(wall, mid[0], 0.02); add(`c${l.wall}`, { at: [x, mid[1], z], kind: 'wall', flowM3h: m3h / own.length, tempC }); }
  });
  net.supply.forEach((s, k) => { const o = project.openings[s.opening], [x, z] = wallPoint(walls[o.wall], o.offset + o.width / 2, 0.02); add(`d${s.opening}`, { at: [x, 0.03, z], kind: 'door', flowM3h: flow.gaps[k] * 3600, tempC: s.t }); });
  return [...found.values()].filter((d) => d.flowM3h >= cfg.leaks.minM3h).sort((a, b) => b.flowM3h - a.flowM3h).slice(0, cfg.leaks.max);
}

interface Origin { source: DraftSource; id?: string; box: Box }
const around = (walls: Wall[], o: { wall: number; from: number; to: number; low: number; high: number }): Box => {
  const p = [wallPoint(walls[o.wall], o.from, 0), wallPoint(walls[o.wall], o.to, cfg.hidden.inwardM)], x = p.map((q) => q[0]), z = p.map((q) => q[1]);
  return { min: [Math.min(...x), o.low, Math.min(...z)], max: [Math.max(...x), o.high, Math.max(...z)] };
};
// Everything that can push or drop cool air into the room
function originsOf(project: Project, leaks: LeakDraft[]): Origin[] {
  const walls = roomWalls(project.room), has = (kind: LeakDraft['kind']) => leaks.some((l) => l.kind === kind), open = (o: Opening) => openWidth(o) > 0;
  return [
    ...project.openings.filter((o) => o.kind === 'window' || open(o) || (o.gapCm ?? 0) > 0 || isShared(project, o.wall)).map((o): Origin => ({
      source: o.kind === 'door' ? 'door' : open(o) || has('window') ? 'window' : 'glass', id: o.id,
      box: around(walls, { wall: o.wall, from: o.offset, to: o.offset + o.width, low: o.sill, high: o.sill + (o.kind === 'door' && !open(o) ? 0.1 : o.height) }),
    })),
    ...(has('wall') ? leaksOf(project).cracks.map((c): Origin => ({ source: 'wall', box: around(walls, { wall: c.wall, from: Math.min(...c.pts.map((p) => p[0])), to: Math.max(...c.pts.map((p) => p[0])), low: Math.min(...c.pts.map((p) => p[1])), high: Math.max(...c.pts.map((p) => p[1])) }) })) : []),
    ...project.heaters.filter((h) => h.on && (h.flowM3h ?? 0) > 0).map((h): Origin => ({ source: 'fan', id: h.id, box: boxOf(h) })),
    ...project.objects.filter((o) => o.kind === 'purifier' && (o.flowM3h ?? 0) > 0).map((o): Origin => ({ source: 'fan', id: o.id, box: boxOf(o) })),
    ...project.objects.filter((o) => o.kind === 'vent').map((o): Origin => ({ source: 'vent', id: o.id, box: boxOf(o) })),
  ];
}
const gap = (b: Box, p: Vec3): number => Math.hypot(...[0, 1, 2].map((a) => Math.max(0, b.min[a] - p[a], p[a] - b.max[a])));

// Follows the air backwards from a point until it meets one of the origins
function traceBack(f: Field, from: Vec3, origins: Origin[]): Origin | null {
  let p = from;
  for (let walked = 0; walked < cfg.hidden.farM; walked += f.cell / 2) {
    const hit = origins.find((o) => gap(o.box, p) <= cfg.hidden.reachM);
    if (hit) return hit;
    const i = at(f, p);
    if (!isOpen(f, i)) return null;
    const u = [4, 5, 6].map((q) => f.flow[S * i + q]), size = Math.hypot(...u);
    if (size < 1e-9) return null;
    p = [0, 1, 2].map((a) => p[a] - (u[a] / size) * (f.cell / 2)) as Vec3;
  }
  return null;
}

// Places with a weak steady draft: DR between the two limits at the ankles, waist or neck and nowhere above the usual limit (those already belong to the draft zone)
export interface DraftTile { x: number; z: number; part: Part; dr: number; speed: number; tempC: number }
export function hiddenTiles(f: Field, tileM: number): DraftTile[] {
  const [low, high] = stay.hiddenPct, out: DraftTile[] = [], [ox, , oz] = f.origin;
  for (let x = ox + tileM / 2; x < ox + f.dims[0] * f.cell; x += tileM) for (let z = oz + tileM / 2; z < oz + f.dims[2] * f.cell; z += tileM) {
    const list = PARTS.flatMap(([part, y]) => { const m = isOpen(f, at(f, [x, y, z])) ? meanAt(f, [x, y, z], tileM / 2) : null; return m?.n ? [{ x, z, part, dr: m.dr, speed: m.v, tempC: m.t }] : []; });
    const top = list.reduce<DraftTile | null>((a, b) => (!a || b.dr > a.dr ? b : a), null);
    if (top && top.dr > low && top.dr <= high) out.push(top);
  }
  return out;
}
export function hiddenDrafts(f: Field, project: Project, leaks: LeakDraft[], tileM: number): { list: HiddenDraft[]; tiles: DraftTile[] } {
  const all = hiddenTiles(f, tileM), key = (x: number, z: number) => `${Math.round(x / tileM - 0.5)},${Math.round(z / tileM - 0.5)}`, left = new Map(all.map((c) => [key(c.x - f.origin[0], c.z - f.origin[2]), c])), groups: DraftTile[][] = [];
  for (const [first, tile] of left) {
    if (!left.delete(first)) continue;
    const group = [tile];
    for (let k = 0; k < group.length; k++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = key(group[k].x - f.origin[0] + dx * tileM, group[k].z - f.origin[2] + dz * tileM), c = left.get(next);
      if (c) { left.delete(next); group.push(c); }
    }
    if (group.length >= cfg.hidden.minTiles) groups.push(group);
  }
  const origins = originsOf(project, leaks), kept = groups.sort((a, b) => b.reduce((s, c) => s + c.dr, 0) - a.reduce((s, c) => s + c.dr, 0)).slice(0, cfg.hidden.max);
  return {
    tiles: kept.flat(),
    list: kept.map((group): HiddenDraft => {
      const order = [...group].sort((a, b) => b.dr - a.dr), peak = order[0], votes = new Map<string, { n: number; o: Origin | null }>(); // several starting points: the flow at one point changes all the time
      for (const c of order.slice(0, 9)) { const o = traceBack(f, [c.x, stay.partsM[c.part], c.z], origins), k = o ? `${o.source}${o.id ?? ''}` : ''; votes.set(k, { n: (votes.get(k)?.n ?? 0) + 1, o }); }
      const won = [...votes.values()].filter((v) => v.o).sort((a, b) => b.n - a.n)[0]?.o;
      return { at: [peak.x, stay.partsM[peak.part], peak.z], part: peak.part, draftPct: peak.dr, speed: peak.speed, tempC: peak.tempC, areaM2: group.length * tileM * tileM, source: won?.source ?? 'inner', ...(won?.id ? { sourceId: won.id } : {}) };
    }),
  };
}
