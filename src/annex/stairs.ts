import editor from '../../config/editor.json';
import type { NoticeCode, Project, SceneObject, StairKind, Vec2, Vec3 } from '../contracts';
import { ceilingOf, roundM, type Wall } from '../geometry/shape';
import { boxOf, cornerBoxes, partBox, type Box, type Part } from '../placement/parts';
import { cornersOf, inCorner, nearestWall, onWall } from '../placement/snap';
import { canAttach, floorOf, isAbove, sideOf, storeyM } from './plan';

const cfg = editor.annex.stair;
export const STAIRS: StairKind[] = ['straight', 'turn', 'spiral'];
export interface Step { size: Vec3; at: Vec3; yaw: number } // inside the stairs: at = center (x, z) and bottom y, m; yaw = rotation about Y, rad
const kindOf = (o: SceneObject): StairKind => o.stair ?? 'straight', stepCount = (rise: number): number => Math.round(rise / cfg.riserM);

// Size follows from the kind and the storey height (number of steps x going); stairs going up are as tall as the room, those going down as tall as the railing
export function fitStair(o: SceneObject, project: Project): SceneObject {
  const kind = kindOf(o), n = stepCount(storeyM(project)), even = (v: number) => roundM(Math.round(v / 0.02) * 0.02), { corner, seatM, ...rest } = o;
  void corner; void seatM;
  const h = floorOf(project)?.place === 'below' ? cfg.railM : project.room.height, w = even(kind === 'straight' ? n * cfg.goM : kind === 'turn' ? (n * cfg.turnGoM + cfg.legM) / 2 : cfg.spiralM);
  return { ...rest, stair: kind, size: [w, h, kind === 'straight' ? cfg.widthM : w], pos: [o.pos[0], 0, o.pos[2]], ...(kind === 'turn' ? { corner: o.flip ? 'right' as const : 'left' as const, seatM: cfg.legM } : {}) };
}

export function snapStair(o: SceneObject, walls: Wall[]): SceneObject {
  const [x, , z] = o.pos;
  if (o.stair === 'spiral') return o;
  if (o.stair === 'turn') {
    const list = cornersOf(walls);
    return list.length ? inCorner(o, list.reduce((a, b) => (Math.hypot(b.p[0] - x, b.p[1] - z) < Math.hypot(a.p[0] - x, a.p[1] - z) ? b : a))) : o;
  }
  const wall = nearestWall(walls, x, z);
  return wall ? onWall(o, wall) : o;
}

// Steps: from left to right in straight stairs, from the side part through the corner in turned ones, around the post in spiral ones (flip: mirrored)
export function stepsOf(o: SceneObject, rise: number): Step[] {
  const [w, , d] = o.size, kind = kindOf(o), m = o.flip ? -1 : 1, n = stepCount(rise), th = cfg.treadM, s = cfg.legM, over = cfg.noseM;
  return Array.from({ length: n }, (_, i): Step => {
    const y = ((i + 1) * rise) / n - th, f = (i + 0.5) / n;
    if (kind === 'straight') return { size: [w / n + over, th, d], at: [m * (f - 0.5) * w, y, 0], yaw: 0 };
    if (kind === 'spiral') {
      const r = (w - cfg.poleM) / 2, mid = cfg.poleM / 2 + r / 2, a = m * f * 2 * Math.PI;
      return { size: [r, th, (2 * Math.PI * mid) / n + over], at: [mid * Math.cos(a), y, mid * Math.sin(a)], yaw: -a };
    }
    const length = w + d - s, p = f * length, run = length / n + over;
    if (p < d - s) return { size: [s, th, run], at: [m * (s - w) / 2, y, d / 2 - p], yaw: 0 };
    if (p >= d) return { size: [run, th, s], at: [m * (p - d + s - w / 2), y, (s - d) / 2], yaw: 0 };
    const a = ((p - d + s) / s) * (Math.PI / 2), out: [number, number] = [-Math.cos(a), -Math.sin(a)]; // turn around the inner corner
    return { size: [s, th, run], at: [m * (s - w / 2 + (out[0] * s) / 2), y, s - d / 2 + (out[1] * s) / 2], yaw: Math.atan2(-out[1], m * out[0]) };
  });
}

export const poleOf = (o: SceneObject, height: number): Part | null => (kindOf(o) === 'spiral' ? { size: [cfg.poleM, height, cfg.poleM], at: [0, 0, 0] } : null);

// Hole in the ceiling / floor: open wherever a step is closer than headM to the ceiling, so that nobody hits their head
export function holeParts(o: SceneObject, project: Project): Part[] {
  const [w, , d] = o.size, kind = kindOf(o), s = cfg.legM, m = o.flip ? -1 : 1, from = Math.max(0, (ceilingOf(project.room).peak - cfg.headM) / storeyM(project));
  const rect = (x0: number, x1: number, z0: number, z1: number): Part => ({ size: [x1 - x0, 0, z1 - z0], at: [(m * (x0 + x1)) / 2, 0, (z0 + z1) / 2] });
  if (kind === 'straight') return [rect(-w / 2 + from * w, w / 2, -d / 2, d / 2)];
  if (kind === 'spiral') { const half = (w * Math.sqrt(Math.PI)) / 4; return [rect(-half, half, -half, half)]; } // square with the same area as the circle
  const p = from * (w + d - s), leg = d - s;
  return p < leg ? [rect(-w / 2, w / 2, -d / 2, s - d / 2), rect(-w / 2, s - w / 2, s - d / 2, d / 2 - p)] : [rect(Math.max(0, p - d) + (p > d ? s : 0) - w / 2, w / 2, -d / 2, s - d / 2)];
}
export const holesOf = (project: Project): Box[] => project.objects.filter((o) => o.kind === 'stair').flatMap((o) => holeParts(o, project).map((part) => partBox(o, part)));

// Common outline of one or two (L) rectangles; shrunk inwards by gap m (so that it does not touch the wall line)
export interface Rect { x0: number; x1: number; z0: number; z1: number }
export function unionOutline(list: Rect[], gap = 0): Vec2[] {
  const X0 = Math.min(...list.map((r) => r.x0)), X1 = Math.max(...list.map((r) => r.x1)), Z0 = Math.min(...list.map((r) => r.z0)), Z1 = Math.max(...list.map((r) => r.z1)), e = 1e-6;
  const nx = list.flatMap((r) => [r.x0, r.x1]).find((x) => x > X0 + e && x < X1 - e), nz = list.flatMap((r) => [r.z0, r.z1]).find((z) => z > Z0 + e && z < Z1 - e);
  return ([[X0, Z0, 1, 1], [X1, Z0, -1, 1], [X1, Z1, -1, -1], [X0, Z1, 1, -1]] as const).flatMap(([x, z, sx, sz], i): Vec2[] => {
    const [cx, cz] = [x + sx * gap, z + sz * gap], px = x + sx * 1e-4, pz = z + sz * 1e-4;
    if (nx === undefined || nz === undefined || list.some((r) => px > r.x0 && px < r.x1 && pz > r.z0 && pz < r.z1)) return [[cx, cz]];
    const [ix, iz] = [nx + sx * gap, nz + sz * gap], notch: Vec2[] = [[ix, cz], [ix, iz], [cx, iz]];
    return i % 2 ? notch : notch.reverse();
  });
}
export const holeOutline = (project: Project): Vec2[] | null => { const list = holesOf(project).map(({ min, max }): Rect => ({ x0: min[0], x1: max[0], z0: min[2], z1: max[2] })); return list.length ? unionOutline(list, 0.002) : null; };

// For the grid: a rotated step is replaced by the straight box around it; stairs going down take no space in our room
export function stairSolids(o: SceneObject, project: Project): Box[] {
  if (!isAbove(project)) return [];
  const height = ceilingOf(project.room).peak, pole = poleOf(o, height);
  const steps = stepsOf(o, storeyM(project)).filter((q) => q.at[1] < height).map(({ size: [a, h, b], at, yaw }): Part => { const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)); return { size: [a * c + b * s, h, a * s + b * c], at }; });
  return [...steps, ...(pole ? [pole] : [])].map((part) => partBox(o, part));
}

const hits = (a: Box, b: Box) => a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[2] < b.max[2] && b.min[2] < a.max[2];
// Penalty for blocking a door or window: a door weighs more
function blocked(o: SceneObject, project: Project, walls: Wall[]): number {
  const own = cornerBoxes(o);
  return project.openings.reduce((sum, q) => {
    const { a, t, n } = walls[q.wall], pts = [q.offset, q.offset + q.width].flatMap((s) => [0, cfg.clearM].map((k) => [a[0] + t[0] * s + n[0] * k, a[1] + t[1] * s + n[1] * k])), xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const front: Box = { min: [Math.min(...xs), 0, Math.min(...zs)], max: [Math.max(...xs), 0, Math.max(...zs)] };
    return sum + (own.some((box) => hits(box, front)) ? (q.kind === 'door' ? 100 : 1) : 0);
  }, 0);
}

// Free place: the requested kinds in turn, the place that does not block a door and hides the room least
export function placeStair(project: Project, draft: SceneObject, kinds: StairKind[], walls: Wall[], ok: (o: SceneObject) => boolean): SceneObject | null {
  for (const stair of kinds) {
    const list: SceneObject[] = [];
    for (const flip of [draft.flip ?? false, !(draft.flip ?? false)]) {
      const o = fitStair({ ...draft, stair, flip }, project), [w, , d] = o.size;
      if (stair === 'turn') list.push(...cornersOf(walls).map((c) => inCorner(o, c)));
      else if (stair === 'spiral') list.push(...cornersOf(walls).map((c) => ({ ...o, pos: [roundM(c.p[0] + (c.x * w) / 2), 0, roundM(c.p[1] + (c.z * d) / 2)] as Vec3 })));
      else for (const wall of walls) {
        if (Math.abs(wall.t[0]) > 1e-4 && Math.abs(wall.t[1]) > 1e-4) continue;
        for (let s = wall.from + w / 2; s <= wall.to - w / 2 + 1e-6; s += editor.searchStep) list.push(onWall(o, wall, s));
      }
    }
    const free = list.filter(ok).map((o) => ({ o, cost: blocked(o, project, walls) })).filter((q) => q.cost < 100);
    if (free.length) return free.reduce((a, b) => (b.cost < a.cost ? b : a)).o;
  }
  return null;
}

// Project check: the neighboring room's wall is valid, stairs and storey come in pairs, the ceiling vent is not in the stair hole
export function annexError(project: Project, walls: Wall[]): NoticeCode | null {
  const side = sideOf(project), floor = floorOf(project), stairs = project.objects.filter((o) => o.kind === 'stair');
  if ((project.annexes?.length ?? 0) > (side ? 1 : 0) + (floor ? 1 : 0) || (side && !canAttach(walls, side.wall ?? -1))) return 'annexNoRoom';
  if (stairs.length !== (floor ? 1 : 0) || stairs.some((o) => o.attachTo !== floor?.id)) return 'stairNoRoom';
  return floor?.place === 'above' && stairs.some((o) => ventInHole(o, project)) ? 'collision' : null;
}
export const ventInHole = (o: SceneObject, project: Project): boolean => {
  const holes = holeParts(o, project).map((part) => partBox(o, part));
  return project.objects.some((v) => v.kind === 'vent' && v.mount !== 'wall' && holes.some((h) => hits(h, boxOf(v))));
};
