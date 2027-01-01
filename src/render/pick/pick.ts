import { Vector3, type Intersection, type Line, type Object3D, type Ray, type Raycaster } from 'three/webgpu';
import type { Project } from '../../contracts';
import { alongWall } from '../../geometry/openings';
import { shapeToPoints, wallsOf } from '../../geometry/shape';
import { CELL, type VoxelGrid } from '../../voxel/voxelizer';
import type { PickInfo } from '../scene';

// The shell of a neighboring room is transparent: if our room or an object is behind it, that is selected. The selection frame (line) is ignored: it would catch clicks up to 1 m away
export function pickHit(caster: Raycaster, pickables: Object3D[]): { hit: Intersection; info: PickInfo } | null {
  let behind: { hit: Intersection; info: PickInfo } | null = null;
  for (const hit of caster.intersectObjects(pickables, true)) {
    if ((hit.object as Partial<Line>).isLine) continue;
    let info: PickInfo | undefined, shown = true;
    for (let node: Object3D | null = hit.object; node; node = node.parent) {
      info ??= node.userData.pick as PickInfo | undefined;
      if (!node.visible && (node !== hit.object || !node.userData.proxy)) shown = false;
    }
    if (info && shown && info.selection.type !== 'annex') return { hit, info };
    if (info && shown) behind ??= { hit, info };
  }
  return behind;
}

// The air cell in front of a clicked wall, floor or ceiling; -1 when seen from outside or nothing is calculated yet
export function airBefore({ types, meta: { nx, ny, nz, dx, origin } }: VoxelGrid, { point, object, face }: Intersection, { direction }: Ray, cells: number): number {
  if (!face) return -1;
  const n = face.normal.clone().transformDirection(object.matrixWorld), at = new Vector3();
  if (n.dot(direction) > 0) n.negate();
  for (let k = 0.5; k < cells; k += 0.5) {
    const [x, y, z] = at.copy(point).addScaledVector(n, k * dx).toArray().map((v, a) => Math.floor((v - origin[a]) / dx));
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
    if (types[x + nx * (y + ny * z)] === CELL.FLUID) return x + nx * (y + ny * z);
  }
  return -1;
}

// Which wall the ray hits when seen from inside the room, and where on it
export function wallHit(project: Project | null, { origin: o, direction: d }: Ray): { wall: number; along: number } | null {
  if (!project) return null;
  const top = project.room.height;
  let best: { wall: number; along: number } | null = null, bestT = Infinity;
  for (const w of wallsOf(shapeToPoints(project.room.shape))) {
    const denom = d.x * w.n[0] + d.z * w.n[1];
    if ((o.x - w.a[0]) * w.n[0] + (o.z - w.a[1]) * w.n[1] <= 0 || denom >= -1e-9) continue;
    const k = ((w.a[0] - o.x) * w.n[0] + (w.a[1] - o.z) * w.n[1]) / denom;
    const y = o.y + d.y * k, along = alongWall(w, o.x + d.x * k, o.z + d.z * k);
    if (k <= 0 || k >= bestT || along < 0 || along > w.length || y < 0 || y > top) continue;
    bestT = k;
    best = { wall: w.index, along };
  }
  return best;
}
