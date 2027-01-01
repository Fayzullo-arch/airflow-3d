import editor from '../../config/editor.json';
import { isAbove } from '../annex/plan';
import { holesOf, stairSolids } from '../annex/stairs';
import type { Project, Vec3 } from '../contracts';
import { boxOf, isSolidHeater, isSolidObject, objectParts, partBox, type Box } from '../geometry/objects';
import { isKitchen, kitchenSolids, withKitchen } from '../kitchen/layout';
import { bodyOf, isPerson } from '../people/body';
import { cornerBoxes, heaterParts } from '../placement/parts';
import { alongWall, openAt, wallPoint } from '../geometry/openings';
import { boundsOf, ceilingOf, outlineOf, pointInPolygon, roomWalls, type Wall } from '../geometry/shape';

export const CELL = { FLUID: 0, SOLID: 1, HEATER: 2, WALL: 3, GLASS: 4, PORT: 5, PURIFIER: 6, DOOR: 7, VENT: 8, GAP: 9 } as const; // VENT: vent opening (aux = object index + 1), GAP: row under the door (aux = opening index + 1)
export const AUX = { INDEX: 0x0fff, CARPET: 0x1000, FLOOR_HEAT: 0x2000, FLOOR: 0x4000, CEILING: 0x8000 } as const;
export interface VoxelMeta { nx: number; ny: number; nz: number; dx: number; origin: Vec3; cells: number; counts: number[]; gaps: { m: number; cells: number }[] }
export interface VoxelGrid { types: Uint8Array; aux: Uint16Array; meta: VoxelMeta }

const EPS = 1e-6, SIDES: [0 | 2, number][] = [[0, -1], [0, 1], [2, -1], [2, 1]];
const span = (length: number, dx: number): number => Math.max(1, Math.ceil(length / dx - EPS));

function nearestWall(walls: Wall[], x: number, z: number): Wall {
  let best = walls[0], bestDist = Infinity;
  for (const wall of walls) {
    const s = Math.min(wall.length, Math.max(0, alongWall(wall, x, z)));
    const [px, pz] = wallPoint(wall, s);
    const dist = Math.hypot(x - px, z - pz);
    if (dist < bestDist) { best = wall; bestDist = dist; }
  }
  return best;
}

export function voxelize(source: Project, dx: number): VoxelGrid {
  const project = withKitchen(source);
  const points = outlineOf(project.room), walls = roomWalls(project.room);
  const b = boundsOf(points);
  const ceiling = ceilingOf(project.room);
  const nx = span(b.maxX - b.minX, dx) + 2, ny = span(ceiling.peak, dx) + 2, nz = span(b.maxZ - b.minZ, dx) + 2;
  const origin: Vec3 = [b.minX - dx, -dx, b.minZ - dx];
  const types = new Uint8Array(nx * ny * nz).fill(CELL.SOLID);
  const aux = new Uint16Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const center = (i: number, axis: 0 | 1 | 2) => origin[axis] + (i + 0.5) * dx;

  const inside = new Uint8Array(nx * nz);
  let cells = 0;
  for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) {
    if (!pointInPolygon(center(i, 0), center(k, 2), points)) continue;
    inside[i + nx * k] = Math.min(ny - 2, span(ceiling.heightAt(center(i, 0), center(k, 2)), dx));
    cells += inside[i + nx * k];
  }
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const top = inside[i + nx * k];
    if (top) {
      for (let j = 1; j <= top; j++) types[at(i, j, k)] = CELL.FLUID;
      types[at(i, 0, k)] = types[at(i, top + 1, k)] = CELL.WALL;
      aux[at(i, 0, k)] = AUX.FLOOR;
      aux[at(i, top + 1, k)] = AUX.CEILING;
      continue;
    }
    const near = (i > 0 && inside[i - 1 + nx * k]) || (i < nx - 1 && inside[i + 1 + nx * k])
      || (k > 0 && inside[i + nx * (k - 1)]) || (k < nz - 1 && inside[i + nx * (k + 1)]);
    if (!near) continue;
    const x = center(i, 0), z = center(k, 2);
    const wall = nearestWall(walls, x, z);
    const s = alongWall(wall, x, z);
    for (let j = 1; j < ny - 1; j++) {
      const y = center(j, 1), c = at(i, j, k);
      types[c] = CELL.WALL;
      aux[c] = wall.index + 1;
      project.openings.forEach((o, index) => {
        if (o.wall !== wall.index || s < o.offset - EPS || s >= o.offset + o.width - EPS || y < o.sill - EPS || y >= o.sill + o.height - EPS) return;
        if (openAt(o, s)) types[c] = CELL.PORT;
        else types[c] = o.kind === 'window' ? CELL.GLASS : (o.gapCm ?? 0) > 0 && y < o.sill + dx - EPS ? CELL.GAP : CELL.DOOR;
        aux[c] = index + 1;
      });
    }
  }

  const range = (min: number, max: number, axis: 0 | 1 | 2, n: number): [number, number] => {
    let i0 = Math.ceil((min - origin[axis]) / dx - 0.5 - EPS), i1 = Math.ceil((max - origin[axis]) / dx - 0.5 - EPS);
    if (i1 <= i0) { i0 = Math.floor(((min + max) / 2 - origin[axis]) / dx); i1 = i0 + 1; }
    return [Math.max(1, i0), Math.min(n - 1, i1)];
  };
  const fill = (box: Box, visit: (cell: number, j: number) => void, floorOnly = false, lift = false) => {
    const [i0, i1] = range(box.min[0], box.max[0], 0, nx), [k0, k1] = range(box.min[2], box.max[2], 2, nz);
    let [j0, j1] = floorOnly ? [1, 2] : range(box.min[1], box.max[1], 1, ny);
    const free = (j: number) => { for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) if (types[at(i, j, k)] === CELL.FLUID) return true; return false; };
    if (lift && j1 - j0 === 1 && j1 < ny - 1 && !free(j0)) { j0++; j1++; }
    for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const cell = at(i, j, k);
      if (types[cell] === CELL.FLUID) visit(cell, j);
    }
  };
  project.heaters.forEach((h, index) => {
    if (!isSolidHeater(h)) fill(boxOf(h), (cell) => { aux[cell] = (aux[cell] & ~AUX.INDEX) | AUX.FLOOR_HEAT | (index + 1); }, true);
  });
  project.objects.forEach((o, index) => {
    if (o.kind === 'curtain' || o.kind === 'vent' || o.kind === 'tree' || o.recessed) return;
    if (o.kind === 'carpet') return fill(boxOf(o), (cell) => { aux[cell] |= AUX.CARPET; }, true);
    const type = o.kind === 'purifier' ? CELL.PURIFIER : CELL.SOLID, kitchen = isKitchen(o) ? kitchenSolids(o, project) : null;
    kitchen?.hood.forEach((box) => fill(box, (cell) => { types[cell] = CELL.PURIFIER; aux[cell] = index + 1; }));
    const boxes = kitchen?.body ?? (o.kind === 'stair' ? stairSolids(o, project) : null) ?? (isPerson(o) ? bodyOf(o).rest : objectParts(o))?.map((part) => partBox(o, part)) ?? [boxOf(o)];
    boxes.forEach((box) => fill(box, (cell) => { types[cell] = type; aux[cell] = index + 1; }));
  });
  project.heaters.forEach((h, index) => {
    if (!isSolidHeater(h)) return;
    const split = heaterParts(h);
    split?.body.forEach((part) => fill(partBox(h, part), (cell) => { types[cell] = CELL.SOLID; aux[cell] = 0; }));
    for (const box of split?.heat.map((part) => partBox(h, part)) ?? [boxOf(h)]) fill(box, (cell) => { types[cell] = CELL.HEATER; aux[cell] = index + 1; }, false, h.pos[1] > 0);
  });

  // Stair hole: port cells in the ceiling (upper storey) or in the floor (lower storey)
  holesOf(project).forEach((box) => {
    const [i0, i1] = range(box.min[0], box.max[0], 0, nx), [k0, k1] = range(box.min[2], box.max[2], 2, nz), up = isAbove(project);
    for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) {
      const top = inside[i + nx * k], cell = at(i, up ? top + 1 : 0, k);
      if (!top) continue;
      types[cell] = CELL.PORT;
      aux[cell] = up ? AUX.CEILING : AUX.FLOOR;
      if (!up) aux[cell + nx] = 0;
    }
  });

  project.objects.forEach((o, index) => {
    if (o.kind !== 'vent') return;
    const up = o.mount !== 'wall', r = Math.max(o.size[0] / 2, dx), thinX = o.rotY === 90 || o.rotY === 270, cy = o.pos[1] + o.size[0] / 2;
    const reach = [up || !thinX ? r : dx, r, up || thinX ? r : dx], lo = (axis: 0 | 2) => Math.max(0, Math.floor((o.pos[axis] - reach[axis] - origin[axis]) / dx)), hi = (axis: 0 | 2, n: number) => Math.min(n - 1, Math.floor((o.pos[axis] + reach[axis] - origin[axis]) / dx));
    for (let k = lo(2); k <= hi(2, nz); k++) for (let i = lo(0); i <= hi(0, nx); i++) for (let j = 1; j < ny; j++) {
      const cell = at(i, j, k), top = (aux[cell] & AUX.CEILING) !== 0;
      if (types[cell] !== CELL.WALL || top !== up || aux[cell] & AUX.FLOOR || Math.abs(center(i, 0) - o.pos[0]) > reach[0] + EPS || Math.abs(center(k, 2) - o.pos[2]) > reach[2] + EPS) continue;
      if (!up && Math.abs(center(j, 1) - cy) > r + EPS) continue;
      types[cell] = CELL.VENT;
      aux[cell] = index + 1;
    }
  });

  const counts = new Array<number>(Object.keys(CELL).length).fill(0);
  const gaps: { m: number; cells: number }[] = [], rule = editor.gap;
  const solids = [...project.heaters.filter(isSolidHeater).map((h) => ({ id: h.id, box: boxOf(h) })), ...project.objects.filter(isSolidObject).flatMap((o) => cornerBoxes(o).map((box) => ({ id: o.id, box })))];
  const wallGap = (cx: number, cz: number, dirX: number, dirZ: number): number => {
    let best = Infinity;
    points.forEach((a, e) => {
      const b = points[(e + 1) % points.length];
      const ex = b[0] - a[0], ez = b[1] - a[1], den = dirX * ez - dirZ * ex, qx = a[0] - cx, qz = a[1] - cz;
      if (Math.abs(den) < EPS) return;
      const along = (qx * ez - qz * ex) / den, s = (qx * dirZ - qz * dirX) / den;
      if (along > -EPS && s >= 0 && s <= 1) best = Math.min(best, along);
    });
    return best;
  };
  project.objects.forEach((o, index) => {
    if (!isSolidObject(o) || o.kind === 'kitchen' || o.kind === 'stair' || isPerson(o)) return;
    const box = boxOf(o), own = index + 1;
    for (const [axis, sgn] of SIDES) {
      const other = axis === 0 ? 2 : 0, n = axis === 0 ? nx : nz, face = sgn > 0 ? box.max[axis] : box.min[axis], mid = (box.min[other] + box.max[other]) / 2;
      let g = axis === 0 ? wallGap(face, mid, sgn, 0) : wallGap(mid, face, 0, sgn);
      solids.forEach(({ id, box: b }) => {
        const ahead = sgn > 0 ? b.min[axis] - face : face - b.max[axis];
        if (id !== o.id && ahead > -EPS && b.min[other] < box.max[other] && box.min[other] < b.max[other] && b.min[1] < box.max[1] && box.min[1] < b.max[1]) g = Math.min(g, ahead);
      });
      if (g < dx / 2 - EPS || g > rule.maxM) continue;
      const [a0, a1] = range(box.min[axis], box.max[axis], axis, n), [o0, o1] = range(box.min[other], box.max[other], other, axis === 0 ? nz : nx), [j0, j1] = range(box.min[1], box.max[1], 1, ny);
      const cellAt = (i: number, q: number, j: number) => (axis === 0 ? at(i, j, q) : at(q, j, i)), mine = (c: number) => types[c] !== CELL.FLUID && (aux[c] & AUX.INDEX) === own;
      const layer = (i: number, test: (c: number) => boolean) => {
        let k = 0;
        for (let q = o0; q < o1; q++) for (let j = j0; j < j1; j++) if (i > 0 && i < n - 1 && test(cellAt(i, q, j))) k++;
        return k;
      };
      let outer = sgn > 0 ? a1 - 1 : a0;
      while (layer(outer + sgn, mine) > 0) outer += sgn;
      if (layer(outer, mine) < (o1 - o0) * (j1 - j0) * rule.minFace) continue;
      if (layer(outer + sgn, (c) => types[c] === CELL.FLUID) === 0 && Math.abs(outer - (sgn > 0 ? a0 : a1 - 1)) > 0) for (let q = o0; q < o1; q++) for (let j = j0; j < j1; j++) {
        const cell = cellAt(outer, q, j), inner = cellAt(outer - sgn, q, j);
        if (!mine(cell)) continue;
        if (types[inner] === CELL.FLUID) { types[inner] = types[cell]; aux[inner] = aux[cell]; } else if (!mine(inner)) continue;
        types[cell] = CELL.FLUID;
        aux[cell] = 0;
      }
      const oMid = (o0 + o1 - 1) >> 1, jMid = (j0 + j1 - 1) >> 1, fluid = (i: number) => i > 0 && i < n - 1 && types[cellAt(i, oMid, jMid)] === CELL.FLUID;
      let cells = 0;
      for (let i = fluid(outer) ? outer : outer + sgn; fluid(i); i += sgn) cells++;
      gaps.push({ m: g, cells });
    }
  });

  for (let c = 0; c < types.length; c++) counts[types[c]]++;
  return { types, aux, meta: { nx, ny, nz, dx, origin, cells, counts, gaps } };
}
