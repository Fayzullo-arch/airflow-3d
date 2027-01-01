import editor from '../../config/editor.json';
import type { Project, SceneObject, Vec2, Vec3 } from '../contracts';
import { isBaseboard, isWallHeater, validateProject } from '../geometry/objects';
import { alongWall } from '../geometry/openings';
import { fitCorners, roomCorners, roomWalls, roundM, type Corner, type Wall } from '../geometry/shape';
import { boxOf, cornerBoxes, type Box, type Placed } from '../placement/parts';
import { isBacked } from '../placement/snap';
import { refit } from '../project/edits';

const cfg = editor.rounding, EPS = 1e-6;
const FIXED = new Set<SceneObject['kind']>(['curtain', 'kitchen', 'stair', 'tree', 'vent']);
const feet = (b: Box): Vec2[] => [[b.min[0], b.min[2]], [b.max[0], b.min[2]], [b.max[0], b.max[2]], [b.min[0], b.max[2]]];

// Shift that takes a box out of a rounded corner: along the wall it stands against, otherwise along the bisector
function shiftOf(item: Placed, c: Corner, prev: Wall, next: Wall): Vec2 | null {
  const pts = cornerBoxes(item).flatMap(feet), inward = (w: Wall) => Math.min(...pts.map(([x, z]) => (x - w.a[0]) * w.n[0] + (z - w.a[1]) * w.n[1]));
  const atPrev = inward(prev) < cfg.touchM, atNext = inward(next) < cfg.touchM, mid = Math.hypot(prev.n[0] + next.n[0], prev.n[1] + next.n[1]);
  const u: Vec2 = atPrev && !atNext ? [-prev.t[0], -prev.t[1]] : atNext && !atPrev ? next.t : [(prev.n[0] + next.n[0]) / mid, (prev.n[1] + next.n[1]) / mid], r = c.r - cfg.gapM;
  let far = 0;
  for (const [x, z] of pts) {
    if (alongWall(prev, x, z) <= prev.to + EPS || alongWall(next, x, z) >= next.from - EPS) continue;
    const d: Vec2 = [x - c.center[0], z - c.center[1]], b = d[0] * u[0] + d[1] * u[1], q = d[0] ** 2 + d[1] ** 2 - r * r;
    if (q > 0) far = Math.max(far, -b - Math.sqrt(Math.max(0, b * b - q)));
  }
  const step = (v: number) => (Math.abs(v) < EPS ? 0 : (Math.sign(v) * Math.ceil(Math.abs(v) * 100 - EPS)) / 100);
  return far > 0 ? [step(u[0] * far), step(u[1] * far)] : null;
}

const moved = <T extends { pos: Vec3 }>(item: T, [x, z]: Vec2): T => ({ ...item, pos: [roundM(item.pos[0] + x), item.pos[1], roundM(item.pos[2] + z)] });
const onTop = (pos: Vec3, b: Box): boolean => Math.abs(pos[1] - b.max[1]) < 0.02 && pos[0] > b.min[0] && pos[0] < b.max[0] && pos[2] > b.min[2] && pos[2] < b.max[2];

function pushed(project: Project, index: number): Project {
  const walls = roomWalls(project.room), c = roomCorners(project.room)[index], prev = walls[(index + walls.length - 1) % walls.length], next = walls[index];
  if (c.r <= 0 || c.bend < 0) return project;
  const rides: { box: Box; by: Vec2 }[] = [];
  const objects = project.objects.map((o) => {
    const by = FIXED.has(o.kind) || isBacked(o) || (o.kind === 'person' && o.attachTo) ? null : shiftOf(o, c, prev, next);
    if (by) rides.push({ box: boxOf(o), by });
    return by ? moved(o, by) : o;
  });
  const heaters = project.heaters.map((h) => {
    if (h.kind === 'floor' || isWallHeater(h.kind) || isBaseboard(h)) return h;
    const by = rides.find((ride) => onTop(h.pos, ride.box))?.by ?? shiftOf(h, c, prev, next); // a laptop goes with its table
    return by ? moved(h, by) : h;
  });
  return { ...project, objects, heaters };
}

// The largest radius up to the asked one at which the openings and furniture still fit
function rounded(project: Project, index: number, asked: number): Project {
  const at = (r: number): Project | null => {
    const corners = roomCorners(project.room).map((c, i) => (i === index ? r : c.r)), room = fitCorners({ ...project.room, corners }), next = refit(pushed({ ...project, room }, index));
    return validateProject(next) ? null : next;
  };
  const full = at(asked);
  if (full) return full;
  let lo = 0, hi = Math.round(asked / cfg.stepM), best = at(0) ?? project;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1, next = at(roundM(mid * cfg.stepM));
    if (next) { lo = mid; best = next; } else hi = mid;
  }
  return best;
}

export function setCorners(project: Project, corners: number[]): Project {
  const room = fitCorners({ ...project.room, corners }), now = roomCorners(project.room).map((c) => c.r), asked = now.map((_, i) => room.corners?.[i] ?? 0);
  // smaller radii first: they free the walls for the larger ones
  const order = asked.map((r, i) => ({ r, i })).filter(({ r, i }) => r !== now[i]).sort((a, b) => a.r - now[a.i] - (b.r - now[b.i]));
  return order.reduce((next, { r, i }) => rounded(next, i, r), project);
}
