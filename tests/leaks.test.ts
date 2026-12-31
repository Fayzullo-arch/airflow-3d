import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import type { Opening, Project, WindowChambers } from '../src/contracts';
import { shapeToPoints, wallsOf } from '../src/geometry/shape';
import { crackShare, jointM2, leaksOf, openingU, wallCracks } from '../src/leaks/cracks';
import { leakCells, measureLeaks } from '../src/leaks/flow';
import { newProject, placeKitchen, updateObject, updateOpenings } from '../src/project/edits';
import { createStore } from '../src/project/store';
import { KIND, cpuStep, createState } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { airSummary, ventFlow, ventNet } from '../src/solver/fans/vent';
import { CELL, voxelize } from '../src/voxel/voxelizer';

const win = (chambers: WindowChambers, patch: Partial<Opening> = {}): Opening => ({ id: 'w1', kind: 'window', wall: 0, offset: 0.9, width: 1.2, height: 1.4, sill: 0.8, openPercent: 0, glazing: chambers === 1 ? 'single' : 'double', chambers, ...patch });
const make = (thickness: number, outC: number, openings: Opening[] = [], objects: Project['objects'] = [], wind = 0): Project => {
  const p = newProject();
  return { ...p, room: { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.7, wallThickness: thickness }, env: { ...p.env, outdoorTempC: outC, indoorStartC: 20, windSpeed: wind, windDirDeg: 0, northDeg: 0, cloud: 100 }, openings, objects, heaters: [] };
};
const vent: Project['objects'][number] = { id: 'v', kind: 'vent', pos: [1.6, 2.66, 1.6], rotY: 0, size: [0.12, 0.04, 0.12], mount: 'ceiling' };

describe('gaps', () => {
  it('cracks multiply as a wall gets thinner, old ones stay in place; none at 0.5 m', () => {
    const list = [0.5, 0.4, 0.3, 0.2, 0.1].map((d) => wallCracks(make(d, 0)));
    expect(list[0]).toHaveLength(0);
    for (let k = 1; k < list.length; k++) expect(list[k].length).toBeGreaterThan(list[k - 1].length);
    for (let wall = 0; wall < 4; wall++) { const few = list[3].filter((c) => c.wall === wall), many = list[4].filter((c) => c.wall === wall); expect(many.slice(0, few.length)).toEqual(few); }
    expect(crackShare(0.1)).toBeCloseTo(3e-4, 12);
    expect([crackShare(0.5), crackShare(0.6)]).toEqual([0, 0]);
  });
  it('window: the joint and U get smaller with more chambers, 5 chambers are airtight; a thick door is warmer', () => {
    const joints = ([1, 2, 3, 4, 5] as const).map((k) => jointM2(win(k))), us = ([1, 2, 3, 4, 5] as const).map((k) => openingU(win(k)));
    for (let k = 1; k < 5; k++) { expect(joints[k]).toBeLessThan(joints[k - 1]); expect(us[k]).toBeLessThan(us[k - 1]); }
    expect(joints[4]).toBe(0);
    expect(leaksOf(make(0.5, -10, [win(5)])).leaks).toHaveLength(0);
    expect(us[0]).toBeCloseTo(0.7 * 5.8 + 0.3 * 3, 6);
    const door = (depthM: number): Opening => ({ ...win(3), kind: 'door', depthM });
    expect(openingU(door(0.08))).toBeLessThan(openingU(door(0.04)));
  });
  it('in the cold air enters below and leaves above, the sum is 0; no flow with equal temperature and no wind', () => {
    const p = make(0.15, -10, [win(1)]), net = ventNet(p, 4), flow = ventFlow(net, 20), { leaks } = leaksOf(p);
    leaks.forEach((l, k) => { if (l.y < 0.7) expect(flow.leaks[k]).toBeGreaterThan(0); if (l.y > 2) expect(flow.leaks[k]).toBeLessThan(0); });
    expect(Math.abs(flow.leaks.reduce((s, q) => s + q, 0))).toBeLessThan(1e-9);
    const calm = make(0.15, 20, [win(1)]);
    expect(ventFlow(ventNet(calm, 4), 20).leaks.every((q) => Math.abs(q) < 1e-9)).toBe(true);
    const ach = ([1, 3, 5] as const).map((k) => airSummary(make(0.5, -10, [win(k)], [], 5), 20).windows);
    expect(ach[0] > ach[1] && ach[2] === 0).toBe(true);
    const thin = airSummary(make(0.1, -10), 20).walls, thick = airSummary(make(0.35, -10), 20).walls;
    expect(thin).toBeGreaterThan(3 * thick);
  });
  it('in the grid: the window gap is only at the frame edge, crack cells are in the wall facing the room', () => {
    const p = make(0.12, -10, [win(2)]);
    for (const dx of [0.16, 0.08]) {
      const grid = voxelize(p, dx), cells = leakCells(grid, p), { flags } = buildRoom(grid, p).setup, { leaks } = leaksOf(p), glass = grid.types.filter((t) => t === CELL.GLASS).length;
      const own = [...cells].filter(([, g]) => leaks[g].kind === 'window');
      expect(own.length).toBeGreaterThan(8);
      expect(own.length).toBeLessThan(glass);
      expect(own.every(([c]) => grid.types[c] === CELL.GLASS)).toBe(true);
      expect([...cells].filter(([, g]) => leaks[g].kind === 'wall').every(([c]) => grid.types[c] === CELL.WALL)).toBe(true);
      const base = Math.min(...[...cells].map(([c, g]) => (flags[c] >>> 8) - g)), leak = measureLeaks(grid, p, flags, base);
      expect(leak.faces.filter((n) => n > 0).length).toBe(leaks.length);
    }
  });
  it('mass is conserved in the calculation and cold air sinks next to the gap', () => {
    const p = make(0.12, -10, [win(1)], [vent], 3), grid = voxelize(p, 0.16), { setup, achInf } = buildRoom(grid, p), state = createState(setup), n = setup.flags.length;
    expect(achInf).toBeGreaterThan(0.2);
    cpuStep(setup, state, 120);
    let mass = 0, cold = 99, bad = 0;
    setup.flags.forEach((f, i) => { if (f !== KIND.FLUID) return; for (let q = 0; q < 19; q++) mass += state.h[q * n + i]; cold = Math.min(cold, state.t[i]); if (!Number.isFinite(state.t[i])) bad++; });
    expect(bad).toBe(0);
    expect(Math.abs(mass) / n).toBeLessThan(1e-5);
    expect(cold).toBeLessThan(19);
  });
  it('opening to the attic: draws in the cold, stops in an airtight room, reversed in summer; a hood that is off draws too', () => {
    const out = (p: Project) => airSummary(p, 20).vent ?? NaN;
    expect(out(make(0.15, -10, [win(1)], [vent]))).toBeGreaterThan(15);
    expect(out(make(0.15, 5, [win(1)], [vent]))).toBeLessThan(out(make(0.15, -10, [win(1)], [vent])));
    expect(Math.abs(out(make(0.5, -10, [win(5)], [vent])))).toBeLessThan(1e-6);
    expect(out(make(0.15, 38, [win(1)], [vent]))).toBeLessThan(0);
    const duct = (Math.PI * 0.12 ** 2) / 4 / Math.sqrt(3.5 + (0.035 * physics.room.vent.atticM) / 0.12);
    expect(ventNet(make(0.3, -10, [], [vent]), 4).ducts[0]).toMatchObject({ rise: 2.7 + physics.room.vent.atticM, wind: 0 });
    expect(ventNet(make(0.3, -10, [], [vent]), 4).ducts[0].a).toBeCloseTo(duct, 9);
    const made = placeKitchen(make(0.15, -10, [win(1)]), wallsOf(shapeToPoints({ kind: 'rect', w: 3.2, d: 3.2 }))[2].index);
    if ('error' in made) throw new Error(made.error.code);
    expect(airSummary(made.project, 20).passive).toBeGreaterThan(5);
    const k = made.project.objects[0], on = updateObject(made.project, k.id, { kitchen: k.kitchen && { ...k.kitchen, hood: { on: true, flowM3h: 200 } } });
    if ('error' in on) throw new Error(on.error.code);
    expect([airSummary(on.project, 20).passive, (airSummary(on.project, 20).hood?.flow ?? 0) > 50]).toEqual([null, true]);
  });
  it('changing all windows together is one undo; doors are left alone', () => {
    const p = make(0.3, 0, [win(3), win(3, { id: 'w2', wall: 1 }), { ...win(3), id: 'd1', kind: 'door', wall: 2, sill: 0, height: 2.1, width: 0.9, chambers: undefined }]);
    const edit = updateOpenings(p, 'window', { chambers: 5, openPercent: 40, depthM: 0.5 });
    if ('error' in edit) throw new Error(edit.error.code);
    expect(edit.project.openings.map((o) => [o.chambers, o.openPercent, o.depthM])).toEqual([[5, 40, 0.12], [5, 40, 0.12], [undefined, 0, undefined]]);
    const store = createStore(), a = store.bridge.actions, get = () => store.bridge.getState();
    a.addOpening('window'); a.addOpening('window'); a.updateOpenings('window', { openPercent: 70 });
    a.select({ type: 'openings', kind: 'window' });
    expect([get().project.openings.map((o) => o.openPercent), get().selection]).toEqual([[70, 70], { type: 'openings', kind: 'window' }]);
    a.undo();
    expect(get().project.openings.map((o) => o.openPercent)).toEqual([0, 0]);
    a.select({ type: 'openings', kind: 'door' });
    expect(get().selection).toEqual({ type: 'room' });
  });
});
