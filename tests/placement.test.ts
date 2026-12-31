import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import type { Project, TvInch, Vec3 } from '../src/contracts';
import { hasCollision, validateProject } from '../src/geometry/objects';
import { shapeToPoints, wallsOf } from '../src/geometry/shape';
import { heaterParts, objectParts, partBox, tvLayout } from '../src/placement/parts';
import { cornersOf, nicheOf } from '../src/placement/snap';
import { addHeater, addObject, addOpening, newProject, refit, updateHeater, updateObject, type Edit } from '../src/project/edits';
import { buildRoom } from '../src/solver/core/room';
import { CELL, voxelize } from '../src/voxel/voxelizer';

const ok = (edit: Edit): Project => { if ('error' in edit) throw new Error(edit.error.code); expect(validateProject(edit.project)).toBeNull(); return edit.project; };
const base = (): Project => ({ ...newProject(), openings: [], heaters: [], objects: [] });
const last = <T>(list: T[]): T => list[list.length - 1];

describe('new furniture and devices', () => {
  it('the corner bench snaps to every room corner, a table fits inside it', () => {
    let p = ok(addObject(base(), 'bench', 'bench'));
    const walls = wallsOf(shapeToPoints(p.room.shape));
    expect(cornersOf(walls)).toHaveLength(4);
    expect(cornersOf(wallsOf(shapeToPoints({ kind: 'L', w: 5, d: 5, cutW: 2, cutD: 2 })))).toHaveLength(5);
    for (const side of ['left', 'right'] as const) for (const [x, z] of [[0.1, 0.1], [3.9, 0.1], [3.9, 4.9], [0.1, 4.9]]) {
      p = ok(updateObject(p, last(p.objects).id, { corner: side, pos: [x, 0, z] }));
      const bench = last(p.objects), backs = (objectParts(bench) ?? []).slice(0, 2).map((part) => partBox(bench, part));
      expect(Math.min(...backs.map((b) => (x < 2 ? b.min[0] : 4 - b.max[0])))).toBeCloseTo(0, 6);
      expect(Math.min(...backs.map((b) => (z < 2 ? b.min[2] : 5 - b.max[2])))).toBeCloseTo(0, 6);
    }
    const table = { id: 't', kind: 'table' as const, pos: [1.3, 0, 4.1] as Vec3, rotY: 0 as const, size: [0.8, 0.75, 0.6] as Vec3 };
    expect(hasCollision({ ...p, objects: [...p.objects, table] }, shapeToPoints(p.room.shape))).toBe(false);
    expect(hasCollision({ ...p, objects: [...p.objects, { ...table, pos: [0.6, 0, 4.1] }] }, shapeToPoints(p.room.shape))).toBe(true);
  });
  it('the sofa becomes a corner one and back; its inner corner is empty in the voxels', () => {
    let p = ok(addObject(base(), 'sofa', 'sofa'));
    const id = last(p.objects).id;
    p = ok(updateObject(p, id, { corner: 'left' }));
    const sofa = last(p.objects), grid = voxelize({ ...p, objects: [sofa] }, 0.08), { nx, ny, dx, origin } = grid.meta;
    const at = (x: number, y: number, z: number) => { const r = sofa.rotY === 0 ? [x, z] : [x, z]; return grid.types[Math.floor((sofa.pos[0] + r[0] - origin[0]) / dx) + nx * (Math.floor((y - origin[1]) / dx) + ny * Math.floor((sofa.pos[2] + r[1] - origin[2]) / dx))]; };
    expect(sofa.size[2]).toBe(editor.corner.sofa.d);
    expect(at(sofa.size[0] / 2 - 0.3, 0.3, sofa.size[2] / 2 - 0.3)).toBe(CELL.FLUID);
    expect(at(-sofa.size[0] / 2 + 0.5, 0.3, sofa.size[2] / 2 - 0.5)).toBe(CELL.SOLID);
    p = ok(updateObject(p, id, { corner: undefined }));
    expect([last(p.objects).corner, last(p.objects).size[2]]).toEqual([undefined, 0.9]);
  });
  it('TV: 5 diagonals, 16:9, the power grows, heat comes only from the screen', () => {
    let p = ok(addHeater(base(), 'tv', 'tv')), power = 0;
    for (const inch of editor.tv.inches as TvInch[]) {
      p = ok(updateHeater(p, last(p.heaters).id, { tvInch: inch }));
      const tv = last(p.heaters), { panel } = tvLayout(inch, true);
      expect(Math.hypot(panel[0] - 0.02, panel[1] - 0.02)).toBeCloseTo(inch * 0.0254, 6);
      expect(tv.powerW).toBeGreaterThan(power);
      power = tv.powerW;
    }
    const grid = voxelize(p, 0.08), room = buildRoom(grid, p);
    expect(grid.meta.counts[CELL.HEATER]).toBeGreaterThan(0);
    expect(room.heaters[0].faces).toBeGreaterThan(0);
    expect(heaterParts(last(p.heaters))?.body).toHaveLength(1);
    const hung = last(ok(updateHeater(p, last(p.heaters).id, { tvInch: 43, stand: false })).heaters);
    expect([hung.pos[1], heaterParts(hung)?.body.length]).toEqual([editor.tv.wallY, 0]);
  });
  it('the chandelier is on the ceiling, the sconce on a wall, they rise with the ceiling height', () => {
    let p = ok(addHeater(ok(addHeater(base(), 'lamp', 'lamp')), 'sconce', 'sconce'));
    expect(p.heaters[0].pos[1] + p.heaters[0].size[1]).toBeCloseTo(2.7, 6);
    expect(Math.min(p.heaters[1].pos[0], 4 - p.heaters[1].pos[0], p.heaters[1].pos[2], 5 - p.heaters[1].pos[2])).toBeCloseTo(0.06, 6);
    p = refit({ ...p, room: { ...p.room, height: 3.2 } });
    expect(p.heaters[0].pos[1] + p.heaters[0].size[1]).toBeCloseTo(3.2, 6);
  });
  it('wardrobe inside the wall: the room cells do not change, it avoids windows, taken out it returns to the room', () => {
    const empty = ok(addOpening(base(), 'window')), p = ok(addObject(empty, 'wardrobe', 'wardrobe-niche')), box = last(p.objects), walls = wallsOf(shapeToPoints(p.room.shape));
    const niche = nicheOf(box, walls), window = p.openings[0];
    expect(niche).not.toBeNull();
    expect(voxelize(p, 0.16).meta.counts).toEqual(voxelize(empty, 0.16).meta.counts);
    const onWindow = updateObject(p, box.id, { pos: [walls[window.wall].a[0] + walls[window.wall].t[0] * (window.offset + 0.6), 0, walls[window.wall].a[1] + walls[window.wall].t[1] * (window.offset + 0.6)] });
    expect('project' in onWindow && validateProject(onWindow.project)?.code).toBe('collision');
    expect(last(ok(updateObject(p, box.id, { recessed: false })).objects).recessed).toBeUndefined();
  });
  it('nightstands go to both sides of the bed', () => {
    let p = ok(addObject(base(), 'bed', 'bed'));
    p = ok(addObject(ok(addObject(p, 'nightstand', 'nightstand')), 'nightstand', 'nightstand'));
    const [bed, a, b] = p.objects, off = bed.size[0] / 2 + a.size[0] / 2;
    expect([a.pos[0] - bed.pos[0], b.pos[0] - bed.pos[0]].map((v) => Math.abs(v))).toEqual([expect.closeTo(off, 1), expect.closeTo(off, 1)]);
    expect(Math.sign(a.pos[0] - bed.pos[0])).toBe(-Math.sign(b.pos[0] - bed.pos[0]));
  });
});
