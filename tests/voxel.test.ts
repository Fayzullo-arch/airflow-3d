import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import { LIMITS, QUALITY_DX, type Project, type Quality, type Vec3 } from '../src/contracts';
import { newProject } from '../src/project/edits';
import { AUX, CELL, voxelize } from '../src/voxel/voxelizer';

const room = (w: number, d: number, height: number): Project => {
  const base = newProject();
  return { ...base, room: { ...base.room, shape: { kind: 'rect', w, d }, height } };
};

describe('voxelizer', () => {
  it('empty room: inner volume, walls, floor and ceiling', () => {
    const { meta, types, aux } = voxelize(room(3.2, 3.2, 2.4), 0.16);
    expect([meta.nx, meta.ny, meta.nz]).toEqual([22, 17, 22]);
    expect(meta.cells).toBe(6000);
    expect(meta.counts[CELL.FLUID]).toBe(6000);
    expect(meta.counts[CELL.WALL]).toBe(4 * 20 * 15 + 2 * 400);
    expect(meta.counts[CELL.SOLID]).toBe(22 * 17 * 22 - 6000 - 2000);
    expect(types.length).toBe(22 * 17 * 22);
    let floor = 0, ceiling = 0;
    aux.forEach((a) => { if (a & AUX.FLOOR) floor++; if (a & AUX.CEILING) ceiling++; });
    expect([floor, ceiling]).toEqual([400, 400]);
  });

  it('window, door, heater and objects match the expected number of cells', () => {
    const p = room(3.2, 3.2, 2.4);
    p.openings = [
      { id: 'w1', kind: 'window', wall: 0, offset: 0.8, width: 0.96, height: 0.96, sill: 0.8, openPercent: 50, glazing: 'double' },
      { id: 'd1', kind: 'door', wall: 2, offset: 0.8, width: 0.96, height: 1.92, sill: 0, openPercent: 100, glazing: 'single' },
    ];
    p.heaters = [
      { id: 'h1', kind: 'electric', powerW: 1000, on: true, pos: [1.6, 0, 0.4], rotY: 0, size: [0.64, 0.48, 0.32] },
      { id: 'h2', kind: 'floor', powerW: 600, on: true, pos: [0.8, 0, 2.4], rotY: 0, size: [1.6, 0.05, 1.6] },
    ];
    p.objects = [
      { id: 'o1', kind: 'box', pos: [2.4, 0, 2.4], rotY: 0, size: [0.8, 0.8, 0.8] },
      { id: 'o2', kind: 'purifier', pos: [0.4, 0, 0.4], rotY: 0, size: [0.32, 0.64, 0.32], flowM3h: 300 },
      { id: 'o3', kind: 'carpet', pos: [1.2, 0, 1.6], rotY: 0, size: [1.6, 0.05, 0.96] },
      { id: 'o4', kind: 'curtain', pos: [0.08, 0.7, 1.28], rotY: 90, size: [1.16, 1.16, 0.05], attachTo: 'w1' },
    ];
    const { meta, aux, types } = voxelize(p, 0.16);
    expect(meta.counts[CELL.PORT]).toBe(1 * 6 + 6 * 12);
    expect(meta.counts[CELL.GLASS]).toBe(5 * 6);
    expect(meta.counts[CELL.HEATER]).toBe(4 * 3 * 2);
    expect(meta.counts[CELL.PURIFIER]).toBe(2 * 4 * 2);
    expect(meta.counts[CELL.WALL]).toBe(2000 - 36 - 72);
    const solids = types.reduce((n, type, c) => n + (type === CELL.SOLID && (aux[c] & AUX.INDEX) > 0 ? 1 : 0), 0);
    expect(solids).toBe(125);
    expect(meta.counts[CELL.FLUID]).toBe(6000 - 24 - 16 - 125);
    let heat = 0, carpet = 0;
    aux.forEach((a) => { if (a & AUX.FLOOR_HEAT) heat++; if (a & AUX.CARPET) carpet++; });
    expect([heat, carpet]).toEqual([100, 60]);
    expect(meta.cells).toBe(6000);
  });

  it('open bookcase: only the boards are solid, there is air between the shelves', () => {
    const p = room(3.2, 3.2, 2.4);
    const shelf = { id: 'o1', kind: 'wardrobe' as const, catalogId: 'shelf', pos: [1.6, 0, 1.6] as Vec3, rotY: 90 as const, size: [1, 1.9, 0.4] as Vec3 };
    p.objects = [shelf];
    const open = voxelize(p, 0.08);
    p.objects = [{ ...shelf, catalogId: 'wardrobe' }];
    const closed = voxelize(p, 0.08);
    const solids = (g: typeof open) => g.types.reduce((n, type, c) => n + (type === CELL.SOLID && (g.aux[c] & AUX.INDEX) === 1 ? 1 : 0), 0);
    expect(solids(closed)).toBe(5 * 12 * 24);
    expect(solids(open)).toBeLessThan(solids(closed) * 0.75);
    expect(solids(open)).toBeGreaterThan(0);
    const { nx, ny, origin, dx } = open.meta, i = Math.floor((1.6 - origin[0]) / dx), k = Math.floor((1.6 - origin[2]) / dx);
    const column = Array.from({ length: 23 }, (_, j) => open.types[i + nx * (j + 1 + ny * k)]);
    expect(column.filter((type) => type === CELL.SOLID).length).toBeGreaterThanOrEqual(5);
    expect(column.filter((type) => type === CELL.FLUID).length).toBeGreaterThan(10);
  });

  it('the part cut from an L-shaped room is not in the volume', () => {
    const base = newProject();
    const p: Project = { ...base, room: { ...base.room, shape: { kind: 'L', w: 3.2, d: 3.2, cutW: 1.6, cutD: 1.6 }, height: 2.4 } };
    expect(voxelize(p, 0.16).meta.cells).toBe((400 - 100) * 15);
  });

  it('open under a table and a leather sofa; the headboard is high', () => {
    const p = room(3.2, 3.2, 2.4), dx = 0.08, cellAt = (x: number, y: number, z: number) => {
      const { nx, ny, origin } = grid.meta;
      return grid.types[Math.floor((x - origin[0]) / dx) + nx * (Math.floor((y - origin[1]) / dx) + ny * Math.floor((z - origin[2]) / dx))];
    };
    p.objects = [
      { id: 't', kind: 'table', pos: [0.7, 0, 2.5], rotY: 0, size: [1.2, 0.75, 0.7] },
      { id: 's', kind: 'sofa', catalogId: 'sofa-leather', pos: [2.2, 0, 2.6], rotY: 0, size: [1.8, 0.85, 0.9] },
      { id: 'b', kind: 'bed', pos: [2.15, 0, 0.9], rotY: 90, size: [1.4, 0.5, 2] },
    ];
    const grid = voxelize(p, dx);
    expect(cellAt(0.7, 0.36, 2.5)).toBe(CELL.FLUID);
    expect(cellAt(0.7, 0.74, 2.5)).toBe(CELL.SOLID);
    expect(cellAt(2.2, 0.04, 2.6)).toBe(CELL.FLUID);
    expect(cellAt(2.2, 0.68, 2.7)).toBe(CELL.FLUID);
    expect(cellAt(2.2, 0.68, 2.25)).toBe(CELL.SOLID);
    expect(cellAt(1.18, 0.6, 0.9)).toBe(CELL.SOLID);
  });

  it('the gap behind a wardrobe is not lost in the grid and is measured', () => {
    const p = room(3.1, 3.2, 2.4), dx = 0.16;
    p.objects = [{ id: 'w', kind: 'wardrobe', pos: [2.38, 0, 1.6], rotY: 0, size: [1.2, 2, 0.6] }];
    const grid = voxelize(p, dx), { nx, ny, origin } = grid.meta, row = (x: number) => grid.types[Math.floor((x - origin[0]) / dx) + nx * (Math.floor((1 - origin[1]) / dx) + ny * Math.floor((1.6 - origin[2]) / dx))];
    expect(row(3.0)).toBe(CELL.FLUID);
    expect(row(2.6)).toBe(CELL.SOLID);
    const gap = grid.meta.gaps.find((g) => Math.abs(g.m - 0.12) < 1e-6);
    expect(gap?.cells).toBe(1);
    expect(voxelize(room(3.2, 3.2, 2.4), dx).meta.gaps).toEqual([]);
  });

  it.each(['low', 'medium'] as Quality[])('the largest room stays within the cell budget: %s', (quality) => {
    const { meta } = voxelize(room(5, 10, LIMITS.heightM[1]), QUALITY_DX[quality]);
    expect(meta.cells).toBeLessThanOrEqual(editor.voxelBudget[quality]);
    expect(meta.cells).toBeGreaterThan(editor.voxelBudget[quality] * 0.9);
  });
});
