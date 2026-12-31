import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { annexPlans, canAttach, groundY, storeyM } from '../src/annex/plan';
import { holesOf, stepsOf } from '../src/annex/stairs';
import type { Project } from '../src/contracts';
import { boxesOverlap, validateProject } from '../src/geometry/objects';
import { polygonArea, shapeToPoints, wallsOf } from '../src/geometry/shape';
import { wallCracks } from '../src/leaks/cracks';
import { addHeater, addObject, changeAnnex, newProject, refit, removeSelection, setAnnex, setShapeKind, updateObject, updateOpening, type Edit } from '../src/project/edits';
import { parseProject, serialize } from '../src/project/io';
import { ventFlow, ventNet } from '../src/solver/fans/vent';
import { buildRoom } from '../src/solver/core/room';
import { AUX, CELL, voxelize } from '../src/voxel/voxelizer';
import { stepGas, type Gas } from '../src/zones/gas';
import { stepZone, zonesOf, type Tie } from '../src/zones/zone';

const ok = (e: Edit): Project => { if ('error' in e) throw new Error(e.error.code); return e.project; };
const base = (): Project => { const p = newProject('rect'); return { ...p, env: { ...p.env, windSpeed: 0, outdoorTempC: 0, indoorStartC: 20 } }; };
const open = (p: Project, percent = 100): Project => ok(updateOpening(p, p.openings[p.openings.length - 1].id, { openPercent: percent }));

describe('neighboring room', () => {
  it('side room: mirrored copy, equal area, a door is added to the shared wall and removed with the room', () => {
    for (const kind of ['rect', 'L', 'T', 'octagon'] as const) {
      const p = { ...newProject(kind) }, walls = wallsOf(shapeToPoints(p.room.shape));
      walls.forEach((w) => {
        const made = setAnnex(p, 'side', w.index);
        if (!canAttach(walls, w.index)) return expect('error' in made && made.error.code).toBe('annexNoRoom');
        const next = ok(made), [plan] = annexPlans(next), pts = shapeToPoints(plan.room.room.shape), shared = plan.walls[plan.shared];
        expect(validateProject(next)).toBeNull();
        expect(polygonArea(pts)).toBeCloseTo(polygonArea(shapeToPoints(p.room.shape)), 6);
        expect(shared.length).toBeCloseTo(w.length, 6);
        expect(shared.n[0] * w.n[0] + shared.n[1] * w.n[1]).toBeCloseTo(-1, 6);
        expect((shared.a[0] - w.a[0]) * w.n[0] + (shared.a[1] - w.a[1]) * w.n[1]).toBeCloseTo(-p.room.wallThickness, 6);
        expect(next.openings.filter((o) => o.wall === w.index)).toHaveLength(1);
        expect(wallCracks(next).some((c) => c.wall === w.index)).toBe(false);
        expect(ok(removeSelection(next, { type: 'annex', id: plan.annex.id }))).toEqual(refit(p));
      });
    }
  });

  it('an old file opens, a new one is saved and read back; one side room and one storey', () => {
    const p = base();
    expect(parseProject(serialize(p))).toEqual(p);
    let next = ok(setAnnex(ok(setAnnex(p, 'side', 0)), 'above'));
    expect(parseProject(serialize(next))).toEqual(next);
    next = ok(setAnnex(next, 'below'));
    expect(next.annexes?.map((a) => a.place)).toEqual(['side', 'below']);
    expect(next.objects.filter((o) => o.kind === 'stair')).toHaveLength(1);
    expect(groundY(next)).toBeCloseTo(-storeyM(next), 9);
    const moved = ok(changeAnnex(next, next.annexes?.[0].id ?? '', { wall: 2, windows: 9, windowPercent: 40 }));
    expect(moved.annexes?.find((a) => a.place === 'side')).toMatchObject({ wall: 2, windows: 4, windowPercent: 40 });
    expect(moved.openings.filter((o) => o.wall === 0)).toHaveLength(0);
    expect(ok(setShapeKind(moved, 'L')).annexes).toHaveLength(2);
  });

  it('stairs: three kinds do not collide with furniture, the hole is above the stairs, the steps reach the storey; deleting them removes the storey too', () => {
    const wide = refit({ ...base(), room: { ...base().room, shape: { kind: 'rect', w: 8, d: 6 } } }), p = ok(addObject(ok(addObject(wide, 'bed')), 'wardrobe')), next = ok(setAnnex(p, 'above')), stair = next.objects.find((o) => o.kind === 'stair');
    if (!stair) throw new Error('no stairs');
    for (const kind of ['straight', 'turn', 'spiral'] as const) for (const flip of [false, true]) {
      const made = ok(updateObject(next, stair.id, { stair: kind, flip })), o = made.objects.find((q) => q.id === stair.id);
      if (!o) throw new Error('no stairs');
      expect(o.stair).toBe(kind);
      expect(validateProject(made)).toBeNull();
      const holes = holesOf(made), rise = storeyM(made), steps = stepsOf(o, rise);
      expect(steps[steps.length - 1].at[1] + steps[0].size[1]).toBeCloseTo(rise, 6);
      expect(holes.every((h, i) => holes.every((q, k) => i === k || !boxesOverlap({ min: [h.min[0], 0, h.min[2]], max: [h.max[0], 1, h.max[2]] }, { min: [q.min[0], 0, q.min[2]], max: [q.max[0], 1, q.max[2]] })))).toBe(true);
      const grid = voxelize(made, 0.08), cells = [...grid.types].filter((t, c) => t === CELL.PORT && grid.aux[c] & AUX.CEILING).length, area = holes.reduce((s, h) => s + (h.max[0] - h.min[0]) * (h.max[2] - h.min[2]), 0);
      expect(cells * 0.0064).toBeGreaterThan(area * 0.8);
      expect(cells * 0.0064).toBeLessThan(area * 1.2);
      expect(area).toBeGreaterThan(1.2);
    }
    expect(ok(removeSelection(next, { type: 'object', id: stair.id })).annexes).toBeUndefined();
    const under = ok(setAnnex(p, 'below')), grid = voxelize(under, 0.08);
    expect([...grid.types].some((t, c) => t === CELL.PORT && (grid.aux[c] & AUX.FLOOR) > 0)).toBe(true);
  });

  it('faces in the calculation: link ports are not part of ACH, the neighboring room temperature is behind the shared wall', () => {
    const p = ok(setAnnex(ok(setAnnex(base(), 'side', 0)), 'above')), zones = zonesOf(p), grid = voxelize(p, 0.16), model = buildRoom(grid, p, Infinity, zones);
    const ports = [...model.setup.flags].filter((f) => (f & 7) === 2);
    expect(ports.length).toBeGreaterThan(0);
    expect(ports.every((f) => (f & 15) === 10)).toBe(true);
    expect(model.outside).toBe(false);
    zones[0].t[0] = 5; zones[0].t[1] = 7; zones[1].t[0] = 11;
    const surf = model.surfaces([]), at = (s: number, k: number) => surf[s * 16 + k], zone0 = model.setup.dust?.zone ?? 0;
    expect([at(zone0, 0), at(zone0 + 1, 0), at(zone0 + 2, 0), at(zone0 + 3, 15)]).toEqual([5, 7, 11, 11]);
    expect(at(zone0 - 4, 15)).toBeCloseTo(6, 5);
  });

  it('network: when the neighboring room\'s window is opened air also flows under the closed door, mass is conserved', () => {
    let p = ok(addObject(base(), 'vent')); // draft to the attic
    p = open(ok(setAnnex(p, 'side', 0)), 0);
    const flowOf = (q: Project) => { const net = ventNet(q, 4); return { net, flow: ventFlow(net, 20) }; };
    const shut = flowOf(p), wide = flowOf(ok(changeAnnex(p, p.annexes?.[0].id ?? '', { windowPercent: 100 }))), sum = (f: typeof shut) => [...f.flow.ducts, ...f.flow.gaps, ...f.flow.leaks].reduce((a, b) => a + b, 0);
    expect(sum(shut)).toBeCloseTo(0, 6);
    expect(sum(wide)).toBeCloseTo(0, 6);
    expect(wide.flow.gaps[0]).toBeGreaterThan(shut.flow.gaps[0]);
    expect(shut.flow.gaps[0]).toBeGreaterThan(0);
  });
});

describe('neighboring room balance', () => {
  const { rhoCp } = physics.air;
  const side = (): Project => ok(setAnnex(ok(addHeater(base(), 'radiator')), 'side', 0));

  it('energy: heater power = stored heat + losses to the outer wall, window, gaps and our room', () => {
    const p = side(), [z] = zonesOf(p), dt = 1, room = 15;
    stepZone(z, 1e-6, room, []);
    const before = z.storedJ;
    let out = 0, given = 0;
    for (let k = 0; k < 3600; k++) {
      const t = [...z.t], skins = z.skins.map((s) => s.wall.k[2] * (s.t[2] - (s.room ? room : s.wall.tOut)) * s.area).reduce((a, b) => a + b, 0), ties: Tie[] = [{ layer: 0, inn: 0.02, out: 0, t: 0, dust: [0, 0] }, { layer: 1, inn: 0, out: 0.02, t: 18, dust: [0, 0] }];
      stepZone(z, dt, room, ties);
      out += (skins + rhoCp * 0.02 * (t[0] - 18) + rhoCp * z.outdoorM3s * ((t[0] + t[1]) / 2 - z.tOut)) * dt;
      given += z.heaterW * dt + z.sunW * dt;
    }
    expect(given).toBeGreaterThan(1e5);
    expect(Math.abs(z.storedJ - before - (given - out)) / given).toBeLessThan(0.03);
    expect(z.t[1]).toBeGreaterThan(z.t[0]);
  });

  it('pressure: the net flow goes to zero, in an airtight room the pressure answers in the opposite direction', () => {
    const p = side(), [z] = zonesOf(p), gain = physics.lbm.portCd * z.openM2 / physics.zone.press.uMin; // door: L = G (p - p0)
    let net = 0;
    for (let k = 0; k < 400; k++) { net = gain * (z.p - 0.02) * 0.5; stepZone(z, 0.5, 20, [{ layer: 0, inn: Math.max(0, net), out: Math.max(0, -net), t: 20, dust: [0, 0] }]); }
    expect(Math.abs(net)).toBeLessThan(0.01);
    expect(z.p).toBeCloseTo(0.02, 2);
  });

  it('CO2 and age of air: mixed room, steady value by shares', () => {
    const g: Gas = { co2: 0, age: 0 };
    for (let k = 0; k < 2000; k++) stepGas(g, { outM3h: 100, outdoorM3h: 50 }, 50, { co2: 900, age: 1200 }, 60);
    expect(g.co2).toBeCloseTo(600, 3);
    expect(g.age).toBeCloseTo((100 * 1200) / 150 + (50 / 150) * 3600, 0);
  });

  it('a neighboring room with an open window cools down and the flow goes both ways', () => {
    const p = ok(setAnnex(base(), 'side', 0)), shut = zonesOf(p)[0], wide = zonesOf(ok(changeAnnex(p, p.annexes?.[0].id ?? '', { windowPercent: 100 })))[0];
    for (let k = 0; k < 600; k++) { stepZone(shut, 1, 20, []); stepZone(wide, 1, 20, []); }
    expect(wide.t[0]).toBeLessThan(shut.t[0] - 3);
    expect(wide.outdoorM3s * 3600).toBeGreaterThan(100);
  });
});
