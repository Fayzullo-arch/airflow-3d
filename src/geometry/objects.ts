import editor from '../../config/editor.json';
import { annexError } from '../annex/stairs';
import { boxOf, cornerBoxes, footprint, objectParts, partBox, type Box, type Placed } from '../placement/parts';
import { recessError } from '../placement/snap';
import { LIMITS, type Heater, type Notice, type Opening, type Project, type Room, type Rot, type SceneObject, type Vec2, type Vec3 } from '../contracts';
import { alongWall, openingsError, wallPoint } from './openings';
import { boundsOf, ceilingOf, clamp, outlineOf, pointInPolygon, roomError, roomWalls, roundM, shapeToPoints, snapM, type Wall } from './shape';

export { boxOf, footprint, isShelf, objectParts, partBox, shelfParts, type Box, type Part } from '../placement/parts';
const EPS = 1e-4, FACING: Heater['kind'][] = ['ac', 'tv', 'sconce'];
export const isWallHeater = (kind: Heater['kind']): boolean => kind === 'radiator' || FACING.includes(kind);

export const isSolidHeater = (h: Heater): boolean => h.kind !== 'floor';
export const isBaseboard = (h: { kind: string; catalogId?: string }): boolean => h.kind === 'radiator' && h.catalogId === editor.baseboard.catalogId;
const blocks = (h: Heater): boolean => isSolidHeater(h) && !isBaseboard(h);
export const isSolidObject = (o: SceneObject): boolean => o.kind !== 'carpet' && o.kind !== 'curtain' && o.kind !== 'vent' && o.kind !== 'tree' && !o.recessed && !(o.kind === 'person' && o.attachTo);

export function boxesOverlap(a: Box, b: Box): boolean {
  return [0, 1, 2].every((i) => a.min[i] < b.max[i] - EPS && b.min[i] < a.max[i] - EPS);
}

function segmentHitsRect(a: Vec2, b: Vec2, x0: number, z0: number, x1: number, z1: number): boolean {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dz, a[1] - z0], [dz, z1 - a[1]]]) {
    if (p === 0) { if (q <= 0) return false; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
  }
  return t0 < t1;
}

export function boxInsideRoom(box: Box, points: Vec2[], height: number): boolean {
  const x0 = box.min[0] + EPS, x1 = box.max[0] - EPS, z0 = box.min[2] + EPS, z1 = box.max[2] - EPS;
  if (box.min[1] < -EPS || box.max[1] > height + EPS) return false;
  const corners: Vec2[] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  if (!corners.every(([x, z]) => pointInPolygon(x, z, points))) return false;
  return !points.some((a, i) => segmentHitsRect(a, points[(i + 1) % points.length], x0, z0, x1, z1));
}

type Item = Placed & { id: string; kind?: string; catalogId?: string; corner?: 'left' | 'right'; seatM?: number };
const solidItems = (project: Project, skip?: string): Item[] => [...project.heaters.filter(blocks), ...project.objects.filter(isSolidObject)].filter((it) => it.id !== skip);
const solidBoxes = (project: Project, skip?: string): Box[][] => solidItems(project, skip).map(cornerBoxes);
// A chair may slide under a table: this pair is compared by parts, not by outer boxes
const tucks = (a: Item, b: Item): boolean => (a.kind === 'chair' && b.kind === 'table') || (a.kind === 'table' && b.kind === 'chair');
function clash(a: Item, b: Item): boolean {
  const boxes = (it: Item) => (tucks(a, b) && it.kind ? objectParts({ ...it, kind: it.kind })?.map((part) => partBox(it, part)) : null) ?? cornerBoxes(it), others = boxes(b);
  return boxes(a).some((p) => others.some((q) => boxesOverlap(p, q)));
}

export function fits(project: Project, points: Vec2[], item: Item): boolean {
  return cornerBoxes(item).every((box) => boxInsideRoom(box, points, project.room.height)) && !solidItems(project, item.id).some((other) => clash(item, other));
}

export function hasCollision(project: Project, points: Vec2[]): boolean {
  const height = project.room.height;
  const all = [...project.heaters, ...project.objects.filter((o) => o.kind !== 'curtain' && o.kind !== 'tree' && !o.recessed && !(o.kind === 'person' && o.attachTo))];
  const under = shapeToPoints(project.room.shape); // floor heating may reach under a rounded corner: only the open floor is heated
  if (!all.every((it) => cornerBoxes(it).every((box) => boxInsideRoom(box, it.kind === 'floor' ? under : points, it.kind === 'vent' || it.kind === 'lamp' ? LIMITS.heightM[1] : height)))) return true;
  if (project.objects.some((o) => o.recessed && recessError(o, project, points))) return true;
  const solid = solidItems(project);
  return solid.some((a, i) => solid.slice(i + 1).some((b) => clash(a, b)));
}

export function snapRadiator(h: Heater, walls: Wall[]): Heater {
  let best: { wall: Wall; dist: number } | null = null;
  for (const wall of walls) {
    if (Math.abs(wall.t[0]) > EPS && Math.abs(wall.t[1]) > EPS) continue;
    const s = clamp(alongWall(wall, h.pos[0], h.pos[2]), [wall.from, wall.to]);
    const [x, z] = wallPoint(wall, s);
    const dist = Math.hypot(h.pos[0] - x, h.pos[2] - z);
    if (!best || dist < best.dist) best = { wall, dist };
  }
  if (!best) return h;
  const { wall } = best;
  const half = h.size[0] / 2, [nx, nz] = wall.n;
  const rotY: Rot = !FACING.includes(h.kind) ? (Math.abs(wall.t[0]) > EPS ? 0 : 90) : Math.abs(nz) > Math.abs(nx) ? (nz > 0 ? 0 : 180) : nx > 0 ? 90 : 270;
  const s = wall.to - wall.from >= h.size[0] ? clamp(alongWall(wall, h.pos[0], h.pos[2]), [wall.from + half, wall.to - half]) : (wall.from + wall.to) / 2;
  const [x, z] = wallPoint(wall, s, h.size[2] / 2);
  return { ...h, rotY, pos: [roundM(x), h.pos[1], roundM(z)] };
}

export function baseboardRuns(walls: Wall[], openings: Opening[]): Placed[] {
  const { heightM, depthM, minM } = editor.baseboard, maxM = LIMITS.objectSizeM[1];
  return walls.flatMap((wall) => {
    if (Math.abs(wall.t[0]) > EPS && Math.abs(wall.t[1]) > EPS) return [];
    const cuts = openings.filter((o) => o.wall === wall.index && o.sill < heightM).map((o): Vec2 => [o.offset, o.offset + o.width]).sort((p, q) => p[0] - q[0]);
    const spans: Vec2[] = [];
    let from = Math.max(depthM, wall.from);
    for (const [a, b] of [...cuts, [Math.min(wall.length - depthM, wall.to), wall.length]]) {
      if (a - from >= minM) spans.push([from, a]);
      from = Math.max(from, b);
    }
    return spans.flatMap(([a, b]) => {
      const n = Math.ceil((b - a) / maxM - EPS), len = (b - a) / n;
      return Array.from({ length: n }, (_, k): Placed => {
        const [x, z] = wallPoint(wall, a + (k + 0.5) * len, depthM / 2);
        return { pos: [roundM(x), 0, roundM(z)], size: [Math.floor(len * 100 + EPS) / 100, heightM, depthM], rotY: Math.abs(wall.t[0]) > EPS ? 0 : 90 };
      });
    });
  });
}

export function ventPlacement(o: SceneObject, walls: Wall[], room: Room): SceneObject {
  const d = roundM(clamp(o.size[0], editor.vent.diameterM as [number, number])), t = editor.vent.thickM, mount = o.mount ?? 'ceiling';
  if (mount === 'ceiling') return { ...o, mount, rotY: 0, size: [d, t, d], pos: [roundM(o.pos[0]), roundM(ceilingOf(room).heightAt(o.pos[0], o.pos[2]) - t), roundM(o.pos[2])] };
  let best: { wall: Wall; dist: number } | null = null;
  for (const wall of walls) {
    if (Math.abs(wall.t[0]) > EPS && Math.abs(wall.t[1]) > EPS) continue;
    const [px, pz] = wallPoint(wall, clamp(alongWall(wall, o.pos[0], o.pos[2]), [wall.from, wall.to])), dist = Math.hypot(o.pos[0] - px, o.pos[2] - pz);
    if (!best || dist < best.dist) best = { wall, dist };
  }
  if (!best) return { ...o, mount };
  const { wall } = best, s = wall.to - wall.from >= d ? clamp(alongWall(wall, o.pos[0], o.pos[2]), [wall.from + d / 2, wall.to - d / 2]) : (wall.from + wall.to) / 2, [x, z] = wallPoint(wall, s, t / 2);
  return { ...o, mount, rotY: Math.abs(wall.t[0]) > EPS ? 0 : 90, size: [d, d, t], pos: [roundM(x), roundM(clamp(o.pos[1], [0, room.height - d])), roundM(z)] };
}

export function curtainPlacement(window: Opening, wall: Wall, roomHeight: number): Placed {
  const width = roundM(window.width + 2 * editor.curtainOverlap);
  const [x, z] = wallPoint(wall, window.offset + window.width / 2, editor.curtainGap);
  const rotY: Rot = Math.abs(wall.t[0]) >= Math.abs(wall.t[1]) ? 0 : 90;
  return { pos: [roundM(x), 0, roundM(z)], size: [width, roundM(roomHeight), editor.objects.curtain[2]], rotY };
}

export function curtainCovers(o: Placed, x: number, y: number, z: number, pad: number): boolean {
  const [ex, ez] = footprint(o.size, o.rotY), thinX = ex < ez;
  return y >= o.pos[1] && y <= o.pos[1] + o.size[1] && Math.abs(x - o.pos[0]) <= ex / 2 + (thinX ? pad : 0) && Math.abs(z - o.pos[2]) <= ez / 2 + (thinX ? 0 : pad);
}

export function findFreeSpot(project: Project, points: Vec2[], item: Placed, solid: boolean): Vec3 | null {
  const b = boundsOf(points);
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const others = solidBoxes(project).flat();
  let best: { pos: Vec3; dist: number } | null = null;
  for (let x = snapM(b.minX); x <= b.maxX; x += editor.searchStep) {
    for (let z = snapM(b.minZ); z <= b.maxZ; z += editor.searchStep) {
      const pos: Vec3 = [snapM(x), item.pos[1], snapM(z)];
      const dist = Math.hypot(pos[0] - cx, pos[2] - cz);
      if (best && dist >= best.dist) continue;
      const boxes = cornerBoxes({ ...item, pos });
      if (!boxes.every((box) => boxInsideRoom(box, points, project.room.height))) continue;
      if (solid && boxes.some((box) => others.some((o) => boxesOverlap(box, o)))) continue;
      best = { pos, dist };
    }
  }
  return best ? best.pos : null;
}

export function findWallSpot(project: Project, walls: Wall[], points: Vec2[], heater: Heater): Heater | null {
  const others = solidBoxes(project).flat();
  for (const wall of walls) {
    if (Math.abs(wall.t[0]) > EPS && Math.abs(wall.t[1]) > EPS) continue;
    const half = heater.size[0] / 2, spots: number[] = [];
    for (let s = wall.from + half; s <= wall.to - half + EPS; s += editor.searchStep) spots.push(s);
    if (heater.kind === 'tv' || heater.kind === 'sconce') spots.sort((p, q) => Math.abs(p - wall.length / 2) - Math.abs(q - wall.length / 2));
    for (const s of spots) {
      const [x, z] = wallPoint(wall, s, heater.size[2] / 2);
      const candidate = snapRadiator({ ...heater, pos: [x, heater.pos[1], z] }, walls);
      const box = boxOf(candidate);
      if (boxInsideRoom(box, points, project.room.height) && !others.some((o) => boxesOverlap(box, o))) return candidate;
    }
  }
  return null;
}

export function sanitizePlaced<T extends Placed>(item: T): T {
  const size = item.size.map((v) => roundM(clamp(v, LIMITS.objectSizeM))) as Vec3;
  const pos = item.pos.map((v) => roundM(v)) as Vec3;
  return { ...item, size, pos: [pos[0], Math.max(0, pos[1]), pos[2]] };
}

export function validateProject(project: Project): Notice | null {
  const room = roomError(project.room);
  if (room) return room;
  const points = outlineOf(project.room), walls = roomWalls(project.room);
  const opening = openingsError(project, walls);
  if (opening) return { code: opening, level: 'warn' };
  const annex = annexError(project, walls);
  if (annex) return { code: annex, level: 'warn' };
  const windows = new Set(project.openings.filter((o) => o.kind === 'window').map((o) => o.id));
  if (project.objects.some((o) => o.kind === 'curtain' && !(o.attachTo && windows.has(o.attachTo)))) {
    return { code: 'curtainNeedsWindow', level: 'warn' };
  }
  return hasCollision(project, points) ? { code: 'collision', level: 'warn' } : null;
}

export interface Sweep { z0: number; pitch: number; rows: Vec2[] } // robot path: rows along z, [x0, x1] in each row

export function sweepPlan(xs: ArrayLike<number>, zs: ArrayLike<number>, use: (q: number) => boolean, pitch: number): { sweep: Sweep; u: Float32Array } | null {
  let z0 = Infinity, z1 = -Infinity;
  for (let q = 0; q < xs.length; q++) if (use(q)) { z0 = Math.min(z0, zs[q]); z1 = Math.max(z1, zs[q]); }
  if (z0 > z1) return null;
  const n = Math.max(1, Math.ceil((z1 - z0 + EPS) / pitch)), rows: Vec2[] = Array.from({ length: n }, () => [Infinity, -Infinity]);
  const rowOf = (z: number) => Math.min(n - 1, Math.floor((z - z0) / pitch));
  for (let q = 0; q < xs.length; q++) if (use(q)) { const row = rows[rowOf(zs[q])]; row[0] = Math.min(row[0], xs[q]); row[1] = Math.max(row[1], xs[q]); }
  rows.forEach((row, r) => { if (row[0] > row[1]) rows[r] = [...(rows[r - 1] ?? rows.find((other) => other[0] <= other[1]) ?? [0, 0])]; });
  const u = new Float32Array(xs.length).fill(-1);
  for (let q = 0; q < xs.length; q++) {
    if (!use(q)) continue;
    const r = rowOf(zs[q]), [a, b] = rows[r], f = b > a ? (xs[q] - a) / (b - a) : 0;
    u[q] = (r + (r % 2 ? 1 - f : f)) / n;
  }
  return { sweep: { z0, pitch, rows }, u };
}

export function sweepAt(s: Sweep, p: number): { x: number; z: number; dir: 1 | -1 } {
  const n = s.rows.length, v = Math.min(1, Math.max(0, p)) * n, r = Math.min(n - 1, Math.floor(v)), f = Math.min(1, v - r), [a, b] = s.rows[r];
  return { x: r % 2 ? b - (b - a) * f : a + (b - a) * f, z: s.z0 + (r + 0.5) * s.pitch, dir: r % 2 ? -1 : 1 };
}
