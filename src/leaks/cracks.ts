import physics from '../../config/physics.json';
import { isShared } from '../annex/plan';
import type { Opening, Project, Vec2, WindowChambers } from '../contracts';
import { sashesOf } from '../geometry/openings';
import { nicheOf } from '../placement/snap';
import { clamp, roomWalls, type Wall } from '../geometry/shape';

const cfg = physics.room.leaks, mat = physics.materials, EPS = 1e-6;
export const chambersOf = (o: Opening): WindowChambers => o.chambers ?? 3;
const row = (o: Opening): number => chambersOf(o) - 1;

// Window: Uw = (1 - f) Ug + f Uf; if the profile depth differs from nominal, Uf changes in inverse proportion. Door: flat wooden leaf
export function openingU(o: Opening): number {
  if (o.kind === 'door') return o.depthM === undefined ? mat.doorU : 1 / (mat.rsi + o.depthM / mat.lambda.wood + mat.rse);
  const nominal = mat.frameDepthM[row(o)], uf = (mat.frameU[row(o)] * nominal) / (o.depthM ?? nominal);
  return (1 - mat.frameShare) * mat.glazingU[o.glazing] + mat.frameShare * uf;
}

// Gap area at the leaf joint, m2 (closed part)
export const jointM2 = (o: Opening): number => (o.kind === 'window' ? (cfg.jointMm[row(o)] / 1000) * (2 * o.width + (sashesOf(o).length + 1) * o.height) * (1 - o.openPercent / 100) : 0);

// Crack area in a wall, m2 / m2: 0 in a thick wall, grows as it gets thinner
export const crackShare = (thickness: number): number => cfg.wallCm2M2 * 1e-4 * clamp((cfg.tightM - thickness) / (cfg.tightM - cfg.looseM), [0, 1]) ** 2;

export interface WallCrack { wall: number; pts: Vec2[]; y: number } // pts: [along the wall, height], m
const rng = (seed: number) => { let s = (seed * 48271 + 11) % 2147483647; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

function crackAt(wall: Wall, height: number, rnd: () => number): Vec2[] {
  const len = cfg.lenM[0] + (cfg.lenM[1] - cfg.lenM[0]) * rnd(), steps = 6, tilt = (rnd() - 0.5) * 1.6, s0 = wall.from + 0.1 + rnd() * Math.max(0, wall.to - wall.from - 0.2), y0 = 0.05 + rnd() * (height - 0.1 - len * 0.7), pts: Vec2[] = [];
  let s = s0, y = y0;
  for (let k = 0; k <= steps; k++) {
    pts.push([clamp(s, [wall.from + 0.03, Math.max(wall.from + 0.03, wall.to - 0.03)]), clamp(y, [0.03, height - 0.03])]);
    const jag = (rnd() - 0.5) * 0.9 + tilt, d = len / steps;
    s += Math.sin(jag) * d;
    y += Math.cos(jag) * d;
  }
  return pts;
}

// The sequence depends on the wall index: when a wall gets thinner, old cracks stay in place and new ones are added
export function wallCracks(project: Project, walls = roomWalls(project.room)): WallCrack[] {
  const height = project.room.height, per = crackShare(project.room.wallThickness) / (cfg.crackCm2 * 1e-4);
  const niches = project.objects.flatMap((o) => { const n = nicheOf(o, walls); return n ? [{ wall: n.wall, offset: n.from, width: n.to - n.from, sill: 0, height: n.height }] : []; });
  return walls.flatMap((wall) => {
    if (isShared(project, wall.index)) return []; // the wall of a neighboring room does not face outside
    const count = Math.round(wall.run * height * per), rnd = rng(wall.index + 1), own = [...project.openings, ...niches].filter((o) => o.wall === wall.index), out: WallCrack[] = [];
    for (let k = 0; out.length < count && k < count * 4 + 8; k++) {
      const pts = crackAt(wall, height, rnd);
      if (own.some((o) => pts.some(([s, y]) => s > o.offset - 0.05 && s < o.offset + o.width + 0.05 && y > o.sill - 0.05 && y < o.sill + o.height + 0.05))) continue;
      out.push({ wall: wall.index, pts, y: pts.reduce((sum, p) => sum + p[1], 0) / pts.length });
    }
    return out;
  });
}

// Network element: a window joint (lower and upper half) or the cracks of one wall (three layers by height)
export interface Leak { kind: 'window' | 'wall'; index: number; band: number; area: number; y: number; n: [number, number, number]; wall: number }
export const BANDS = 3;
export const bandOf = (y: number, height: number): number => Math.min(BANDS - 1, Math.max(0, Math.floor((y / height) * BANDS)));

const cache = new WeakMap<Project, { leaks: Leak[]; cracks: WallCrack[] }>();
export function leaksOf(project: Project): { leaks: Leak[]; cracks: WallCrack[] } {
  const held = cache.get(project);
  if (held) return held;
  const walls = roomWalls(project.room), height = project.room.height, leaks: Leak[] = [], cracks = wallCracks(project, walls), share = crackShare(project.room.wallThickness);
  project.openings.forEach((o, index) => {
    const wall = walls[o.wall], area = jointM2(o);
    if (!wall || area <= EPS || isShared(project, o.wall)) return;
    const sides = ((sashesOf(o).length + 1) * o.height) / 2, mean = (sides * o.height) / 4 / (o.width + sides);
    for (const band of [0, 1]) leaks.push({ kind: 'window', index, band, area: area / 2, y: band ? o.sill + o.height - mean : o.sill + mean, n: [wall.n[0], 0, wall.n[1]], wall: o.wall });
  });
  walls.forEach((wall) => {
    const own = cracks.filter((c) => c.wall === wall.index);
    for (let band = 0; band < BANDS; band++) {
      const list = own.filter((c) => bandOf(c.y, height) === band);
      if (list.length) leaks.push({ kind: 'wall', index: wall.index, band, area: (share * wall.run * height * list.length) / own.length, y: list.reduce((s, c) => s + c.y, 0) / list.length, n: [wall.n[0], 0, wall.n[1]], wall: wall.index });
    }
  });
  const made = { leaks, cracks };
  cache.set(project, made);
  return made;
}
