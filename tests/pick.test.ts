import { BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { newProject } from '../src/project/edits';
import { airBefore, pickHit } from '../src/render/pick/pick';
import { CELL, voxelize } from '../src/voxel/voxelizer';

const item = (id: string, x: number, selected: boolean) => {
  const group = new Group(), box = new BoxGeometry(0.4, 0.4, 0.4);
  group.add(new Mesh(box, new MeshBasicMaterial()));
  if (selected) group.add(new LineSegments(new EdgesGeometry(box), new LineBasicMaterial()));
  group.position.x = x;
  group.userData.pick = { selection: { type: 'object', id }, drag: 'floor' };
  group.updateMatrixWorld(true);
  return group;
};
const at = (x: number) => new Raycaster(new Vector3(x, 5, 0), new Vector3(0, -1, 0));

describe('selecting in the scene', () => {
  it('the frame of the selected object does not catch a click on the object next to it', () => {
    const items = [item('a', 0, true), item('b', 0.6, false)];
    expect(pickHit(at(0.6), items)?.info.selection).toEqual({ type: 'object', id: 'b' });
    expect(pickHit(at(0), items)?.info.selection).toEqual({ type: 'object', id: 'a' });
    expect(pickHit(at(0.3), items)).toBeNull();
  });
  it('a click on a wall gives the air cell in front of it, from any side of the face; outside the room there is none', () => {
    const grid = voxelize({ ...newProject('rect'), openings: [], heaters: [], objects: [] }, 0.08), { nx, ny, dx, origin } = grid.meta; // 4 x 5 x 2.7 m
    const wall = new Mesh(new BoxGeometry(0.3, 2.7, 5), new MeshBasicMaterial());
    wall.position.set(-0.15, 1.35, 2.5); // its inner face is at x = 0
    wall.updateMatrixWorld(true);
    const hit = (from: Vector3, dir: Vector3) => { const ray = new Raycaster(from, dir.normalize()); return airBefore(grid, ray.intersectObject(wall)[0], ray.ray, 4); };
    const cell = hit(new Vector3(6, 4, 2.5), new Vector3(-6, -2.5, 0)), x = cell % nx, y = Math.floor(cell / nx) % ny, z = Math.floor(cell / nx / ny);
    expect(grid.types[cell]).toBe(CELL.FLUID);
    expect(origin[0] + (x + 0.5) * dx).toBeLessThan(0.17);
    expect(Math.abs(origin[1] + (y + 0.5) * dx - 1.5)).toBeLessThan(dx);
    expect(Math.abs(origin[2] + (z + 0.5) * dx - 2.5)).toBeLessThan(dx);
    expect(hit(new Vector3(-6, 1.35, 2.5), new Vector3(1, 0, 0))).toBe(-1);
  });
});
