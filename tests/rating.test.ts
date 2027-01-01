import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import physics from '../config/physics.json';
import type { Project, Vec3 } from '../src/contracts';
import { newProject } from '../src/project/edits';
import type { Field, RoomNow } from '../src/report/calc/scan';
import { pointsText, rateLevel, rateTip } from '../src/report/draw/text';
import { streamsOf, velocityAt } from '../src/report/flow/streams';
import { lossOf, rateRoom, spaceShares } from '../src/report/rating/rating';

const room: RoomNow = { co2: 0, ageS: 600, pm25: 15, k: 0.5, peopleLh: 0, volumeM3: 54 }, clean = { settledMgH: 0, meanMgM3: 0.02, breathPm25: 15 };
const bare = (patch: Partial<Project> = {}): Project => ({ ...newProject('rect'), openings: [], heaters: [], objects: [], ...patch }); // 4 x 5 x 2.7 m, brick 0.3 m, -5 C outdoors
function field(of: (p: Vec3) => { u?: Vec3; t?: number }): Field {
  const cell = 0.1, dims: Vec3 = [42, 29, 52], n = dims[0] * dims[1] * dims[2], scan = new Float32Array(8 * n), flow = new Float32Array(8 * n);
  for (let z = 0; z < dims[2]; z++) for (let y = 0; y < dims[1]; y++) for (let x = 0; x < dims[0]; x++) {
    const i = 8 * (x + dims[0] * (y + dims[1] * z)), { u = [0, 0, 0], t = 21 } = of([(x - 0.5) * cell, (y - 0.5) * cell, (z - 0.5) * cell]), v = Math.hypot(...u), solid = [x, y, z].some((c, a) => c === 0 || c === dims[a] - 1);
    scan.set(solid ? [0, 0, 0, 0, t, 1] : [v, v * v, t, 1, 0, 0], i);
    flow.set(solid ? [0, 0, 0, 1] : [t, 15, 0, 0, ...u], i);
  }
  return { dims, cell, origin: [-cell, -cell, -cell], scan, air: null, flow, toMs: 1 };
}

describe('rating of the room', () => {
  it('heat loss by hand: brick wall 1 / (0.13 + 0.3 / 0.77 + 0.04), air 0.335 W h/(m3 K)', () => {
    const { now, norm } = lossOf(bare(), 0.2, 0.5, 54), wallM2 = 18 * 2.7, air = (1206 / 3600) * 54 * 0.5;
    expect(now).toBeCloseTo(wallM2 / (0.13 + 0.3 / 0.77 + 0.04) + air, 6);
    expect(norm).toBeCloseTo(wallM2 * 0.28 + air, 6);
    expect(now / norm).toBeCloseTo(4.23, 2);
  });
  it('a thicker wall, a better window and a closed window lose less; a shared wall loses nothing', () => {
    const window = { id: 'w1', kind: 'window', wall: 0, offset: 1, width: 1.2, height: 1.4, sill: 0.9, openPercent: 0, glazing: 'single', chambers: 1 } as const, of = (p: Project, ach = 0.5) => lossOf(p, ach, 0.5, 54).now;
    const old = bare({ openings: [{ ...window }] }), base = newProject('rect').room;
    expect(of(bare({ room: { ...base, wallThickness: 0.5 } }))).toBeLessThan(of(bare()));
    expect(of(bare({ openings: [{ ...window, glazing: 'triple', chambers: 5 }] }))).toBeLessThan(of(old));
    expect(of(old, 5)).toBeGreaterThan(of(old) + 50);
    expect(of(bare({ annexes: [{ id: 'a1', place: 'side', wall: 0, windows: 1, windowPercent: 0 }] as unknown as Project['annexes'] }))).toBeLessThan(of(bare()) - 20);
  });
  it('heat under the ceiling or in one corner does not reach the people; in summer the cool air counts', () => {
    expect(spaceShares(field(() => ({})), -5)).toEqual({ reach: 1, moving: 0 });
    expect(spaceShares(field(([, y]) => ({ t: y > 1.9 ? 30 : 20 })), -5).reach).toBe(0);
    expect(spaceShares(field(([, , z]) => ({ t: z > 2.5 ? 24 : 20 })), -5).reach).toBeCloseTo(0.5, 1);
    expect(spaceShares(field(([, y]) => ({ t: y > 1.9 ? 30 : 20 })), 38).reach).toBe(1);
    expect(spaceShares(field(([, , z]) => ({ u: [z > 2.5 ? 0.1 : 0.02, 0, 0] })), -5).moving).toBeCloseTo(0.5, 1);
  });
  it('an ideal room gets 10, every shortcoming takes away from its own value only', () => {
    const good = bare(), norm = physics.rating.normU, kept = { ...norm };
    norm.wall = 1 / (0.13 + 0.3 / 0.77 + 0.04); // the reference room is our own one
    const f = field(() => ({ u: [0.1, 0, 0] })), of = (r: Partial<RoomNow> = {}, d = {}, p = good) => rateRoom({ field: f, room: { ...room, ...r }, project: p, dust: { ...clean, ...d } }), best = of();
    expect(best.totalPct).toBeCloseTo(100, 6);
    expect(of({ k: 0.25 }).air.pct).toBeCloseTo(100 * (0.7 * 0.5 + 0.3), 6);
    expect(of({ k: 0.25 }).energy.pct).toBeCloseTo(100, 6);
    expect(of({ peopleLh: 60 }).air.needAch).toBeCloseTo((60 * 1000) / (54 * 800), 6);
    const dusty = of({}, { settledMgH: 0.54 }); // 0.5 x 54 x 0.02 = 0.54 mg/h leaves with the air
    expect(dusty.dust).toMatchObject({ leavesPct: 50 });
    expect(dusty.dust.pct).toBeCloseTo(65, 6);
    expect(dusty.totalPct).toBeCloseTo((100 + 100 + 65) / 3, 6);
    const purifier = { ...good, objects: [{ id: 'o1', kind: 'purifier', pos: [1, 0, 1], rotY: 0, size: [0.3, 0.7, 0.3], flowM3h: 200 }] } as Project;
    expect(of({}, { settledMgH: 0.54 }, purifier).dust.leavesPct).toBeGreaterThan(85);
    expect(of({}, { breathPm25: 30 }).dust.pct).toBeCloseTo(85, 6);
    Object.assign(norm, kept);
  });
  it('points, words and the advice for the weakest value', () => {
    expect([pointsText(43.2), pointsText(100)]).toEqual(['4,3', '10,0']);
    expect([12, 39.4, 39.6, 65, 80].map(rateLevel)).toEqual([0, 0, 1, 2, 3]);
    const r = rateRoom({ field: field(() => ({})), room, project: bare(), dust: clean });
    expect(rateTip(r)).toBeTruthy();
    expect(rateTip({ ...r, energy: { ...r.energy, pct: 95 }, air: { ...r.air, pct: 95 }, dust: { ...r.dust, pct: 95 } })).toBeNull();
    expect(editor.report.rating.tones).toHaveLength(editor.report.rating.levels.length + 1);
  });
});

describe('air flow lines in the pictures', () => {
  it('follow the flow, stay in the air and are spread over the room', () => {
    const f = field(([x, , z]) => ({ u: [-(z - 2.5) * 0.1, 0, (x - 2) * 0.1] })), list = streamsOf(f); // the air turns around the middle of the room
    expect(list.length).toBeGreaterThan(40);
    expect(list.length).toBeLessThanOrEqual(editor.report.flow.max);
    for (const line of list) for (let k = 0; k + 7 < line.length; k += 4) {
      const [x, y, z, , x1, y1, z1] = line.subarray(k, k + 8), u = velocityAt(f, [x, y, z]), d = [x1 - x, y1 - y, z1 - z];
      expect((u[0] * d[0] + u[1] * d[1] + u[2] * d[2]) / (Math.hypot(...u) * Math.hypot(...d))).toBeGreaterThan(0.9);
      expect(x1 > 0 && x1 < 4 && y1 > 0 && y1 < 2.7 && z1 > 0 && z1 < 5).toBe(true);
    }
  });
  it('still air has no lines', () => { expect(streamsOf(field(() => ({})))).toEqual([]); });
});
