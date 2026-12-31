import physics from '../../config/physics.json';
import type { Project, Rot, SceneObject, Vec2, Vec3 } from '../contracts';

const cfg = physics.tree, M = cfg.model;
export type Season = 0 | 1 | 2 | 3; // winter, spring, summer, autumn
export const seasonOf = (month: number): Season => Math.floor((month % 12) / 3) as Season;
export const isTree = (o: { kind: string }): boolean => o.kind === 'tree';
export const treeOf = (project: Project): SceneObject | undefined => project.objects.find(isTree);

// Crown = ellipsoid (along world axes, m); extinction: loss of light per 1 m of path through the canopy, 1/m
export interface Crown { center: Vec3; radii: Vec3; extinction: number; leaf: number }
export const turn = (x: number, z: number, rotY: Rot): Vec2 => (rotY === 90 ? [z, -x] : rotY === 180 ? [-x, -z] : rotY === 270 ? [-z, x] : [x, z]);

export function crownOf(o: Pick<SceneObject, 'pos' | 'rotY' | 'size'>, month: number): Crown {
  const s = o.size[1] / M.heightM, [a, b, c] = M.radiiM, [cx, cz] = turn(M.centerM[0] * s, M.centerM[2] * s, o.rotY), across = o.rotY === 90 || o.rotY === 270;
  const leaf = cfg.leafShare[seasonOf(month)], volume = (4 / 3) * Math.PI * a * b * c;
  return { center: [o.pos[0] + cx, o.pos[1] + M.centerM[1] * s, o.pos[2] + cz], radii: across ? [c * s, b * s, a * s] : [a * s, b * s, c * s], extinction: (cfg.kLeaf * M.leafM2 * leaf + cfg.kWood * M.woodM2) / (volume * s), leaf };
}

// Beer - Lambert: tau = exp(-extinction x path in the crown); the ray goes from p in direction dir (to the sun)
export function through({ center, radii, extinction }: Crown, p: Vec3, dir: Vec3): number {
  let a = 0, b = 0, c = -1;
  for (let k = 0; k < 3; k++) { const o = (p[k] - center[k]) / radii[k], d = dir[k] / radii[k]; a += d * d; b += o * d; c += o * o; }
  const disc = b * b - a * c;
  if (disc <= 0) return 1;
  const root = Math.sqrt(disc), to = (-b + root) / a, from = Math.max(0, (-b - root) / a);
  return to > from ? Math.exp(-extinction * (to - from)) : 1;
}

export function shadeOf(project: Project): ((p: Vec3, dir: Vec3) => number) | null {
  const tree = treeOf(project);
  if (!tree) return null;
  const crown = crownOf(tree, project.env.month ?? 1);
  return (p, dir) => through(crown, p, dir);
}

export function treeBox(project: Project): { minX: number; maxX: number; minZ: number; maxZ: number; low: number; top: number } | null {
  const tree = treeOf(project);
  if (!tree) return null;
  const { center: [x, , z], radii: [a, , c] } = crownOf(tree, 7);
  return { minX: Math.min(tree.pos[0], x - a), maxX: Math.max(tree.pos[0], x + a), minZ: Math.min(tree.pos[2], z - c), maxZ: Math.max(tree.pos[2], z + c), low: tree.pos[1], top: tree.pos[1] + tree.size[1] };
}
