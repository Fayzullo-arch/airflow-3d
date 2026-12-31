import editor from '../../config/editor.json';
import type { Project, Vec3 } from '../contracts';
import { wallPoint } from '../geometry/openings';
import { shapeToPoints, wallsOf } from '../geometry/shape';
import { ventFlow, ventNet } from '../solver/fans/vent';
import { bandOf, leaksOf } from './cracks';

const { liftM, max } = editor.marks.source;
export interface Outlet { c: Vec3; a: Vec3; b: Vec3 } // outlet rectangle: center and two half-side vectors, m

// Places where particles are born: door gaps, window joints and cracks through which air enters the room at the current temperature
export function leakOutlets(project: Project): Outlet[] {
  const net = ventNet(project, Infinity), flow = ventFlow(net, project.env.indoorStartC), walls = wallsOf(shapeToPoints(project.room.shape)), { leaks, cracks } = leaksOf(project), height = project.room.height;
  const gaps = net.supply.flatMap((s, k): Outlet[] => {
    const o = project.openings[s.opening], wall = walls[o.wall], half = o.width * 0.45, [x, z] = wallPoint(wall, o.offset + o.width / 2, liftM);
    return flow.gaps[k] > 0 ? [{ c: [x, liftM, z], a: [wall.t[0] * half, 0, wall.t[1] * half], b: [0, liftM / 2, 0] }] : [];
  });
  const enters = (kind: 'window' | 'wall', index: number, band: number): boolean => { const k = leaks.findIndex((l) => l.kind === kind && l.index === index && l.band === band); return k >= 0 && flow.leaks[k] > 0; };
  const windows = project.openings.flatMap((o, index): Outlet[] => [0, 1].flatMap((band): Outlet[] => {
    if (o.kind !== 'window' || !enters('window', index, band)) return [];
    const wall = walls[o.wall], half = o.width / 2, y = band ? o.sill + o.height - liftM : o.sill + liftM, [x, z] = wallPoint(wall, o.offset + half, liftM);
    return [{ c: [x, y, z], a: [wall.t[0] * half, 0, wall.t[1] * half], b: [0, liftM / 2, 0] }];
  }));
  const seams = [...cracks].sort((p, q) => p.y - q.y).filter((c) => enters('wall', c.wall, bandOf(c.y, height))).slice(0, max).map((c): Outlet => {
    const wall = walls[c.wall], [p, q] = [c.pts[0], c.pts[c.pts.length - 1]], [x, z] = wallPoint(wall, (p[0] + q[0]) / 2, liftM);
    return { c: [x, (p[1] + q[1]) / 2, z], a: [(wall.t[0] * (q[0] - p[0])) / 2, (q[1] - p[1]) / 2, (wall.t[1] * (q[0] - p[0])) / 2], b: [0, 0, 0] };
  });
  return [...gaps, ...windows, ...seams];
}
