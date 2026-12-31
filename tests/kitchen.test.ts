import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import physics from '../config/physics.json';
import { LIMITS, type KitchenModule, type Project, type SceneObject } from '../src/contracts';
import { validateProject } from '../src/geometry/objects';
import { shapeToPoints, wallsOf } from '../src/geometry/shape';
import { freeSpans, squeeze } from '../src/kitchen/fit';
import { isKitchen, kitchenBlocks, kitchenSolids, sum, withKitchen, type Kitchen } from '../src/kitchen/layout';
import { cornerBoxes } from '../src/placement/parts';
import { addHeater, addObject, newProject, placeKitchen, refit, updateObject, type Edit } from '../src/project/edits';
import { cpuStep, createState, KIND, SURF_STRIDE } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { hoodM3h } from '../src/solver/fans/vent';
import { CELL, voxelize } from '../src/voxel/voxelizer';
import { reorder } from '../src/ui/kitchen/BlockStrip';

const ok = (edit: Edit): Project => { if ('error' in edit) throw new Error(edit.error.code); expect(validateProject(edit.project)).toBeNull(); return edit.project; };
const room = (w = 4, d = 5): Project => { const p = newProject(); return { ...p, room: { ...p.room, shape: { kind: 'rect', w, d }, wallThickness: 0.5 }, openings: [], heaters: [], objects: [] }; };
const door = (wall: number, offset: number, gapCm = 1) => ({ id: 'd1', kind: 'door' as const, wall, offset, width: 0.9, height: 2.1, sill: 0, openPercent: 0, glazing: 'single' as const, gapCm, gapFrom: 'outside' as const });
const window = (wall: number, offset: number, openPercent = 0) => ({ id: 'w1', kind: 'window' as const, wall, offset, width: 1.2, height: 1.4, sill: 0.9, openPercent, glazing: 'double' as const, chambers: 5 as const });
const get = (p: Project): Kitchen => { const o = p.objects.find(isKitchen); if (!o) throw new Error('no kitchen'); return o; };
const kinds = (list: KitchenModule[]) => list.map((m) => m.kind);

describe('kitchen furniture', () => {
  it('fits every wall exactly, with its back to the wall', () => {
    for (let wall = 0; wall < 4; wall++) {
      const p = ok(placeKitchen(room(), wall)), o = get(p), walls = wallsOf(shapeToPoints(p.room.shape)), { a, n, length } = walls[wall];
      expect(length - o.size[0]).toBeLessThan(0.02);
      expect((o.pos[0] - a[0]) * n[0] + (o.pos[2] - a[1]) * n[1]).toBeCloseTo(0.3, 6);
      expect(new Set(kinds(o.kitchen.modules)).size).toBe(5);
    }
  });
  it('goes around the door and puts no hob, fridge or wall unit in front of a window', () => {
    const p = ok(placeKitchen({ ...room(), openings: [door(0, 0.1), { ...window(0, 2.2), id: 'w2' }] }, 0)), o = get(p), wall = wallsOf(shapeToPoints(p.room.shape))[0];
    const from = o.pos[0] * wall.t[0] + o.pos[2] * wall.t[1] - (wall.a[0] * wall.t[0] + wall.a[1] * wall.t[1]) - o.size[0] / 2;
    expect(from).toBeGreaterThanOrEqual(1 - 1e-6);
    let at = from + o.size[0];
    for (const b of kitchenBlocks(o, p)) {
      const lit = 2.2 < at - 1e-6 && 3.4 > at - b.w + 1e-6;
      if (lit) expect([b.kind === 'fridge' || b.kind === 'hob', b.upper]).toEqual([false, false]);
      at -= b.w;
    }
  });
  it('treats places with other furniture as taken, refuses a wall that is too small', () => {
    const radiator = ok(addHeater(room(), 'radiator', 'radiator-m')), h = radiator.heaters[0], walls = wallsOf(shapeToPoints(radiator.room.shape));
    const wall = walls.findIndex((w) => Math.abs((h.pos[0] - w.a[0]) * w.n[0] + (h.pos[2] - w.a[1]) * w.n[1]) < 0.1);
    expect(freeSpans(radiator, walls[wall], '').reduce((s, [a, b]) => s + b - a, 0)).toBeCloseTo(walls[wall].length - 1, 2);
    ok(addObject(radiator, 'kitchen', 'kitchen'));
    const narrow = room(1.1, 3), small = placeKitchen(narrow, wallsOf(shapeToPoints(narrow.room.shape)).findIndex((w) => w.length < 1.2));
    expect('error' in small && small.error.code).toBe('kitchenNoRoom');
  });
  it('corner: turns to both sides, the side row is on the side wall, turned back it is straight again', () => {
    for (const corner of ['left', 'right'] as const) for (let wall = 0; wall < 4; wall++) {
      const straight = ok(placeKitchen(room(), wall)), id = get(straight).id, p = ok(updateObject(straight, id, { corner })), o = get(p), walls = wallsOf(shapeToPoints(p.room.shape)), side = walls[(wall + (corner === 'left' ? 1 : 3)) % 4];
      const leg = cornerBoxes(o)[1], near = [leg.min, leg.max].flatMap((c) => [(c[0] - side.a[0]) * side.n[0] + (c[2] - side.a[1]) * side.n[1]]);
      expect(Math.min(...near)).toBeCloseTo(0, 6);
      expect(o.size[2]).toBeCloseTo(0.6 + sum(o.kitchen.turn), 6);
      expect(sum(o.kitchen.modules)).toBeLessThanOrEqual(walls[wall].length - 0.6 + 1e-6);
      const back = get(ok(updateObject(p, id, { corner: undefined })));
      expect([back.corner, back.kitchen.turn, back.size[2]]).toEqual([undefined, [], 0.6]);
    }
  });
  it('units: they swap places, widening one narrows its neighbor, there is never more than one hob', () => {
    const p = ok(placeKitchen(room(), 0)), o = get(p), set = (modules: KitchenModule[]) => updateObject(p, o.id, { kitchen: { ...o.kitchen, modules } });
    const swapped = reorder(o.kitchen.modules, 0, 2);
    expect(kinds(get(ok(set(swapped))).kitchen.modules)).toEqual(kinds(swapped));
    const i = o.kitchen.modules.findIndex((m) => m.kind === 'sink'), wide = get(ok(set(o.kitchen.modules.map((m, k) => (k === i ? { ...m, w: 0.9 } : m))))).kitchen.modules;
    expect(wide[i].w).toBeCloseTo(0.9, 6);
    expect(sum(wide)).toBeLessThanOrEqual(wallsOf(shapeToPoints(p.room.shape))[0].length + 1e-6);
    expect(kinds(get(ok(set([...o.kitchen.modules, { kind: 'hob', w: 0.6 }]))).kitchen.modules).filter((k) => k === 'hob')).toHaveLength(1);
    expect(squeeze(Array.from({ length: 9 }, () => ({ kind: 'cabinet' as const, w: 0.5 })), 2)).toBeNull();
    expect(wide.every((m) => m.w >= LIMITS.kitchenBlockM[0] && m.w <= LIMITS.kitchenBlockM[1])).toBe(true);
    const shrunk = refit({ ...p, room: { ...p.room, shape: { kind: 'rect', w: 3, d: 5 } } });
    expect(validateProject(shrunk)).toBeNull();
  });
  it('the hob and fridge are heat sources, the order of real heaters does not change', () => {
    const p0 = ok(placeKitchen(ok(addHeater(room(), 'electric', 'electric')), 0)), o = get(p0), p = ok(updateObject(p0, o.id, { kitchen: { ...o.kitchen, hob: { on: true, powerW: 2000 } } }));
    expect(withKitchen(p).heaters.map((h) => h.powerW)).toEqual([p.heaters[0].powerW, 2000, editor.kitchen.fridgeW]);
    for (const dx of [0.16, 0.08]) { const model = buildRoom(voxelize(p, dx), p); expect(model.heaters.every((h) => h.faces > 0)).toBe(true); }
    expect(p.heaters).toHaveLength(1);
  });
  it('range hood: air entering through the door gap equals the air leaving, underpressure limit, 0 without a way in; mass is conserved', () => {
    const make = (gapCm: number, open = 0): Project => {
      const base = room(3.2, 3.2), bare: Project = { ...base, env: { ...base.env, windSpeed: 0, outdoorTempC: 20, indoorStartC: 20, infiltrationAch: 0 }, openings: [door(2, 1, gapCm), ...(open ? [window(1, 0.5, open)] : [])] };
      const p = ok(placeKitchen(bare, 0)), o = get(p);
      return ok(updateObject(p, o.id, { kitchen: { ...o.kitchen, hood: { on: true, flowM3h: 300 } } }));
    };
    const total = (p: Project) => {
      const grid = voxelize(p, 0.16), model = buildRoom(grid, p), { setup } = model, { nx } = grid.meta, m3s = 0.16 ** 3 / setup.dt;
      let gap = 0, hood = 0;
      grid.types.forEach((type, i) => {
        const s = setup.flags[i] >>> 8;
        if (type === CELL.GAP) for (const d of [1, -1, nx * grid.meta.ny, -nx * grid.meta.ny]) if (setup.flags[i + d] === KIND.FLUID) gap -= setup.surf[s * SURF_STRIDE + 7];
        if (type === CELL.PURIFIER && setup.flags[i - nx] === KIND.FLUID) hood += setup.surf[s * SURF_STRIDE + 7];
      });
      return { gap: gap * m3s * 3600, hood: hood * m3s * 3600, setup };
    };
    const one = total(make(1)), limit = physics.lbm.portCd * 0.009 * Math.sqrt((2 * physics.room.vent.hoodMaxPa) / physics.room.vent.rho) * 3600;
    expect(one.hood).toBeGreaterThan(100);
    expect(one.hood).toBeLessThanOrEqual(limit + 0.5);
    expect(one.gap / one.hood).toBeCloseTo(1, 4);
    expect(hoodM3h(make(1), 20)?.flow).toBeCloseTo(limit, 1);
    expect(total(make(0)).hood).toBe(0);
    expect(total(make(1, 100)).hood).toBeCloseTo(300, 0);
    for (const dx of [0.16, 0.08, 0.04]) {
      const p = make(3), grid = voxelize(p, dx), { setup: s } = buildRoom(grid, p), { nx } = grid.meta, hoods = [...grid.types.keys()].filter((i) => grid.types[i] === CELL.PURIFIER && s.flags[i - nx] === KIND.FLUID);
      expect(hoods.length).toBeGreaterThan(5);
      expect(hoods.every((i) => s.flags[i + nx] !== KIND.FLUID)).toBe(true);
      for (const i of hoods) { const k = (s.flags[i] >>> 8) * SURF_STRIDE; expect(Math.hypot(...s.surf.slice(k, k + 7).filter((v, q) => q >= 4 && q < 7 && Number.isFinite(v)))).toBeLessThan(0.2); }
    }
    const { setup } = one, state = createState(setup), n = setup.flags.length;
    cpuStep(setup, state, 120);
    let mass = 0, fastest = 0;
    setup.flags.forEach((f, c) => { if (f !== KIND.FLUID) return; for (let q = 0; q < 19; q++) mass += state.h[q * n + c]; fastest = Math.max(fastest, Math.hypot(state.macro[4 * c], state.macro[4 * c + 1], state.macro[4 * c + 2])); });
    expect(Math.abs(mass) / n).toBeLessThan(1e-4);
    expect(fastest).toBeGreaterThan(0);
    expect(fastest).toBeLessThan(0.2);
  });
  it('the kitchen does not overlap other objects in the room, its left and right parts are fully solid', () => {
    const p = ok(placeKitchen(room(), 1)), o: SceneObject = get(p), grid = voxelize(p, 0.08);
    expect(kitchenSolids(o as Kitchen, p).body.length).toBeGreaterThan(5);
    expect(grid.meta.counts[CELL.PURIFIER]).toBeGreaterThan(0);
    const { corner } = o;
    expect(corner).toBeUndefined();
    ok(addObject(ok(addObject(p, 'table', 'table')), 'bench', 'bench'));
  });
});
