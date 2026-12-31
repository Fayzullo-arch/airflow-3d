import editor from '../../config/editor.json';
import { LIMITS, type CornerSide, type KitchenModule, type KitchenSpec, type KitchenStyle, type Project, type SceneObject, type Vec2 } from '../contracts';
import { isBaseboard, isSolidHeater, isSolidObject } from '../geometry/objects';
import { alongWall, wallPoint } from '../geometry/openings';
import { clamp, shapeToPoints, wallsOf, type Wall } from '../geometry/shape';
import { cornerBoxes } from '../placement/parts';
import { facing, nearestWall } from '../placement/snap';
import { sum, topOf, type Kitchen } from './layout';

const cfg = editor.kitchen, EPS = 1e-6, RANGE = LIMITS.kitchenBlockM;
const cm = (v: number): number => Math.round(v * 100) / 100, exact = (v: number): number => Number(v.toFixed(4));
const isFlex = (m: KitchenModule): boolean => m.kind === 'cabinet' || m.kind === 'drawers';

export const defaultSpec = (wall: number): KitchenSpec => ({
  wall, modules: [], turn: [], style: cfg.style as KitchenStyle, hob: { on: false, powerW: cfg.hobW }, hood: { on: false, flowM3h: cfg.hoodM3h },
});

// Devor bo'ylab bo'sh oraliqlar: eshiklar, past derazalar va boshqa buyumlar tashlab o'tiladi
export function freeSpans(project: Project, wall: Wall, skip: string): Vec2[] {
  const busy: Vec2[] = project.openings.filter((o) => o.wall === wall.index && o.sill < cfg.counterM - EPS).map((o) => [o.offset, o.offset + o.width]);
  const top = topOf(project.room.height);
  for (const it of [...project.heaters.filter((h) => isSolidHeater(h) && !isBaseboard(h)), ...project.objects.filter((o) => o.id !== skip && isSolidObject(o))]) for (const b of cornerBoxes(it)) {
    if (b.min[1] > top - EPS) continue;
    const pts: Vec2[] = [[b.min[0], b.min[2]], [b.max[0], b.min[2]], [b.max[0], b.max[2]], [b.min[0], b.max[2]]], inward = pts.map(([x, z]) => (x - wall.a[0]) * wall.n[0] + (z - wall.a[1]) * wall.n[1]), s = pts.map(([x, z]) => alongWall(wall, x, z));
    if (Math.min(...inward) < cfg.depthM - EPS && Math.max(...inward) > EPS) busy.push([Math.min(...s), Math.max(...s)]);
  }
  const out: Vec2[] = [];
  let from = 0;
  for (const [a, b] of [...busy.sort((p, q) => p[0] - q[0]), [wall.length, wall.length]]) {
    if (Math.min(a, wall.length) - from > EPS) out.push([from, Math.min(a, wall.length)]);
    from = Math.max(from, b);
  }
  return out;
}

function flexBlocks(length: number): KitchenModule[] {
  const n = Math.max(1, Math.ceil(length / cfg.flexM - EPS)), w = Math.floor((length / n) * 100 + EPS) / 100;
  return Array.from({ length: n }, (_, i) => ({ kind: i % 2 ? 'cabinet' : 'drawers', w: i === n - 1 ? cm(length - w * (n - 1) - 0.0049) : w }));
}

// Devor uzunligiga mos to'plam: bir nechta tartibdan deraza oldiga plita yoki muzlatgich tushmaydigani tanlanadi
export function autoModules(length: number, along: number, windows: Vec2[], corner?: CornerSide): KitchenModule[] | null {
  const base = cfg.blockM, full = length >= 3 * base - EPS;
  if (length < 2 * base - EPS) return null;
  const rest = Math.max(0, length - (full ? 3 : 2) * base), flex = rest >= RANGE[0] ? flexBlocks(rest) : [], spare = flex.length ? 0 : Math.floor(rest * 100 + EPS) / 100;
  const patterns = full ? ['F1S0H2', '2H0S1F', 'F2H0S1', '1S0H2F'] : ['1S0H2', '2H0S1'];
  let best: { list: KitchenModule[]; cost: number } | null = null;
  for (const pattern of patterns) {
    const list = [...pattern].flatMap((c): KitchenModule[] => (c === 'F' ? [{ kind: 'fridge', w: base }] : c === 'S' ? [{ kind: 'sink', w: cm(base + spare) }] : c === 'H' ? [{ kind: 'hob', w: base }] : flex.filter((_, i) => i % (pattern.includes('2') ? 3 : 2) === Number(c))));
    let at = along, cost = 0;
    list.forEach((m, i) => {
      const lit = windows.some(([a, b]) => a < at - EPS && b > at - m.w + EPS);
      if (lit) cost += m.kind === 'fridge' ? 10 : m.kind === 'hob' ? 6 : m.kind === 'sink' ? -1 : 0;
      if (m.kind === 'hob' && (i === 0 || i === list.length - 1 || list[i - 1]?.kind === 'fridge' || list[i + 1]?.kind === 'fridge')) cost += 2;
      if (m.kind === 'fridge' && ((corner === 'left' && i === 0) || (corner === 'right' && i === list.length - 1))) cost += 4;
      at -= m.w;
    });
    if (!best || cost < best.cost - EPS) best = { list, cost };
  }
  return best?.list ?? null;
}

// Sig'masa avval egiluvchan bloklar (shkafcha, tortma) torayadi; keep = hozir o'zgartirilgan blok, u oxirida torayadi
export function squeeze(list: KitchenModule[], room: number, keep = -1): KitchenModule[] | null {
  const out = list.map((m) => ({ ...m, w: cm(clamp(m.w, RANGE)) }));
  for (const pass of [(i: number) => isFlex(out[i]) && i !== keep, (i: number) => i !== keep && !isFlex(out[i]) && out[i].w > cfg.blockM, (i: number) => i === keep]) {
    const over = sum(out) - room;
    if (over <= EPS) break;
    const ids = out.map((_, i) => i).filter(pass), floor = (i: number) => Math.min(out[i].w, isFlex(out[i]) ? RANGE[0] : cfg.fixedMinM), slack = ids.reduce((s, i) => s + out[i].w - floor(i), 0);
    if (slack > 0) ids.forEach((i) => { out[i].w = Math.max(floor(i), Math.floor((out[i].w - ((out[i].w - floor(i)) * Math.min(over, slack)) / slack) * 100 + EPS) / 100); });
  }
  return sum(out) <= room + EPS ? out : null;
}

const single = (list: KitchenModule[], used = new Set<string>()): KitchenModule[] => list.filter((m) => isFlex(m) || (!used.has(m.kind) && used.add(m.kind) !== undefined));

export function fitKitchen(project: Project, o: Kitchen, keep: { run: 'modules' | 'turn'; index: number } | null = null): Kitchen | null {
  const walls = wallsOf(shapeToPoints(project.room.shape)), spec = o.kitchen, wall = walls[spec.wall], deep = cfg.depthM;
  if (!wall || (Math.abs(wall.t[0]) > 1e-4 && Math.abs(wall.t[1]) > 1e-4)) return null;
  const left = o.corner === 'left', next = o.corner ? walls[(wall.index + (left ? 1 : walls.length - 1)) % walls.length] : null;
  if (next && (left ? wall.t[0] * next.n[0] + wall.t[1] * next.n[1] : next.t[0] * wall.n[0] + next.t[1] * wall.n[1]) > -0.99) return null;
  const spans = freeSpans(project, wall, o.id), center = alongWall(wall, o.pos[0], o.pos[2]);
  const held = o.corner ? spans.find(([a, b]) => (left ? b > wall.length - 0.005 : a < 0.005)) : (spans.find(([a, b]) => a <= center && b >= center) ?? [...spans].sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0]);
  if (!held) return null;
  const room = held[1] - held[0] - (o.corner ? deep : 0), windows = project.openings.filter((w) => w.wall === wall.index).map((w): Vec2 => [w.offset, w.offset + w.width]);
  const own = single(spec.modules), modules = own.length ? squeeze(own, room, keep?.run === 'modules' ? keep.index : -1) : autoModules(room, held[1] - (left ? deep : 0), windows, o.corner);
  if (!modules) return null;
  const w = exact(sum(modules) + (o.corner ? deep : 0));
  let turn: KitchenModule[] = spec.turn;
  if (next) {
    const span = freeSpans(project, next, o.id).find(([a, b]) => (left ? a < 0.005 : b > next.length - 0.005)), leg = span ? span[1] - span[0] - deep : 0;
    const given = single(spec.turn, new Set(modules.filter((m) => !isFlex(m)).map((m) => m.kind))), start = given.length ? given : leg >= RANGE[0] ? flexBlocks(Math.min(leg, cfg.turnM)) : null, fitted = start && squeeze(start, leg, keep?.run === 'turn' ? keep.index : -1);
    if (!fitted) return null;
    turn = fitted;
  }
  const d = exact(deep + (next ? sum(turn) : 0)), along = o.corner ? (left ? wall.length - w / 2 : w / 2) : clamp(center, [held[0] + w / 2, held[1] - w / 2]), [x, z] = wallPoint(wall, along, d / 2);
  return { ...o, rotY: facing(wall), pos: [exact(x), 0, exact(z)], size: [w, exact(topOf(project.room.height)), d], seatM: o.corner ? deep : undefined, kitchen: { ...spec, modules, turn } };
}

// Burchak qo'shilganda uning yonidagi muzlatgich qatorning narigi chetiga o'tadi
export function clearCorner(modules: KitchenModule[], corner: CornerSide): KitchenModule[] {
  const at = corner === 'left' ? 0 : modules.length - 1, f = modules[at];
  if (f?.kind !== 'fridge' || modules.length < 2) return modules;
  const rest = modules.filter((_, i) => i !== at);
  return corner === 'left' ? [...rest, f] : [f, ...rest];
}

export function moveKitchen(project: Project, o: Kitchen): Kitchen {
  const wall = nearestWall(wallsOf(shapeToPoints(project.room.shape)), o.pos[0], o.pos[2]);
  return wall ? { ...o, kitchen: { ...o.kitchen, wall: wall.index } } : o;
}
export const atWall = (project: Project, o: Kitchen, index: number, along?: number): Kitchen => {
  const wall = wallsOf(shapeToPoints(project.room.shape))[index], [x, z] = wall ? wallPoint(wall, along ?? wall.length / 2, cfg.depthM / 2) : [o.pos[0], o.pos[2]];
  return { ...o, pos: [x, 0, z], kitchen: { ...o.kitchen, wall: index } };
};
export const withoutTurn = (o: SceneObject): SceneObject => { const rest = { ...o }; if (!rest.corner) { delete rest.corner; delete rest.seatM; } return rest; };
