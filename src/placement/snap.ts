import editor from '../../config/editor.json';
import type { Heater, Project, Rot, SceneObject, Vec2 } from '../contracts';
import { alongWall, wallPoint } from '../geometry/openings';
import { ceilingOf, clamp, pointInPolygon, roomWalls, roundM, type Wall } from '../geometry/shape';
import { boxOf, footprint } from './parts';

const EPS = 1e-4;
const straight = (w: Wall): boolean => Math.abs(w.t[0]) < EPS || Math.abs(w.t[1]) < EPS;
export const facing = ({ n: [nx, nz] }: Wall): Rot => (Math.abs(nz) > Math.abs(nx) ? (nz > 0 ? 0 : 180) : nx > 0 ? 90 : 270);

export function nearestWall(walls: Wall[], x: number, z: number): Wall | null {
  let best: Wall | null = null, dist = Infinity;
  for (const wall of walls) {
    if (!straight(wall)) continue;
    const [px, pz] = wallPoint(wall, clamp(alongWall(wall, x, z), [wall.from, wall.to])), d = Math.hypot(x - px, z - pz);
    if (d < dist - EPS) { best = wall; dist = d; }
  }
  return best;
}

// Back to the wall (depth < 0: inside the wall, front in the wall plane)
export function onWall<T extends SceneObject>(o: T, wall: Wall, at?: number): T {
  const half = o.size[0] / 2, along = at ?? alongWall(wall, o.pos[0], o.pos[2]), s = wall.to - wall.from >= o.size[0] ? clamp(along, [wall.from + half, wall.to - half]) : (wall.from + wall.to) / 2;
  const [x, z] = wallPoint(wall, s, o.recessed ? -o.size[2] / 2 : Math.ceil(o.size[2] * 50 - EPS) / 100); // stays inside the wall for odd centimeters too
  return { ...o, rotY: facing(wall), pos: [roundM(x), o.recessed ? 0 : o.pos[1], roundM(z)] };
}

// Room corners: end of walls[i] and start of walls[i + 1], inner angle 90 degrees; p = where the corner of a box fits: in a rounded corner it lies on the arc
export function cornersOf(walls: Wall[]): { p: Vec2; x: 1 | -1; z: 1 | -1 }[] {
  return walls.flatMap((a, i) => {
    const b = walls[(i + 1) % walls.length], nx = a.n[0] + b.n[0], nz = a.n[1] + b.n[1];
    const convex = a.t[0] * b.n[0] + a.t[1] * b.n[1] < -0.5;
    const r = b.from, x = nx > 0 ? 1 : -1, z = nz > 0 ? 1 : -1, d = r > 0 ? Math.ceil((r * (1 - Math.SQRT1_2) + editor.rounding.gapM) * 100) / 100 : 0, p: Vec2 = [a.b[0] + x * d, a.b[1] + z * d];
    return straight(a) && straight(b) && convex ? [{ p, x, z } as const] : [];
  });
}

export function inCorner(o: SceneObject, c: { p: Vec2; x: 1 | -1; z: 1 | -1 }): SceneObject {
  const turns: [number, number, Rot][] = o.corner === 'right' ? [[-1, 1, 0], [1, 1, 90], [1, -1, 180], [-1, -1, 270]] : [[1, 1, 0], [1, -1, 90], [-1, -1, 180], [-1, 1, 270]];
  const rotY = turns.find(([x, z]) => x === c.x && z === c.z)?.[2] ?? 0, [ex, ez] = footprint(o.size, rotY);
  return { ...o, rotY, pos: [roundM(c.p[0] + (c.x * ex) / 2), 0, roundM(c.p[1] + (c.z * ez) / 2)] };
}

// Objects whose back is always against a wall
export const isBacked = (o: SceneObject): boolean => o.kind === 'bench' || o.kind === 'dresser' || o.recessed === true;

export function snapObject(o: SceneObject, walls: Wall[]): SceneObject {
  if (o.kind === 'bench' && o.corner) {
    const list = cornersOf(walls);
    if (list.length) return inCorner(o, list.reduce((a, b) => (Math.hypot(b.p[0] - o.pos[0], b.p[1] - o.pos[2]) < Math.hypot(a.p[0] - o.pos[0], a.p[1] - o.pos[2]) ? b : a)));
  }
  const wall = isBacked(o) ? nearestWall(walls, o.pos[0], o.pos[2]) : null;
  return wall ? onWall(o, wall) : o;
}

export interface Niche { wall: number; from: number; to: number; height: number; depth: number }
export function nicheOf(o: SceneObject, walls: Wall[]): Niche | null {
  const wall = o.recessed ? walls.find((w) => straight(w) && facing(w) === o.rotY && Math.abs((o.pos[0] - w.a[0]) * w.n[0] + (o.pos[2] - w.a[1]) * w.n[1] + o.size[2] / 2) < 0.02 && alongWall(w, o.pos[0], o.pos[2]) > 0 && alongWall(w, o.pos[0], o.pos[2]) < w.length) : undefined;
  if (!wall) return null;
  const s = alongWall(wall, o.pos[0], o.pos[2]);
  return { wall: wall.index, from: s - o.size[0] / 2, to: s + o.size[0] / 2, height: o.size[1], depth: o.size[2] };
}

export function recessError(o: SceneObject, project: Project, points: Vec2[], walls = roomWalls(project.room)): boolean {
  const niche = nicheOf(o, walls);
  if (!niche || niche.from < walls[niche.wall].from - 0.006 || niche.to > walls[niche.wall].to + 0.006 || niche.height > project.room.height + EPS) return true;
  const cut = (from: number, to: number) => niche.from < to - EPS && from < niche.to - EPS;
  if (project.openings.some((w) => w.wall === niche.wall && w.sill < niche.height - EPS && cut(w.offset, w.offset + w.width))) return true;
  if (project.objects.some((other) => { const n = other.id !== o.id && other.recessed ? nicheOf(other, walls) : null; return n !== null && n.wall === niche.wall && cut(n.from, n.to); })) return true;
  const b = boxOf(o), f = [0.05, 0.5, 0.95];
  return f.some((u) => f.some((v) => pointInPolygon(b.min[0] + (b.max[0] - b.min[0]) * u, b.min[2] + (b.max[2] - b.min[2]) * v, points)));
}

export function hangLamp(h: Heater, room: Project['room']): Heater {
  return { ...h, rotY: 0, pos: [h.pos[0], roundM(Math.max(0, ceilingOf(room).heightAt(h.pos[0], h.pos[2]) - h.size[1])), h.pos[2]] };
}

// to the place (x, z) in the host's frame, rotated by yaw relative to the host
function put(o: SceneObject, host: SceneObject, x: number, z: number, yaw = 0): SceneObject {
  const [dx, dz] = host.rotY === 90 ? [z, -x] : host.rotY === 180 ? [-x, -z] : host.rotY === 270 ? [-z, x] : [x, z];
  return { ...o, rotY: ((host.rotY + yaw) % 360) as Rot, pos: [roundM(host.pos[0] + dx), 0, roundM(host.pos[2] + dz)] };
}

// Chair around a table: long sides first, then the ends; its seat goes tuckM under the table
export function atTable(project: Project, o: SceneObject, ok: (o: SceneObject) => boolean): SceneObject | null {
  const { tuckM, pitchM } = editor.chairAt;
  for (const table of project.objects) {
    if (table.kind !== 'table' || table.catalogId === editor.styles.tableCoffee) continue;
    const [w, , d] = table.size, side = d / 2 + o.size[2] / 2 - tuckM, end = w / 2 + o.size[2] / 2 - tuckM, n = Math.max(1, Math.floor(w / pitchM + EPS)), step = w / n;
    const spots = Array.from({ length: n }, (_, k) => -w / 2 + step * (k + 0.5)).flatMap((x) => [put(o, table, x, side, 180), put(o, table, x, -side)]);
    const next = [...spots, put(o, table, end, 0, 270), put(o, table, -end, 0, 90)].find(ok);
    if (next) return next;
  }
  return null;
}

export function besideBed(project: Project, o: SceneObject, ok: (o: SceneObject) => boolean): SceneObject | null {
  for (const bed of project.objects) {
    if (bed.kind !== 'bed') continue;
    for (const side of [-1, 1]) {
      const next = put(o, bed, side * (bed.size[0] / 2 + o.size[0] / 2 + editor.nightGapM), -bed.size[2] / 2 + o.size[2] / 2);
      if (ok(next)) return next;
    }
  }
  return null;
}
