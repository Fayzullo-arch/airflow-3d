import { describe, expect, it } from 'vitest';
import type { Opening, Project, RoomShape } from '../src/contracts';
import { boxOf, boxesOverlap, validateProject, sweepAt, sweepPlan } from '../src/geometry/objects';
import { findSlot, openAt, openingError, openWidth, sashesOf } from '../src/geometry/openings';
import { polygonArea, roomError, shapeError, shapeToPoints, wallsOf } from '../src/geometry/shape';
import { addObject, newProject } from '../src/project/edits';

const shapes: [RoomShape, number, number][] = [
  [{ kind: 'rect', w: 4, d: 5 }, 4, 20],
  [{ kind: 'L', w: 4, d: 5, cutW: 2, cutD: 2.5 }, 6, 15],
  [{ kind: 'T', w: 4, d: 5, barD: 2, stemW: 2 }, 8, 14],
  [{ kind: 'octagon', w: 4, d: 5, cut: 1 }, 8, 18],
];
const window = (patch: Partial<Opening> = {}): Opening => ({ id: 'w1', kind: 'window', wall: 0, offset: 1, width: 1.2, height: 1.4, sill: 0.9, openPercent: 0, glazing: 'double', ...patch });
const withRoom = (shape: RoomShape, height = 2.7): Project => ({ ...newProject(), room: { ...newProject().room, shape, height } });

describe('shapeToPoints', () => {
  it.each(shapes)('%o: number of walls and area', (shape, count, area) => {
    const points = shapeToPoints(shape);
    expect(points.length).toBe(count);
    expect(points[0]).toEqual([0, 0]);
    expect(polygonArea(points)).toBeCloseTo(area, 9);
    expect(shapeError(shape)).toBeNull();
  });
  it('the inner normal points into the room', () => {
    for (const [shape] of shapes) {
      const points = shapeToPoints(shape);
      const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
      const [first] = wallsOf(points);
      expect(first.n[0] * (cx - first.a[0])).toBeGreaterThan(0);
    }
  });
  it('a wrong parameter and a short wall are rejected', () => {
    expect(shapeError({ kind: 'L', w: 4, d: 5, cutW: 4, cutD: 2 })).toBe('shapeInvalid');
    expect(shapeError({ kind: 'T', w: 4, d: 5, barD: 6, stemW: 2 })).toBe('shapeInvalid');
    expect(shapeError({ kind: 'octagon', w: 4, d: 5, cut: 2 })).toBe('shapeInvalid');
    expect(shapeError({ kind: 'rect', w: 0.4, d: 5 })).toBe('wallTooShort');
    expect(shapeError({ kind: 'octagon', w: 4, d: 5, cut: 0.3 })).toBe('wallTooShort');
  });
  it('an area outside 1-50 m² is rejected', () => {
    expect(roomError(withRoom({ kind: 'rect', w: 0.9, d: 1 }).room)?.code).toBe('areaTooSmall');
    expect(roomError(withRoom({ kind: 'rect', w: 8, d: 7 }).room)?.code).toBe('areaTooLarge');
    expect(roomError(withRoom({ kind: 'rect', w: 5, d: 10 }).room)).toBeNull();
    expect(roomError(withRoom({ kind: 'rect', w: 4, d: 5 }, 4.5).room)?.code).toBe('shapeInvalid');
  });
});

describe('openings', () => {
  const walls = wallsOf(shapeToPoints({ kind: 'rect', w: 4, d: 5 }));
  it('stay on the wall and do not cross each other', () => {
    expect(openingError(window(), 2.7, walls, [])).toBeNull();
    expect(openingError(window({ offset: 4 }), 2.7, walls, [])).toBe('openingNoRoom');
    expect(openingError(window({ sill: 1.5 }), 2.7, walls, [])).toBe('openingNoRoom');
    expect(openingError(window({ id: 'w2', offset: 2 }), 2.7, walls, [window()])).toBe('openingOverlap');
    expect(openingError(window({ id: 'w2', offset: 2.2 }), 2.7, walls, [window()])).toBeNull();
    expect(openingError(window({ id: 'w2', wall: 1, offset: 1 }), 2.7, walls, [window()])).toBeNull();
  });
  it('finds a free place or says there is none', () => {
    expect(findSlot(walls, [], 1.2)).toEqual({ wall: 0, offset: 1.9 });
    expect(findSlot(walls, [window({ offset: 0, width: 3 }), window({ id: 'w2', offset: 3, width: 2 })], 1.2)?.wall).toBe(1);
    expect(findSlot(walls, [], 6)).toBeNull();
  });
  it('an opening that no longer fits after the room shrinks is found', () => {
    const project = { ...withRoom({ kind: 'rect', w: 4, d: 2 }), openings: [window({ offset: 1 })] };
    expect(validateProject(project)?.code).toBe('openingNoRoom');
  });
});

describe('AABB collision', () => {
  it('rotation swaps the dimensions', () => {
    const a = boxOf({ pos: [1, 0, 1], size: [2, 1, 0.5], rotY: 90 });
    expect(a.min).toEqual([0.75, 0, 0]);
    expect(a.max).toEqual([1.25, 1, 2]);
    expect(boxesOverlap(a, boxOf({ pos: [1.5, 0, 1], size: [0.5, 1, 0.5], rotY: 0 }))).toBe(false);
    expect(boxesOverlap(a, boxOf({ pos: [1.4, 0, 1], size: [0.5, 1, 0.5], rotY: 0 }))).toBe(true);
  });
  it('objects do not cross each other or a wall; a carpet is ignored', () => {
    const base = withRoom({ kind: 'L', w: 4, d: 5, cutW: 2, cutD: 2.5 });
    const sofa = { id: 'o1', kind: 'sofa' as const, pos: [1, 0, 4] as [number, number, number], rotY: 0 as const, size: [1, 0.8, 0.9] as [number, number, number] };
    expect(validateProject({ ...base, objects: [sofa] })).toBeNull();
    expect(validateProject({ ...base, objects: [sofa, { ...sofa, id: 'o2', pos: [1.5, 0, 4] }] })?.code).toBe('collision');
    expect(validateProject({ ...base, objects: [{ ...sofa, pos: [0.3, 0, 4] }] })?.code).toBe('collision');
    expect(validateProject({ ...base, objects: [{ ...sofa, pos: [2.5, 0, 2.3] }] })?.code).toBe('collision');
    expect(validateProject({ ...base, objects: [{ ...sofa, pos: [3, 0, 1] }] })?.code).toBe('collision');
    expect(validateProject({ ...base, objects: [sofa, { ...sofa, id: 'o2', kind: 'carpet', size: [2, 0.05, 1.5] }] })).toBeNull();
  });
  it('a curtain only with a window', () => {
    const base = newProject();
    expect('error' in addObject(base, 'curtain') && addObject(base, 'curtain')).toMatchObject({ error: { code: 'curtainNeedsWindow' } });
    const edit = addObject({ ...base, openings: [window()] }, 'curtain');
    expect('project' in edit && edit.project.objects[0]).toMatchObject({ kind: 'curtain', attachTo: 'w1' });
    expect('project' in edit && [edit.project.objects[0].pos[1], edit.project.objects[0].size[1]]).toEqual([0, base.room.height]);
    expect('project' in edit && validateProject(edit.project)).toBeNull();
  });

  it('robot path: snake rows, every floor point is passed once, furniture points are left out', () => {
    const xs = [0.1, 0.9, 0.1, 0.9, 0.5, 0.5], zs = [0.1, 0.1, 0.5, 0.5, 0.9, 0.3], floor = [true, true, true, true, true, false];
    const plan = sweepPlan(xs, zs, (q) => floor[q], 0.4);
    if (!plan) throw new Error('no plan');
    expect(plan.sweep.rows.length).toBe(3);
    expect(Array.from(plan.u).map((u) => Number(u.toFixed(3)))).toEqual([0, 0.333, 0.667, 0.333, 0.667, -1]);
    expect(sweepAt(plan.sweep, 0)).toMatchObject({ x: 0.1, dir: 1 });
    expect(sweepAt(plan.sweep, 0.5).dir).toBe(-1);
    expect(sweepAt(plan.sweep, 0.5).x).toBeCloseTo(0.5, 6);
    expect(sweepPlan(xs, zs, () => false, 0.4)).toBeNull();
  });

});

describe('window sashes', () => {
  it('one sash per 0.9 m, every other one opens, the last one on the right side', () => {
    expect(sashesOf(window({ width: 0.9 })).map((q) => q.opens)).toEqual([true]);
    expect(sashesOf(window({ width: 1.2 })).map((q) => q.opens)).toEqual([true, false]);
    expect(sashesOf(window({ width: 2.7 })).map((q) => [q.opens, q.hingeEnd])).toEqual([[true, false], [false, false], [true, true]]);
    expect(sashesOf(window({ width: 3 })).map((q) => q.opens)).toEqual([true, false, true, false]);
    expect(sashesOf({ ...window({ width: 2 }), kind: 'door' })).toHaveLength(1);
  });
  it('the open width comes only from the sashes that open', () => {
    expect(openWidth(window({ width: 1.2, openPercent: 100 }))).toBeCloseTo(0.6, 6);
    expect(openWidth(window({ width: 2.7, openPercent: 50 }))).toBeCloseTo(0.9, 6);
    expect(openWidth({ ...window({ width: 0.9, openPercent: 50 }), kind: 'door' })).toBeCloseTo(0.45, 6);
    const w = window({ offset: 1, width: 2.7, openPercent: 50 });
    expect([1.2, 1.5, 2.2, 3.1, 3.6].map((s) => openAt(w, s))).toEqual([true, false, false, false, true]);
    expect(openAt(window({ width: 2.7, openPercent: 0 }), 1.2)).toBe(false);
  });
});
