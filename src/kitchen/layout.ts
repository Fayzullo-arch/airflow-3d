import editor from '../../config/editor.json';
import type { Heater, KitchenModule, KitchenSpec, Project, Rot, SceneObject, Vec3 } from '../contracts';
import { alongWall } from '../geometry/openings';
import { shapeToPoints, wallsOf } from '../geometry/shape';
import { bodyHeat, isPerson } from '../people/body';
import { partBox, type Box, type Part } from '../placement/parts';

const cfg = editor.kitchen, EPS = 1e-6;
export type Kitchen = SceneObject & { kitchen: KitchenSpec };
export const isKitchen = (o: SceneObject): o is Kitchen => o.kind === 'kitchen' && o.kitchen !== undefined;

// In the unit's own frame: x along its width, front at +z; at = its center (x, z) in the kitchen frame; yaw: 90 or 270 in the turned row
export interface Block { kind: KitchenModule['kind'] | 'corner'; w: number; at: [number, number]; yaw: Rot; run: 'modules' | 'turn'; index: number; upper: boolean }

export const sum = (list: KitchenModule[]): number => list.reduce((s, m) => s + m.w, 0);
export const topOf = (height: number): number => Math.min(cfg.upperY + cfg.upperH, height - cfg.ceilGapM);

export function blockPart(b: Pick<Block, 'at' | 'yaw'>, { size: [w, h, d], at: [x, y, z] }: Part): Part {
  if (b.yaw === 0) return { size: [w, h, d], at: [b.at[0] + x, y, b.at[1] + z] };
  const s = b.yaw === 90 ? 1 : -1;
  return { size: [d, h, w], at: [b.at[0] + s * z, y, b.at[1] - s * x] };
}

export function kitchenBlocks(o: Kitchen, project: Project): Block[] {
  const [w, , d] = o.size, { modules, turn } = o.kitchen, deep = cfg.depthM, m = o.corner === 'right' ? -1 : 1, walls = wallsOf(shapeToPoints(project.room.shape)), list: Block[] = [];
  let x = -w / 2;
  const main = (kind: Block['kind'], width: number, index: number) => { list.push({ kind, w: width, at: [x + width / 2, -d / 2 + deep / 2], yaw: 0, run: 'modules', index, upper: false }); x += width; };
  if (o.corner === 'left') main('corner', deep, -1);
  modules.forEach((b, i) => main(b.kind, b.w, i));
  if (o.corner === 'right') main('corner', deep, -1);
  let z = -d / 2 + deep;
  if (o.corner) turn.forEach((b, i) => { list.push({ kind: b.kind, w: b.w, at: [m * (-w / 2 + deep / 2), z + b.w / 2], yaw: m > 0 ? 90 : 270, run: 'turn', index: i, upper: false }); z += b.w; });
  const top = topOf(project.room.height), n = walls.length;
  for (const b of list) {
    const wall = walls[b.run === 'modules' ? o.kitchen.wall : (o.kitchen.wall + (o.corner === 'left' ? 1 : n - 1)) % n];
    if (!wall || b.kind === 'fridge' || b.kind === 'hob' || top - cfg.upperY < cfg.upperMinM) continue;
    const box = partBox(o, blockPart(b, { size: [b.w, 1, deep], at: [0, 0, 0] })), s = alongWall(wall, (box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2);
    b.upper = !project.openings.some((q) => q.wall === wall.index && q.offset < s + b.w / 2 - EPS && q.offset + q.width > s - b.w / 2 + EPS && q.sill + q.height > cfg.upperY && q.sill < top);
  }
  return list;
}

export interface Solids { body: Box[]; hood: Box[]; hob: Box | null; fridge: Box | null }
export function kitchenSolids(o: Kitchen, project: Project): Solids {
  const out: Solids = { body: [], hood: [], hob: null, fridge: null }, deep = cfg.depthM, top = topOf(project.room.height), counter = cfg.counterM;
  for (const b of kitchenBlocks(o, project)) {
    const box = (size: Vec3, at: Vec3) => partBox(o, blockPart(b, { size, at }));
    if (b.kind === 'fridge') { out.fridge = box([b.w, Math.min(cfg.fridgeH, project.room.height), deep], [0, 0, 0]); continue; }
    out.body.push(box([b.w, counter, deep], [0, 0, 0]));
    if (b.upper) out.body.push(box([b.w, top - cfg.upperY, cfg.upperD], [0, cfg.upperY, -deep / 2 + cfg.upperD / 2]));
    if (b.kind !== 'hob') continue;
    const { y, h, d, coneM, flueM } = cfg.hood, coneTop = Math.min(y + h + coneM, project.room.height);
    out.hob = box([b.w, cfg.hobH, deep - 0.1], [0, counter, -0.05]);
    out.hood.push(box([b.w, h, d], [0, y, -deep / 2 + d / 2]));
    if (coneTop - y - h > EPS) out.body.push(box([b.w, coneTop - y - h, d], [0, y + h, -deep / 2 + d / 2])); // keeps the exhaust layer closed from above
    if (project.room.height - coneTop > EPS) out.body.push(box([flueM, project.room.height - coneTop, flueM], [0, coneTop, -deep / 2 + flueM / 2]));
  }
  return out;
}

const heaterOf = (id: string, box: Box, powerW: number, on: boolean): Heater => ({
  id, kind: 'electric', powerW, on, rotY: 0,
  pos: [(box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2],
  size: [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]],
});

// For the calculation: the hob, fridge and human body are added to the end of the list as ordinary heaters (the indices of real heaters do not change)
const cache = new WeakMap<Project, Project>();
export function withKitchen(project: Project): Project {
  if (!project.objects.some((o) => isKitchen(o) || isPerson(o))) return project;
  const held = cache.get(project);
  if (held) return held;
  const extra = project.objects.filter(isKitchen).flatMap((o) => {
    const { hob, fridge } = kitchenSolids(o, project);
    return [...(hob ? [heaterOf(`${o.id}-hob`, hob, o.kitchen.hob.powerW, o.kitchen.hob.on)] : []), ...(fridge ? [heaterOf(`${o.id}-fridge`, fridge, cfg.fridgeW, true)] : [])];
  });
  const people = project.objects.filter(isPerson).map((o) => { const w = bodyHeat(o); return heaterOf(w.id, w.box, w.powerW, true); });
  const made = { ...project, heaters: [...project.heaters, ...extra, ...people] };
  cache.set(project, made);
  return made;
}

export const hasHood = (o: SceneObject): o is Kitchen => isKitchen(o) && [...o.kitchen.modules, ...(o.corner ? o.kitchen.turn : [])].some((m) => m.kind === 'hob');
export const hoodOf = (o: SceneObject): number => (hasHood(o) && o.kitchen.hood.on ? o.kitchen.hood.flowM3h : 0); // 0 = off: only natural draft
