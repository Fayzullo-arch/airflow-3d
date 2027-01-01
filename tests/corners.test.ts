import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import { airVolume, annexPlans } from '../src/annex/plan';
import type { Project, RoomShape, TemplateKind } from '../src/contracts';
import { setCorners } from '../src/corners/fit';
import { cornerPlan } from '../src/corners/plan';
import { validateProject } from '../src/geometry/objects';
import { ceilingOf, defaultShape, fitCorners, outlineOf, pointInPolygon, polygonArea, roomCorners, roomWalls, shapeToPoints } from '../src/geometry/shape';
import { wallCracks } from '../src/leaks/cracks';
import { addHeater, addObject, addOpening, newProject, setAnnex, updateOpening, type Edit } from '../src/project/edits';
import { createStore } from '../src/project/store';
import { templateProject } from '../src/templates/build';
import { voxelize } from '../src/voxel/voxelizer';

const of = (shape: RoomShape, corners?: number[]): Project => { const p = newProject(); return { ...p, room: { ...p.room, shape, corners } }; };
const done = (e: Edit): Project => { if ('error' in e) throw new Error(e.error.code); return e.project; };
const radii = (p: Project) => roomCorners(p.room).map((c) => c.r);
const all = (p: Project, r: number): Project => setCorners(p, roomCorners(p.room).map(() => r));

describe('rounded room corners', () => {
  it('the area loses (4 - pi) r2 / 4 in an outer corner and gains it in an inner one', () => {
    const cut = (1 - Math.PI / 4) * 0.5 ** 2, rect = of({ kind: 'rect', w: 4, d: 5 }, [0.5, 0.5, 0.5, 0.5]);
    expect(polygonArea(outlineOf(rect.room))).toBeCloseTo(20 - 4 * cut, 2);
    const l = of({ kind: 'L', w: 5, d: 5, cutW: 2, cutD: 2 }, [0, 0, 0, 0, 0.5, 0]), inner = roomCorners(l.room)[4];
    expect(inner.bend).toBe(-1);
    expect(polygonArea(outlineOf(l.room))).toBeCloseTo(21 + cut, 2);
    const o = of(defaultShape('octagon', 4, 4), new Array<number>(8).fill(0.5));
    expect(roomCorners(o.room)[0].trim).toBeCloseTo(0.5 * Math.tan(Math.PI / 8), 6);
  });

  it('the arc touches both walls, its normals look into the room, the wall length is the real one', () => {
    const { room } = of({ kind: 'T', w: 6, d: 5, barD: 2.5, stemW: 3 }, new Array<number>(8).fill(0.4)), base = shapeToPoints(room.shape), line = outlineOf(room);
    roomCorners(room).forEach((c, i) => {
      const walls = roomWalls(room), prev = walls[(i + 7) % 8], a = c.arc[0], b = c.arc[c.arc.length - 1];
      expect(Math.hypot(a[0] - prev.a[0] - prev.t[0] * prev.to, a[1] - prev.a[1] - prev.t[1] * prev.to)).toBeLessThan(1e-9);
      expect(Math.hypot(b[0] - walls[i].a[0] - walls[i].t[0] * walls[i].from, b[1] - walls[i].a[1] - walls[i].t[1] * walls[i].from)).toBeLessThan(1e-9);
      c.arc.forEach(([x, z], k) => expect(pointInPolygon(x + c.normals[k][0] * 0.05, z + c.normals[k][1] * 0.05, line)).toBe(true));
    });
    const perimeter = line.reduce((sum, p, i) => { const q = line[(i + 1) % line.length]; return sum + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
    expect(roomWalls(room).reduce((sum, w) => sum + w.run, 0)).toBeCloseTo(perimeter, 1);
    expect(base).toHaveLength(8);
  });

  it('radii that do not fit are reduced, a sharp room keeps its old form', () => {
    expect(fitCorners(of({ kind: 'rect', w: 2, d: 3 }, [1.5, 1.5, 1.5, 1.5]).room).corners).toEqual([1, 1, 1, 1]);
    expect('corners' in fitCorners(of({ kind: 'rect', w: 2, d: 3 }, [0, 0, 0, 0]).room)).toBe(false);
    expect(validateProject(of({ kind: 'rect', w: 2, d: 3 }, [1.5, 0, 0, 1.5]))?.code).toBe('shapeInvalid');
    const p = newProject();
    expect(outlineOf(p.room)).toEqual(shapeToPoints(p.room.shape));
  });

  it('the grid follows the arc: the volume agrees with the outline', () => {
    for (const shape of [{ kind: 'rect', w: 4, d: 5 }, { kind: 'L', w: 5, d: 5, cutW: 2, cutD: 2 }] as RoomShape[]) {
      const p = all(of(shape), 0.8), { meta } = voxelize(p, 0.04);
      expect(meta.cells * 0.04 ** 3 / airVolume(p.room).volumeM3).toBeCloseTo(1, 1);
      expect(Math.abs(meta.cells * 0.04 ** 3 / airVolume(p.room).volumeM3 - 1)).toBeLessThan(0.012);
      expect(meta.cells).not.toBe(voxelize(of(shape), 0.04).meta.cells);
    }
  });

  it('openings stay on the straight part: they limit the radius and cannot be moved into the arc', () => {
    let p = done(addOpening(of({ kind: 'rect', w: 4, d: 5 }), 'window'));
    const { id, wall } = p.openings[0];
    p = done(updateOpening(p, id, { offset: 0.3 }));
    const r = all(p, 0.6), near = radii(r);
    expect(near[wall]).toBeCloseTo(0.3, 6);
    expect(near.filter((v) => v === 0.6)).toHaveLength(3);
    expect(done(updateOpening(r, id, { offset: 0 })).openings[0].offset).toBeCloseTo(0.3, 6);
    expect(validateProject(r)).toBeNull();
    const far = done(updateOpening(r, id, { offset: 99 })), w = roomWalls(far.room)[wall], o = far.openings[0];
    expect(o.offset + o.width).toBeLessThanOrEqual(w.to + 1e-6);
  });

  it('furniture is moved out of the corner, along the wall it stands against', () => {
    const base = of({ kind: 'rect', w: 4, d: 5 }), [w, h, d] = [0.8, 2, 0.4];
    const wardrobe = { id: 'o1', kind: 'wardrobe' as const, pos: [w / 2, 0, d / 2 + 0.05] as [number, number, number], rotY: 0 as const, size: [w, h, d] as [number, number, number] };
    const loose = { ...wardrobe, id: 'o2', kind: 'box' as const, pos: [3.8, 0, 4.8] as [number, number, number], size: [0.3, 0.3, 0.3] as [number, number, number] };
    const p = all({ ...base, objects: [{ ...wardrobe, pos: [w / 2 + 0.02, 0, d / 2 + 0.02] }, loose] }, 0.5);
    expect(radii(p)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(validateProject(p)).toBeNull();
    expect(p.objects[1].pos[0]).toBeLessThan(3.8);
    expect(p.objects[1].pos[0] - 3.8).toBeCloseTo(p.objects[1].pos[2] - 4.8, 6);
  });

  it('templates, a kitchen corner, neighboring rooms and a tray ceiling stay valid', () => {
    for (const kind of ['living', 'bedroom', 'kitchen'] as TemplateKind[]) for (const r of [0.2, 0.5, 1]) {
      const p = all(templateProject(kind), r);
      expect(validateProject(p), `${kind} ${r}`).toBeNull();
      expect(Math.max(...radii(p)), `${kind} ${r}`).toBeCloseTo(kind === 'kitchen' ? Math.min(r, 0.85) : r, 6);
    }
    const house = done(setAnnex(done(setAnnex(all(of({ kind: 'rect', w: 5, d: 6 }), 0.6), 'above')), 'side')), plans = annexPlans(house);
    expect(validateProject(house)).toBeNull();
    expect(polygonArea(outlineOf(plans.find((q) => q.annex.place === 'above')?.room.room ?? house.room))).toBeCloseTo(polygonArea(outlineOf(house.room)), 9);
    expect(polygonArea(outlineOf(plans.find((q) => q.annex.place === 'side')?.room.room ?? house.room))).toBeCloseTo(30, 9);
    const base = of({ kind: 'rect', w: 4, d: 5 }), tray = all({ ...base, room: { ...base.room, height: 2.6, ceiling: { kind: 'tray', rise: 0.2, inset: 0.3 } } }, 0.5);
    expect(radii(tray)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(polygonArea(ceilingOf(tray.room).inset ?? [])).toBeCloseTo(3.4 * 4.4 - (4 - Math.PI) * 0.2 ** 2, 2);
  });

  it('heaters along the walls, baseboards, cracks and wall furniture stay off the arcs', () => {
    let p = all(of({ kind: 'rect', w: 4, d: 5 }), 0.7);
    for (const kind of ['radiator', 'ac', 'tv'] as const) p = done(addHeater(p, kind));
    p = done(addHeater(p, 'radiator', editor.baseboard.catalogId));
    p = done(addObject(p, 'dresser'));
    p = { ...p, room: { ...p.room, wallThickness: 0.12 } };
    expect(validateProject(p)).toBeNull();
    const walls = roomWalls(p.room);
    wallCracks(p).forEach((c) => c.pts.forEach(([s]) => { expect(s).toBeGreaterThan(walls[c.wall].from); expect(s).toBeLessThan(walls[c.wall].to); }));
  });

  it('the store sets one or all radii, undo returns the furniture too, saving keeps the radii', () => {
    const data = new Map<string, string>(), storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    const store = createStore({ storage }), { actions, getState } = store.bridge;
    actions.openTemplate('living');
    const before = JSON.stringify(getState().project);
    actions.updateRoom({ corners: [0.4, 0.4, 0.4, 0.4] });
    expect(getState().project.room.corners).toHaveLength(4);
    expect(getState().areaM2).toBeLessThan(JSON.parse(before).room.shape.w * JSON.parse(before).room.shape.d);
    expect(store.autosave()).toBe(true);
    const again = createStore({ storage });
    expect(again.restore()).toBe(true);
    expect(again.bridge.getState().project).toEqual(getState().project);
    actions.updateRoom({ height: 2.7 });
    expect(getState().project.room.corners).toHaveLength(4);
    actions.undo(); actions.undo();
    expect(JSON.stringify(getState().project)).toBe(before);
    actions.updateRoom({ corners: [0.4, 0.4, 0.4, 0.4] });
    actions.updateRoom({ corners: [0, 0, 0, 0] });
    expect(getState().project.room.corners).toBeUndefined();
    actions.newProject('rect');
    actions.updateRoom({ corners: [0.3, 0.3, 0.3, 0.3] });
    actions.setShapeKind('T');
    expect(getState().project.room.corners).toEqual(new Array(8).fill(0.3));
  });

  it('a box cannot be put into a rounded corner, the panel plan has one number outside each corner', () => {
    const store = createStore(), { actions, getState } = store.bridge;
    actions.newProject('rect');
    actions.addObject('box');
    const { id, size } = getState().project.objects[0], into = [size[0] / 2, size[1] / 2, size[2] / 2] as [number, number, number], at = () => getState().project.objects.find((o) => o.id === id)?.pos;
    actions.updateObject(id, { pos: [into[0], 0, into[2]] });
    expect(at()).toEqual([into[0], 0, into[2]]);
    actions.updateRoom({ corners: [0.8, 0.8, 0.8, 0.8] });
    const moved = at();
    expect(moved?.[0]).toBeGreaterThan(into[0]);
    actions.updateObject(id, { pos: [into[0], 0, into[2]] });
    expect(at()).toEqual(moved);
    const { project } = getState(), plan = cornerPlan(project, 0.14), line = outlineOf(project.room);
    expect(plan.marks.map((m) => m.r)).toEqual([0.8, 0.8, 0.8, 0.8]);
    plan.marks.forEach((m) => expect(pointInPolygon(...m.at, line)).toBe(false));
  });
});
