import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { groundY, houseBox } from '../src/annex/plan';
import { unionOutline } from '../src/annex/stairs';
import type { Project } from '../src/contracts';
import { validateProject } from '../src/geometry/objects';
import { polygonArea } from '../src/geometry/shape';
import { addObject, newProject, setAnnex, updateOpening, type Edit } from '../src/project/edits';
import { createStore } from '../src/project/store';
import { KIND, SURF_STRIDE } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { cpuAirStep } from '../src/solver/air/ref';
import { ventFlow, ventNet } from '../src/solver/fans/vent';
import { linkFaces, OUTSIDE, type SlotFlux } from '../src/solver/zone/flux';
import { balanced, tiesOf } from '../src/solver/zone/link';
import { LINK, slotsOf, slotSurface } from '../src/solver/zone/ports';
import { shadeStats } from '../src/tree/climate';
import { treeOf } from '../src/tree/crown';
import { voxelize } from '../src/voxel/voxelizer';
import { stepZone, zonesOf } from '../src/zones/zone';

const SLOPE = physics.air.g * physics.air.beta;
const ok = (e: Edit): Project => { if ('error' in e) throw new Error(e.error.code); return e.project; };
const base = (env: Partial<Project['env']> = {}): Project => { const p = newProject('rect'); return { ...p, env: { ...p.env, windSpeed: 0, outdoorTempC: 0, indoorStartC: 20, ...env } }; };
const both = (env?: Partial<Project['env']>) => ok(setAnnex(ok(setAnnex(base(env), 'side', 1)), 'above'));

describe('link with the 3D calculation', () => {
  it('faces: every link area = opening area, outer ports are separate', () => {
    const p = ok(updateOpening(both(), 'd2', { openPercent: 100 })), dx = 0.08, zones = zonesOf(p), model = buildRoom(voxelize(p, dx), p, Infinity, zones), { flags } = model.setup;
    const { faces, spans } = linkFaces(model.setup, flags, model.setup.dust?.zone ?? 0), area = (k: number) => spans[2 * k + 1] * dx * dx;
    expect(faces.length / 4).toBe(spans.filter((_, i) => i % 2).reduce((a, b) => a + b, 0));
    expect((area(0) + area(1)) / zones[0].openM2).toBeCloseTo(1, 0);
    expect(area(2) / zones[1].openM2).toBeGreaterThan(0.7);
    expect(area(2) / zones[1].openM2).toBeLessThan(1.2);
    expect(spans[2 * OUTSIDE + 1]).toBe(0);
    for (let k = 0; k < faces.length; k += 4) expect(flags[faces[k]] & 7).toBe(KIND.FLUID);
  });

  it('balance of flows and the fluxes given to the neighboring room', () => {
    const f = (inn: number, out: number): SlotFlux => ({ faces: 4, inn, out, t: 21, fine: 5, coarse: 6 }), fixed = balanced([f(3, 1), f(0, 1.5), f(0, 0), f(0, 0)], 0.1), sum = (k: 'inn' | 'out') => fixed.reduce((s, q) => s + q[k], 0);
    expect(sum('inn') + 0.1).toBeCloseTo(sum('out'), 9);
    const zones = zonesOf(both()), ties = tiesOf(zones[0], { zones, flowPerLattice: 2, gapIn: () => -0.01 }, fixed, 20, [7, 8]);
    expect(ties).toHaveLength(3);
    expect(ties[0]).toMatchObject({ layer: 0, out: fixed[0].out * 2, t: 21, dust: [5, 6] });
    expect(ties[2]).toMatchObject({ layer: 0, inn: 0, out: 0.01, t: 20, dust: [7, 8] });
    expect(tiesOf(zones[1], { zones, flowPerLattice: 2, gapIn: () => 0 }, fixed, 20, [0, 0])).toHaveLength(1);
  });

  it('no false flow at the start: the pressures of open links are nearly equal, with wind too', () => {
    for (const env of [{ windSpeed: 4, windDirDeg: 90, outdoorTempC: -5 }, { windSpeed: 0, outdoorTempC: 35 }]) {
      const p = both(env), zones = zonesOf(p), dx = 0.16, dt = 0.01, gBeta = (SLOPE * dt * dt) / dx, toMs2 = (dx * dx) / (dt * dt) / 3;
      const heads = slotsOf(zones).flatMap((s) => (s ? [(slotSurface(s, { gBeta, yRef: 0 }, dx, dt, false, zones).q ?? 0) * toMs2] : [])), at = (h: number, z: number, y: number) => h + SLOPE * (z - p.env.outdoorTempC) * y;
      const door = at(heads[0], zones[0].t[0], 1), hole = at(heads[2], zones[1].t[0], 2.7), room = SLOPE * (20 - p.env.outdoorTempC) * 1.7;
      expect(Math.abs(hole - door - room)).toBeLessThan(0.02); // m2/s2: speed below ~0.2 m/s
      const { links } = ventFlow(ventNet(p, 4), 20);
      expect(Math.abs(links[0].reduce((a, b) => a + b, 0) + links[1].reduce((a, b) => a + b, 0))).toBeLessThan(0.02);
    }
  });

  it('a cooling room does not change the pressure at door level', () => {
    const [z] = zonesOf(ok(setAnnex(base({ outdoorTempC: -20 }), 'side', 1))), level = () => z.p + SLOPE * (z.t[0] - z.tOut) * (1.05 - z.node.half), before = level(), p0 = z.p;
    z.node.outs = []; // airtight room: the outside balance does not interfere
    for (let k = 0; k < 120; k++) stepZone(z, 1, 20, []);
    expect(z.t[0]).toBeLessThan(19.5);
    expect(Math.abs(level() - before)).toBeLessThan(1e-6);
    expect(Math.abs(z.p - p0)).toBeGreaterThan(1e-3);
  });

  it('air from the neighboring room enters ours with its own CO2 level', () => {
    const p = ok(updateOpening(ok(setAnnex(base(), 'side', 1)), 'd2', { openPercent: 100 })), model = buildRoom(voxelize(p, 0.16), p, Infinity, zonesOf(p)), { setup } = model, n = setup.flags.length;
    const macro = new Float32Array(4 * n), { faces } = linkFaces(setup, setup.flags, setup.dust?.zone ?? 0), sup = new Float32Array(2 * (setup.surf.length / SURF_STRIDE));
    for (let k = 0; k < sup.length; k += 2) sup[k] = 500;
    for (let k = 0; k < faces.length; k += 4) macro[4 * faces[k] + faces[k + 1]] = faces[k + 2] ? -0.02 : 0.02; // in through the door
    const out = cpuAirStep(setup, new Float32Array(2 * n), { macro, sup, mean: [0, 0], list: [] });
    expect(out[2 * faces[0]]).toBeGreaterThan(1);
    expect([...setup.flags].filter((f) => (f & 7) === KIND.PORT).every((f) => f & LINK)).toBe(true);
  });
});

describe('house geometry and editing', () => {
  it('outline of the hole: rectangle and L, its area shrinks when moved inwards', () => {
    const one = { x0: 0, x1: 2, z0: 0, z1: 1 }, turn = [{ x0: 0, x1: 1, z0: 0, z1: 3 }, { x0: 1, x1: 3, z0: 0, z1: 1 }];
    expect(unionOutline([one])).toHaveLength(4);
    expect(unionOutline(turn)).toHaveLength(6);
    expect(Math.abs(polygonArea(unionOutline(turn)))).toBeCloseTo(5, 6);
    expect(Math.abs(polygonArea(unionOutline(turn, 0.01)))).toBeLessThan(5);
  });

  it('with a room below the tree stands at ground level and its shade is calculated', () => {
    const p = ok(addObject(ok(setAnnex(base({ hour: 13, month: 7, cloud: 0, outdoorTempC: 35 }), 'below')), 'tree', 'tree')), tree = treeOf(p), stats = shadeStats(p);
    expect(tree?.pos[1]).toBeCloseTo(groundY(p), 9);
    expect(houseBox(p).minX).toBeLessThanOrEqual(0);
    expect(stats?.at.every(Number.isFinite)).toBe(true);
    expect(stats?.shadeGroundC).toBeLessThan(stats?.groundC ?? 0);
    expect(validateProject(p)).toBeNull();
  });

  it('panel: a side room is placed by clicking a wall, undo and redo bring back the whole storey with its stairs', () => {
    const asked: string[] = [], { bridge, placeOpening } = createStore({ onPlace: (kind) => { asked.push(kind); return true; } }), { actions, getState } = bridge, now = () => getState().project;
    actions.addAnnex('side');
    expect(asked).toEqual(['annex']);
    expect(now().annexes).toBeUndefined();
    placeOpening('annex', 2, 1);
    expect(now().annexes?.[0]).toMatchObject({ place: 'side', wall: 2 });
    actions.addAnnex('above');
    expect(now().objects.filter((o) => o.kind === 'stair')).toHaveLength(1);
    actions.undo();
    expect(now().annexes).toHaveLength(1);
    expect(now().objects.some((o) => o.kind === 'stair')).toBe(false);
    actions.undo();
    expect(now().annexes).toBeUndefined();
    expect(now().openings).toHaveLength(0);
    actions.redo();
    actions.redo();
    expect(now().annexes?.map((a) => a.place)).toEqual(['side', 'above']);
  });
});
