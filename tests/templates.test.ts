import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import type { ObjectKind, Project, SceneObject } from '../src/contracts';
import { catalog } from '../src/catalog';
import { boxOf, boxesOverlap, hasCollision, validateProject } from '../src/geometry/objects';
import { shapeToPoints, wallsOf } from '../src/geometry/shape';
import { uz } from '../src/i18n/uz';
import { seatsOf } from '../src/people/seats';
import { objectParts, partBox } from '../src/placement/parts';
import { facing, nearestWall } from '../src/placement/snap';
import { addObject, newProject, refit, updateObject, type Edit } from '../src/project/edits';
import { parseProject, serialize } from '../src/project/io';
import { createStore } from '../src/project/store';
import { buildRoom } from '../src/solver/core/room';
import { startState, TEMPLATES, templateProject } from '../src/templates/build';
import { CELL, voxelize } from '../src/voxel/voxelizer';

const ok = (edit: Edit): Project => { if ('error' in edit) throw new Error(edit.error.code); expect(validateProject(edit.project)).toBeNull(); return edit.project; };
const base = (): Project => ({ ...newProject(), openings: [], heaters: [], objects: [] });
const last = <T>(list: T[]): T => list[list.length - 1];
const NEW: ObjectKind[] = ['chair', 'armchair', 'dresser', 'plant'];

describe('furnished rooms', () => {
  it.each(TEMPLATES)('%s: valid, unchanged by fitting it again, reads back from a file', (kind) => {
    const p = templateProject(kind), ids = [...p.openings, ...p.heaters, ...p.objects].map((o) => o.id);
    expect(validateProject(p)).toBeNull();
    expect(new Set(ids).size).toBe(ids.length);
    expect(refit(p)).toEqual(p);
    expect(parseProject(serialize(p))).toEqual(JSON.parse(JSON.stringify(p)));
    for (const o of p.objects) expect(boxOf(o).max[1]).toBeLessThanOrEqual(p.room.height + 1e-6);
    expect(p.openings.map((o) => o.kind).sort()).toEqual(kind === 'corridor' ? ['door', 'door', 'door', 'door', 'door'] : ['door', 'window']);
  });
  it.each(TEMPLATES)('%s: the heater works, door and window are free in front, objects with their back to a wall are at a wall', (kind) => {
    const p = templateProject(kind), walls = wallsOf(shapeToPoints(p.room.shape)), room = buildRoom(voxelize(p, 0.08), p), at = p.heaters.findIndex((h) => h.kind === 'radiator');
    expect(room.heaters[at].faces).toBeGreaterThan(20);
    for (const door of p.openings.filter((o) => o.kind === 'door')) {
      const wall = walls[door.wall], mid = door.offset + door.width / 2, x = wall.a[0] + wall.t[0] * mid + wall.n[0] * 0.4, z = wall.a[1] + wall.t[1] * mid + wall.n[1] * 0.4;
      const free = { min: [x - 0.35, 0.1, z - 0.35] as [number, number, number], max: [x + 0.35, 1.9, z + 0.35] as [number, number, number] };
      expect([...p.objects.filter((o) => o.kind !== 'carpet'), ...p.heaters.filter((h) => h.kind !== 'lamp')].filter((o) => boxesOverlap(boxOf(o), free))).toEqual([]);
    }
    for (const o of p.objects.filter((q) => ['dresser', 'wardrobe', 'bed', 'nightstand', 'sofa'].includes(q.kind))) {
      const near = nearestWall(walls, o.pos[0], o.pos[2]), box = boxOf(o);
      expect(near).not.toBeNull();
      const w = near ?? walls[0], gap = Math.min(...[box.min[0], box.max[0]].flatMap((x) => [box.min[2], box.max[2]].map((z) => (x - w.a[0]) * w.n[0] + (z - w.a[1]) * w.n[1])));
      expect(gap).toBeLessThan(0.02);
    }
  });
  it('store: a template opens, one Undo brings the old room back, the calculation starts from zero', () => {
    const store = createStore(), { actions, getState } = store.bridge;
    actions.newProject('octagon');
    expect(store.renewed()).toBe(true);
    const before = getState().project;
    for (const kind of TEMPLATES) {
      actions.openTemplate(kind);
      expect(getState().notice).toBeNull();
      expect(getState().project).toEqual(templateProject(kind));
      expect(getState().selection).toEqual({ type: 'none' });
      expect(store.renewed()).toBe(true);
      actions.undo();
      expect(getState().project).toEqual(before);
    }
  });
  it('the app opens with the living room, the clouds, particles, comfort zones and both opening groups on', () => {
    const data = new Map<string, string>(), storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    const store = createStore({ storage, start: startState() }), first = store.bridge.getState();
    expect(first.project).toEqual(templateProject('living'));
    expect([first.selection, first.layers, first.canUndo]).toEqual([{ type: 'openings', kind: 'all' }, { temperature: true, velocity: true, dust: false }, false]);
    expect(first.display).toMatchObject({ scalar: 'iso', flow: 'particles', isoHot: true, isoCold: true, comfort: true, air: false, deposit: 'off' });
    expect([store.autosave(), store.restore()]).toEqual([false, false]);
    store.bridge.actions.openTemplate('kitchen');
    expect(store.autosave()).toBe(true);
    const again = createStore({ storage, start: startState() });
    expect(again.restore()).toBe(true);
    expect(again.bridge.getState()).toMatchObject({ project: templateProject('kitchen'), selection: { type: 'openings', kind: 'all' }, layers: { velocity: true }, display: { comfort: true } });
  });
  it('every template and object has a text and a size', () => {
    for (const kind of ['empty', ...TEMPLATES]) for (const key of [`template.${kind}`, `template.text.${kind}`]) expect(uz[key as keyof typeof uz]).toBeTruthy();
    for (const kind of NEW) expect(catalog.find((c) => c.kind === kind)?.size).toEqual(editor.objects[kind as 'chair']);
  });
});

describe('new furniture', () => {
  it('chairs place themselves around the table and go partly under it; a chair cannot cross the table', () => {
    let p = ok(addObject(base(), 'table', 'table-dining'));
    const table = p.objects[0], points = shapeToPoints(p.room.shape);
    for (let k = 0; k < 6; k++) p = ok(addObject(p, 'chair', 'chair'));
    const chairs = p.objects.filter((o) => o.kind === 'chair'), faces = (o: SceneObject) => [Math.sin((o.rotY * Math.PI) / 180), Math.cos((o.rotY * Math.PI) / 180)];
    expect(chairs).toHaveLength(6);
    for (const c of chairs) {
      expect(boxesOverlap(boxOf(c), boxOf(table))).toBe(true);
      const [fx, fz] = faces(c);
      expect(fx * (table.pos[0] - c.pos[0]) + fz * (table.pos[2] - c.pos[2])).toBeGreaterThan(0);
    }
    const inside = { ...chairs[0], pos: [...table.pos] as [number, number, number] };
    expect(hasCollision({ ...p, objects: [table, inside] }, points)).toBe(true);
    expect(hasCollision({ ...p, objects: [table, { ...table, id: 'x' }] }, points)).toBe(true);
  });
  it('a person sits on a chair and an armchair, their place is above the seat', () => {
    for (const kind of ['chair', 'armchair'] as const) {
      let p = ok(addObject(base(), kind, kind));
      const host = last(p.objects);
      expect(seatsOf(host).map((s) => s.pose)).toEqual(['sit']);
      p = ok(addObject(p, 'person', 'person-sit'));
      const person = last(p.objects);
      expect([person.attachTo, person.rotY]).toEqual([host.id, host.rotY]);
      expect(Math.abs(person.pos[1])).toBeLessThan(0.03);
    }
  });
  it('the dresser snaps to a wall with its back, when dragged too', () => {
    let p = ok(addObject(base(), 'dresser', 'dresser'));
    const walls = wallsOf(shapeToPoints(p.room.shape));
    for (const [x, z] of [[2, 0.5], [3.6, 2.5], [2, 4.6], [0.3, 2.5]]) {
      p = ok(updateObject(p, last(p.objects).id, { pos: [x, 0, z] }));
      const o = last(p.objects), wall = nearestWall(walls, x, z);
      expect(o.rotY).toBe(wall && facing(wall));
      const box = boxOf(o);
      expect(Math.min(box.min[0], box.min[2], 4 - box.max[0], 5 - box.max[2])).toBeLessThan(0.011);
    }
  });
  it('its parts stay inside the box and are obstacles in the grid; the space under the chair, in front of the mirror and the leaves are open to air', () => {
    for (const id of ['chair', 'armchair', 'dresser', 'plant', 'table-coffee', 'table-dining']) {
      const item = catalog.find((c) => c.id === id), p = ok(addObject(base(), item?.kind as ObjectKind, id)), o = last(p.objects), box = boxOf(o);
      for (const part of objectParts(o) ?? []) {
        const b = partBox(o, part);
        for (const i of [0, 1, 2]) { expect(b.min[i]).toBeGreaterThanOrEqual(box.min[i] - 1e-6); expect(b.max[i]).toBeLessThanOrEqual(box.max[i] + 1e-6); expect(b.max[i]).toBeGreaterThan(b.min[i]); }
      }
      for (const dx of [0.08, 0.04]) {
        const cells = voxelize(p, dx).meta.counts[CELL.SOLID] - voxelize(base(), dx).meta.counts[CELL.SOLID], whole = (o.size[0] * o.size[1] * o.size[2]) / dx ** 3;
        expect(cells).toBeGreaterThan(5);
        expect(cells).toBeLessThan(whole * (id === 'armchair' ? 0.95 : 0.75));
      }
    }
  });
});
