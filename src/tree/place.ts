import physics from '../../config/physics.json';
import { LIMITS, type Project, type SceneObject, type Selection, type Vec2, type Vec3 } from '../contracts';
import { annexPlans, groundY } from '../annex/plan';
import { wallPoint } from '../geometry/openings';
import { boundsOf, clamp, roundM, shapeToPoints, wallsOf } from '../geometry/shape';
import { facing, sunOf } from '../solar/sun';
import { crownOf, isTree, treeOf } from './crown';

export { isTree };

const cfg = physics.tree, M = cfg.model;
export const treeSize = (heightM: number): Vec3 => { const h = roundM(clamp(heightM, LIMITS.treeM)); return [roundM(M.boundsM[0] * h), h, roundM(M.boundsM[1] * h)]; };

function hullOf(points: Vec2[]): Vec2[] {
  const list = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]), cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (src: Vec2[]) => src.reduce<Vec2[]>((out, p) => { while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 1e-9) out.pop(); return [...out, p]; }, []).slice(0, -1);
  return [...half(list), ...half([...list].reverse())];
}

// Daraxt uydan tashqarida turadi: toji devorga gapM dan yaqin kelmaydi (uy = burchaklarining qavariq qobig'i), devordan farM dan uzoqlashmaydi
export function placeTree(project: Project, o: SceneObject): SceneObject {
  const points = [...shapeToPoints(project.room.shape), ...annexPlans(project).filter((p) => p.annex.place === 'side').flatMap((p) => p.walls.map((w) => w.a))], hull = hullOf(points), box = boundsOf(points), size = treeSize(o.size[1]), crown = crownOf({ ...o, size }, 7);
  const off: Vec2 = [crown.center[0] - o.pos[0], crown.center[2] - o.pos[2]], pad = project.room.wallThickness + cfg.gapM, far = project.room.wallThickness + cfg.farM;
  let x = clamp(o.pos[0], [box.minX - far, box.maxX + far]), z = clamp(o.pos[2], [box.minZ - far, box.maxZ + far]), best: { push: number; n: Vec2 } | null = null;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n: Vec2 = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len]; // tashqariga
    const toward = Math.max(cfg.trunkM, Math.hypot(crown.radii[0] * n[0], crown.radii[2] * n[1]) - off[0] * n[0] - off[1] * n[1]), push = pad + toward - ((x - a[0]) * n[0] + (z - a[1]) * n[1]);
    if (!best || push < best.push) best = { push, n };
  });
  const { push, n } = best as unknown as { push: number; n: Vec2 };
  if (push > 0) { x += n[0] * push; z += n[1] * push; }
  const up = (v: number, by: number) => (push > 0 ? (by > 1e-9 ? Math.ceil(v * 100 - 1e-6) : by < -1e-9 ? Math.floor(v * 100 + 1e-6) : Math.round(v * 100)) / 100 : roundM(v));
  return { ...o, size, pos: [up(x, n[0]), groundY(project), up(z, n[1])] };
}

// Yangi daraxt: quyoshga eng ko'p qaragan deraza (bo'lmasa devor) oldida, tojining soyasi shu joyga tushadigan tomonda; quyosh botgan bo'lsa kunning issiq soati olinadi
export function newTree(project: Project, id: string): SceneObject {
  const now = sunOf(project.env), sun = now.elevationDeg > cfg.minSunDeg ? now : sunOf({ ...project.env, hour: cfg.hotHour }), walls = wallsOf(shapeToPoints(project.room.shape)), draft: SceneObject = { id, kind: 'tree', catalogId: 'tree', pos: [0, 0, 0], rotY: 0, size: treeSize(M.heightM) };
  const spots = [...project.openings.filter((o) => o.kind === 'window').map((o) => ({ wall: walls[o.wall], at: o.offset + o.width / 2, y: o.sill + o.height / 2, gain: 1 })), ...walls.map((wall) => ({ wall, at: wall.length / 2, y: project.room.height / 2, gain: 0 }))];
  const score = (s: (typeof spots)[number]) => { const cos = facing(s.wall, sun.dir); return cos > 0 ? cos + s.gain : cos; }, best = spots.reduce((a, b) => (score(b) > score(a) + 1e-9 ? b : a));
  const [x, z] = wallPoint(best.wall, best.at, -project.room.wallThickness), { center } = crownOf(draft, 7), far = (center[1] - best.y) / Math.max(0.2, sun.dir[1]);
  return placeTree(project, { ...draft, pos: [x + sun.dir[0] * far - center[0], 0, z + sun.dir[2] * far - center[2]] });
}

export function withTree(project: Project, id: string): { project: Project; select: Selection } {
  const old = treeOf(project);
  return { project: old ? project : { ...project, objects: [...project.objects, newTree(project, id)] }, select: { type: 'object', id: old?.id ?? id } };
}
export const moveTree = (project: Project, o: SceneObject, { pos = o.pos, rotY = o.rotY, size = o.size }: Partial<SceneObject>): SceneObject => placeTree(project, { ...o, pos, rotY, size });
