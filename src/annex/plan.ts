import editor from '../../config/editor.json';
import { HEATER_GROUP, type Annex, type Opening, type Project, type SceneObject, type Vec2 } from '../contracts';
import { boundsOf, ceilingOf, outlineOf, polygonArea, roomWalls, roundM, shapeToPoints, tracedShape, wallsOf, type Wall } from '../geometry/shape';

const cfg = editor.annex, EPS = 1e-6;
export const sideOf = (project: Project): Annex | undefined => project.annexes?.find((a) => a.place === 'side');
export const floorOf = (project: Project): Annex | undefined => project.annexes?.find((a) => a.place !== 'side');
export const isShared = (project: Project, wall: number): boolean => sideOf(project)?.wall === wall;
export const outside = (project: Project): Opening[] => project.openings.filter((o) => !isShared(project, o.wall)); // openings that face outside
export const isAbove = (project: Project): boolean => floorOf(project)?.place === 'above';
export const stairOf = (project: Project): SceneObject | undefined => project.objects.find((o) => o.kind === 'stair');
export const storeyM = (project: Project): number => ceilingOf(project.room).peak + cfg.slabM; // from the floor to the floor of the next storey
export function airVolume(room: Project['room']): { areaM2: number; volumeM3: number; heightM: number } {
  const c = ceilingOf(room), areaM2 = polygonArea(outlineOf(room)), rise = c.peak - c.base, e = c.ellipse;
  const extra = c.inset ? polygonArea(c.inset) * rise : e ? Math.PI * e.a * e.b * rise * (c.shape.kind === 'dome' ? 2 / 3 : 1 / 3) : 0, volumeM3 = areaM2 * c.base + extra;
  return { areaM2, volumeM3, heightM: volumeM3 / areaM2 };
}
export const groundY = (project: Project): number => (floorOf(project)?.place === 'below' ? -storeyM(project) : 0);

// The copy starts from the far face of the wall; if our corners stick out beyond the line of this wall (inner corner of L, T), the copy would cut into our room
export const canAttach = (walls: Wall[], wall: number): boolean => walls[wall] !== undefined && walls.every(({ a }) => (a[0] - walls[wall].a[0]) * walls[wall].n[0] + (a[1] - walls[wall].a[1]) * walls[wall].n[1] > -EPS);

function mirrored(points: Vec2[], { a, n }: Wall, thickness: number): Vec2[] {
  return points.map(([x, z]): Vec2 => { const k = thickness + 2 * ((x - a[0]) * n[0] + (z - a[1]) * n[1]); return [x - k * n[0], z - k * n[1]]; }).reverse();
}

// Outer windows: the size of our first window, evenly spaced along the walls
function windowsOf(annex: Annex, own: Opening[], order: Wall[], height: number): Opening[] {
  const base = editor.opening.window, like = own.find((o) => o.kind === 'window'), out: Opening[] = [];
  const width = like?.width ?? base.width, tall = like?.height ?? base.height, sill = like?.sill ?? base.sill;
  for (const wall of order) {
    const n = Math.min(annex.windows - out.length, Math.floor((wall.to - wall.from - cfg.windowGapM) / (width + cfg.windowGapM))), gap = (wall.to - wall.from - n * width) / (n + 1);
    for (let k = 0; k < n; k++) out.push({
      id: `${annex.id}w${out.length}`, kind: 'window', wall: wall.index, offset: roundM(wall.from + gap + k * (gap + width)), width, height: Math.min(tall, height - sill), sill, openPercent: annex.windowPercent,
      glazing: like?.glazing ?? (base.glazing as Opening['glazing']), chambers: like?.chambers ?? (base.chambers as Opening['chambers']), depthM: like?.depthM ?? base.depthM,
    });
  }
  return out;
}

// room = the neighboring room's own project (its floor is y = 0): walls, gaps, wind and sun go through the same functions as ours
export interface AnnexPlan { annex: Annex; room: Project; walls: Wall[]; baseY: number; shared: number } // shared: number of the shared wall in it, -1 = none
const cache = new WeakMap<Project, AnnexPlan[]>();
export function annexPlans(project: Project): AnnexPlan[] {
  const held = cache.get(project);
  if (held) return held;
  const points = shapeToPoints(project.room.shape), own = wallsOf(points), n = own.length, step = storeyM(project);
  const made = (project.annexes ?? []).flatMap((annex): AnnexPlan[] => {
    const side = annex.place === 'side', wall = side ? own[annex.wall ?? -1] : undefined;
    if (side && !wall) return [];
    const list = wall ? mirrored(points, wall, project.room.wallThickness) : points, walls = wall ? wallsOf(list) : roomWalls(project.room), shared = wall ? (2 * n - 2 - wall.index) % n : -1, baseY = side ? 0 : annex.place === 'above' ? step : -step;
    const rank = (w: Wall) => (wall ? -(w.n[0] * walls[shared].n[0] + w.n[1] * walls[shared].n[1]) * 100 : outside(project).some((o) => o.kind === 'window' && o.wall === w.index) ? 100 : 0) + w.length;
    const order = walls.filter((w) => w.index !== shared).sort((p, q) => rank(q) - rank(p));
    const room: Project = {
      ...project, room: { ...project.room, shape: tracedShape(project.room.shape, list), corners: wall ? undefined : project.room.corners }, openings: windowsOf(annex, project.openings, order, project.room.height),
      heaters: project.heaters.filter((h) => HEATER_GROUP[h.kind]), objects: project.objects.filter((o) => o.kind === 'tree').map((o) => ({ ...o, pos: [o.pos[0], o.pos[1] - baseY, o.pos[2]] })),
      annexes: side ? [{ ...annex, wall: shared }] : [],
    };
    return [{ annex, room, walls, baseY, shared }];
  });
  cache.set(project, made);
  return made;
}

// Box around the whole house (with neighboring rooms): for the camera, shadows and weather; low = ground level
export function houseBox(project: Project): { minX: number; maxX: number; minZ: number; maxZ: number; low: number; top: number } {
  return { ...boundsOf([...shapeToPoints(project.room.shape), ...annexPlans(project).flatMap((p) => p.walls.map((w) => w.a))]), low: groundY(project), top: project.room.height + (isAbove(project) ? storeyM(project) : 0) };
}
