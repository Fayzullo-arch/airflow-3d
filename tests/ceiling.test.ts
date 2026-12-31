import { describe, expect, it } from 'vitest';
import { CONTRACT_VERSION, type Project, type Room } from '../src/contracts';
import { ceilingError, ceilingOf, fitCeiling, polygonArea, shapeToPoints } from '../src/geometry/shape';
import { newProject, placeOpening } from '../src/project/edits';
import { createStore } from '../src/project/store';
import { AUX, CELL, voxelize } from '../src/voxel/voxelizer';

const room = (ceiling: Room['ceiling'], height = 2.4): Project => {
  const base = newProject();
  return { ...base, room: { ...base.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height, ceiling } };
};
const ceilingCells = (p: Project, dx: number) => {
  const g = voxelize(p, dx);
  let n = 0;
  g.aux.forEach((a, i) => { if (a & AUX.CEILING && g.types[i] === CELL.WALL) n++; });
  return { g, n };
};

describe('ceiling shapes', () => {
  it('contract version 6+; an old project without a ceiling is treated as flat', () => {
    expect(CONTRACT_VERSION).toBe(29);
    const flat = ceilingOf(room(undefined).room);
    expect([flat.base, flat.peak, flat.heightAt(1, 1)]).toEqual([2.4, 2.4, 2.4]);
    expect(voxelize(room(undefined), 0.16).meta.cells).toBe(6000);
  });

  it('tray ceiling: the inner part rises, the volume grows', () => {
    const p = room({ kind: 'tray', rise: 0.32, inset: 0.64 });
    const c = ceilingOf(p.room);
    expect(c.heightAt(1.6, 1.6)).toBeCloseTo(2.72, 6);
    expect(c.heightAt(0.3, 1.6)).toBe(2.4);
    expect(polygonArea(c.inset ?? [])).toBeCloseTo((3.2 - 1.28) ** 2, 6);
    const { g, n } = ceilingCells(p, 0.16);
    expect(g.meta.ny).toBe(17 + 2);
    expect(g.meta.cells).toBe(6000 + 12 * 12 * 2);
    expect(n).toBe(400);
  });

  it('dome and cone: highest in the center, base height at the edge', () => {
    for (const kind of ['dome', 'cone'] as const) {
      const c = ceilingOf(room({ kind, rise: 0.8 }).room);
      expect(c.heightAt(1.6, 1.6)).toBeCloseTo(3.2, 6);
      expect(c.heightAt(0.01, 1.6)).toBe(2.4);
      expect(c.ellipse?.a).toBeLessThanOrEqual(1.6);
    }
    const dome = ceilingOf(room({ kind: 'dome', rise: 0.8 }).room), cone = ceilingOf(room({ kind: 'cone', rise: 0.8 }).room);
    expect(dome.heightAt(2.2, 1.6)).toBeGreaterThan(cone.heightAt(2.2, 1.6));
    expect(voxelize(room({ kind: 'dome', rise: 0.8 }), 0.16).meta.cells).toBeGreaterThan(6000);
  });

  it('a dome fits inside an L-shaped room', () => {
    const base = newProject();
    const p: Project = { ...base, room: { ...base.room, shape: { kind: 'L', w: 4, d: 5, cutW: 2, cutD: 2.5 }, height: 2.7, ceiling: { kind: 'dome', rise: 1 } } };
    const e = ceilingOf(p.room).ellipse;
    if (!e) throw new Error('no ellipse');
    const pts = shapeToPoints(p.room.shape);
    expect(e.a * e.b).toBeGreaterThan(1);
    expect(pts.length).toBe(6);
  });

  it('width and length: it stays in the center and shrinks if it does not fit', () => {
    const tray = ceilingOf(room({ kind: 'tray', rise: 0.3, inset: 0.6, w: 1.6, d: 1 }).room);
    expect(polygonArea(tray.inset ?? [])).toBeCloseTo(1.6, 6);
    expect(tray.heightAt(1.6, 1.6)).toBeCloseTo(2.7, 6);
    expect(tray.heightAt(1.6, 1)).toBe(2.4);
    const dome = ceilingOf(room({ kind: 'dome', rise: 0.8, w: 2, d: 1.2 }).room).ellipse;
    expect([dome?.a, dome?.b, dome?.cx, dome?.cz]).toEqual([1, 0.6, 1.6, 1.6]);
    const big = ceilingOf(room({ kind: 'cone', rise: 0.8, w: 9, d: 9 }).room).ellipse;
    expect(big?.a).toBeLessThanOrEqual(1.6);
    const huge = ceilingOf(room({ kind: 'tray', rise: 0.3, inset: 0.6, w: 9, d: 2 }).room);
    expect(huge.inset?.every(([x, z]) => x > 0 && x < 3.2 && z > 0 && z < 3.2)).toBe(true);
    expect(fitCeiling(room({ kind: 'dome', rise: 0.8, w: 1.234, d: 20 }).room).ceiling).toEqual({ kind: 'dome', rise: 0.8, w: 1.23, d: 10 });
  });

  it('height limit and an invalid tray', () => {
    const tall = fitCeiling({ ...room({ kind: 'dome', rise: 2 }, 3.5).room });
    expect(tall.ceiling).toEqual({ kind: 'dome', rise: 0.5 });
    expect(ceilingError(room({ kind: 'tray', rise: 0.3, inset: 1.7 }).room)).toBe('shapeInvalid');
    expect(ceilingError(room({ kind: 'tray', rise: 0.3, inset: 0.6 }).room)).toBeNull();
    const store = createStore();
    store.bridge.actions.updateRoom({ height: 3.8, ceiling: { kind: 'cone', rise: 1 } });
    expect(store.bridge.getState().project.room.ceiling).toEqual({ kind: 'cone', rise: 0.2 });
  });
});

describe('placing an opening by clicking', () => {
  it('the clicked point becomes its center, also on another wall', () => {
    const p = newProject();
    const edit = placeOpening(p, 'window', 2, 2.5);
    if ('error' in edit) throw new Error(edit.error.code);
    const w = edit.project.openings[0];
    expect([w.wall, w.offset, w.width]).toEqual([2, 1.9, 1.2]);
    const edge = placeOpening(p, 'door', 1, 0.1);
    if ('error' in edge) throw new Error(edge.error.code);
    expect(edge.project.openings[0].offset).toBe(0);
    const clash = placeOpening(edit.project, 'door', 2, 2.6);
    expect('error' in clash && clash.error.code).toBe('openingOverlap');
  });

  it('store: with a 3D view the wall is asked first, without one it is placed at once', () => {
    const asked: string[] = [];
    const withView = createStore({ onPlace: (kind) => { asked.push(kind); return true; } });
    withView.bridge.actions.addOpening('door');
    expect([asked, withView.bridge.getState().project.openings.length, withView.bridge.getState().notice?.code]).toEqual([['door'], 0, 'pickWall']);
    withView.placeOpening('door', 3, 2);
    expect(withView.bridge.getState().project.openings.map((o) => o.wall)).toEqual([3]);
    const bare = createStore();
    bare.bridge.actions.addOpening('window');
    expect(bare.bridge.getState().project.openings.length).toBe(1);
  });
});
