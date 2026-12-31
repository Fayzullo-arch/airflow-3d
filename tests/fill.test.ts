import { describe, expect, it } from 'vitest';
import { addHeater, addObject, newProject, updateObject, type Edit } from '../src/project/edits';
import { createStore } from '../src/project/store';
import { fillList, fillState, onlyPeople } from '../src/solver/carry/fill';
import { cpuStats, createState } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { Q } from '../src/solver/lbmProbe';
import { voxelize } from '../src/voxel/voxelizer';
import type { PersonPose, Project } from '../src/contracts';

const dx = 0.08, done = (e: Edit): Project => { if ('error' in e) throw new Error(e.error.code); return e.project; };
const base = () => done(addObject(done(addObject(done(addHeater(newProject(), 'radiator')), 'person', 'person-stand')), 'sofa'));
const person = (p: Project) => p.objects.find((o) => o.kind === 'person') as Project['objects'][number];
const setupOf = (p: Project) => buildRoom(voxelize(p, dx), p).setup;

describe('the calculation goes on when a person moves', () => {
  it('only a difference in people is recognized: moving, posture, adding; not furniture or heaters', () => {
    const p = base(), id = person(p).id, sofa = p.objects.find((o) => o.kind === 'sofa')?.id ?? '';
    expect(onlyPeople(p, done(updateObject(p, id, { pos: [3, 0, 3] })))).toBe(true);
    expect(onlyPeople(p, done(updateObject(p, id, { pose: 'sleep' })))).toBe(true);
    expect(onlyPeople(p, done(addObject(p, 'person', 'person-sit')))).toBe(true);
    expect(onlyPeople(p, done(updateObject(p, sofa, { pos: [2.5, 0, 1.5] })))).toBe(false);
    expect(onlyPeople(p, done(addHeater(p, 'electric')))).toBe(false);
  });

  it('the time step does not depend on people (with a strong heater too)', () => {
    const p = base(), strong = { ...p, heaters: p.heaters.map((h) => ({ ...h, powerW: 6000 })) }, id = person(p).id;
    for (const pose of ['sit', 'sleep'] as PersonPose[]) expect(setupOf(done(updateObject(strong, id, { pose }))).dt).toBe(setupOf(strong).dt);
  });

  it('every changed cell appears once and its source is air in both states', () => {
    const p = base(), a = setupOf(p), b = setupOf(done(updateObject(p, person(p).id, { pos: [3, 0, 3], pose: 'sleep' }))), list = fillList(a.dims, a.flags, b.flags);
    const changed = a.flags.reduce<number[]>((out, f, i) => ((f === 0) !== (b.flags[i] === 0) ? [...out, i] : out), []), seen: number[] = [];
    for (let k = 0; k < list.length; k += 2) {
      const [d, s] = [list[k], list[k + 1]];
      seen.push(d);
      if (b.flags[d] === 0) expect([a.flags[s], b.flags[s]]).toEqual([0, 0]); else expect(s).toBe(d);
    }
    expect(changed.length).toBeGreaterThan(100);
    expect(seen.sort((x, y) => x - y)).toEqual(changed);
    expect(fillList(a.dims, a.flags, a.flags).length).toBe(0);
  });

  it('an opened cell takes the air next to it, dust in a covered cell stays in the balance', () => {
    const p = base(), a = setupOf(p), b = setupOf(done(updateObject(p, person(p).id, { pos: [3, 0, 3] }))), s = createState(a), n = a.flags.length;
    a.flags.forEach((f, i) => { s.t[i] = f === 0 ? 25 : -50; s.c[2 * i] = f === 0 ? 7 : 0; s.acc[4 * i] = f === 0 ? 1 : 0; for (let q = 0; q < Q; q++) s.h[q * n + i] = f === 0 ? 1e-3 / Q : 0.5; });
    s.macro.fill(-1);
    const before = cpuStats(a, s, [-100, 200], 10), list = fillList(a.dims, a.flags, b.flags);
    fillState({ h: s.h, t: s.t, macro: s.macro, dust: s.c }, list);
    const now = cpuStats(b, s, [-100, 200], 10);
    expect([now.minT, now.maxT]).toEqual([25, 25]);
    expect(now.dust.sum[0]).toBeCloseTo(7 * now.count, 3);
    expect(now.dust.dep).toBe(before.dust.dep);
    for (let k = 0; k < list.length; k += 2) {
      const d = list[k];
      expect(s.macro[4 * d + 3]).toBe(0);
      if (b.flags[d] === 0) expect(Array.from({ length: Q }, (_, q) => s.h[q * n + d]).reduce((x, y) => x + y, 0)).toBeCloseTo(1e-3, 6);
    }
  });

  it('a new project is marked once', () => {
    const store = createStore(), { actions } = store.bridge;
    expect(store.renewed()).toBe(false);
    actions.addObject('person', 'person-stand');
    expect(store.renewed()).toBe(false);
    actions.newProject();
    expect([store.renewed(), store.renewed()]).toEqual([true, false]);
  });
});
