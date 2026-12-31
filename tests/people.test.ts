import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import physics from '../config/physics.json';
import { LIMITS, type Project, type SceneObject, type Vec3 } from '../src/contracts';
import { bodyCells, peopleCells } from '../src/air/cells';
import { validateProject } from '../src/geometry/objects';
import { withKitchen } from '../src/kitchen/layout';
import { headTop, isPerson, poseSize } from '../src/people/body';
import { seatsOf } from '../src/people/seats';
import { addObject, newProject, removeSelection, updateObject, type Edit } from '../src/project/edits';
import { reportCsv } from '../src/project/io';
import { createStore } from '../src/project/store';
import { AUX, CELL, voxelize } from '../src/voxel/voxelizer';

const ok = (edit: Edit): Project => { if ('error' in edit) throw new Error(edit.error.code); expect(validateProject(edit.project)).toBeNull(); return edit.project; };
const room = (): Project => { const p = newProject(); return { ...p, room: { ...p.room, shape: { kind: 'rect', w: 5, d: 5 } }, openings: [], heaters: [], objects: [] }; };
const person = (p: Project): SceneObject => { const o = p.objects.find(isPerson); if (!o) throw new Error('no person'); return o; };
const add = (p: Project, pose: string) => ok(addObject(p, 'person', `person-${pose}`));

describe('people', () => {
  it('without furniture: placed in a free spot, the posture changes, no more than the limit are added', () => {
    let p = add(room(), 'stand');
    expect(person(p)).toMatchObject({ pose: 'stand', size: poseSize('stand') });
    expect(person(p).attachTo).toBeUndefined();
    p = ok(updateObject(p, person(p).id, { pose: 'sleep' }));
    expect(person(p)).toMatchObject({ pose: 'sleep', size: poseSize('sleep') });
    for (let k = 1; k < LIMITS.people; k++) p = add(p, 'stand');
    expect(p.objects.filter(isPerson)).toHaveLength(LIMITS.people);
    expect('error' in addObject(p, 'person', 'person-stand')).toBe(true);
  });

  it('a sitting person goes to the sofa, a sleeping one to the bed; the second one next to them; they move with the furniture', () => {
    let p = add(add(ok(addObject(room(), 'sofa', 'sofa')), 'sit'), 'sit');
    const sofa = p.objects[0], [a, b] = p.objects.filter(isPerson);
    expect([a.attachTo, a.seat, b.attachTo, b.seat]).toEqual([sofa.id, 0, sofa.id, 1]);
    const shift = sofa.pos[2] > 2.5 ? -0.4 : 0.4;
    p = ok(updateObject(p, sofa.id, { pos: [sofa.pos[0], 0, sofa.pos[2] + shift] as Vec3 }));
    expect(p.objects.filter(isPerson)[0].pos[2]).toBeCloseTo(a.pos[2] + shift, 2);
    p = ok(removeSelection(p, { type: 'object', id: sofa.id }));
    expect(p.objects.filter(isPerson).every((o) => o.attachTo === undefined && o.pos[1] === 0)).toBe(true);
    const bed = add(ok(addObject(room(), 'bed')), 'sleep');
    expect(person(bed)).toMatchObject({ attachTo: bed.objects[0].id });
    expect(person(bed).pos[1]).toBeGreaterThan(0.3);
  });

  it('when dragged: sits down close to a place, stands up away from it; sitting on furniture is not a collision', () => {
    let p = ok(addObject(add(room(), 'sit'), 'sofa', 'sofa'));
    const sofa = p.objects[1], seat = seatsOf(sofa)[0], id = person(p).id;
    p = ok(updateObject(p, id, { pos: [seat.pos[0] + 0.3, 0, seat.pos[2] + 0.2] }));
    expect(person(p)).toMatchObject({ attachTo: sofa.id, seat: 0, pos: seat.pos, rotY: seat.rotY });
    const far = sofa.pos[2] > 2.5 ? 0.6 : 4.4;
    p = ok(updateObject(p, id, { pos: [sofa.pos[0], 0, far] }));
    expect(person(p).attachTo).toBeUndefined();
  });

  it('body heat, voxel cells, breathing and source cells', () => {
    for (const pose of ['stand', 'sit', 'sleep'] as const) {
      const p = add(room(), pose), warm = withKitchen(p).heaters, g = voxelize(p, 0.08), empty = voxelize(room(), 0.08), [cells] = peopleCells(g, p), onBody = bodyCells(p), top = headTop(person(p))[1];
      expect(warm).toHaveLength(1);
      expect(warm[0].powerW).toBe(physics.airq.person.heatW[pose]);
      expect(g.types.some((type) => type === CELL.HEATER)).toBe(true);
      expect([...g.types].filter((type, i) => onBody(type, g.aux[i] & AUX.INDEX)).length).toBe([...g.types].filter((type, i) => type !== empty.types[i]).length);
      expect(cells.source.length).toBeGreaterThan(4);
      expect(cells.breath.length).toBeGreaterThan(20);
      expect(cells.breath.length).toBeLessThanOrEqual(physics.airq.person.samples);
      for (const i of [...cells.source, ...cells.breath]) expect(g.types[i]).toBe(CELL.FLUID);
      expect(cells.breath.some((i) => cells.source.includes(i))).toBe(false);
      const highest = Math.max(...cells.breath.map((i) => (Math.floor(i / g.meta.nx) % g.meta.ny + 0.5) * 0.08 + g.meta.origin[1]));
      expect(highest).toBeLessThan(top + (pose === 'sleep' ? 0.3 : 0.1));
    }
  });

  it('adding a person turns on the unhealthy air layer; the report has CO2 and oxygen rows', () => {
    const store = createStore(), state = store.bridge.getState;
    expect(state().display.air).toBe(false);
    store.bridge.actions.addObject('person', 'person-stand');
    expect(state().display.air).toBe(true);
    const id = person(state().project).id;
    store.setStats({ air: { co2Pct: 0, co2MaxPpm: 900, co2MeanPpm: 800, o2MinPct: 20.8, stalePct: 0, ageMaxMin: 30, ageMeanMin: 20, dustPct: 0, dustMax: 28, badPct: 0, people: [{ id, co2Ppm: 850, o2Pct: 20.9, ageMin: 25, pm25: 28, level: 0 }] } });
    const csv = reportCsv(state());
    expect(csv).toContain('20,80;%');
    expect(csv).toContain('850;ppm');
    expect(editor.air.badge.tones).toHaveLength(3);
  });
});
