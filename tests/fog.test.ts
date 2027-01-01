import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import physics from '../config/physics.json';
import type { Vec3 } from '../src/contracts';
import { t } from '../src/i18n';
import { newProject } from '../src/project/edits';
import { createRecovery } from '../src/recover/recover';
import { stayOf } from '../src/report/calc/exposure';
import { meanAt, radiantAt, type Field, type RoomNow } from '../src/report/calc/scan';
import { harmFog, type Puffs } from '../src/report/fog/harm';
import { judge } from '../src/report/fog/worker';
import { VIEWS } from '../src/report/draw/text';
import { legendOf } from '../src/report/legend/legend';

const cfg = editor.report, tile = cfg.tileM, WINTER = -5, room: RoomNow = { co2: 0, ageS: 600, pm25: 5, k: 1, peopleLh: 0, volumeM3: 54 };
// Air in a 4 x 5 x 2.7 m room as a function of the point, 8 cm cells with a solid shell
function field(of: (p: Vec3) => { v?: number; sd?: number; t?: number; age?: number }): Field {
  const cell = 0.08, dims: Vec3 = [52, 36, 65], n = dims[0] * dims[1] * dims[2], scan = new Float32Array(8 * n), flow = new Float32Array(8 * n), air = new Float32Array(8 * n);
  for (let z = 0; z < dims[2]; z++) for (let y = 0; y < dims[1]; y++) for (let x = 0; x < dims[0]; x++) {
    const i = 8 * (x + dims[0] * (y + dims[1] * z)), q = of([(x - 0.5) * cell, (y - 0.5) * cell, (z - 0.5) * cell]), v = q.v ?? 0.05, solid = [x, y, z].some((c, a) => c === 0 || c === dims[a] - 1);
    scan.set(solid ? [0, 0, 0, 0, q.t ?? 23, 1] : [v, v * v + (q.sd ?? 0) ** 2, q.t ?? 23, 1, 0, 0], i);
    if (!solid) { flow.set([q.t ?? 23, 5, 0, 0, 0, 0, 0], i); air.set([0, 0, q.age ?? 600, 0, 5], i); } else flow[i + 3] = 1;
  }
  return { dims, cell, origin: [-cell, -cell, -cell], scan, air, flow, toMs: 1 };
}
const points = (p: Puffs): number[][] => Array.from({ length: p.length / 4 }, (_, k) => [...p.subarray(4 * k, 4 * k + 4)]);

describe('fog of the harmful places', () => {
  it('good and even air: no fog and no warning', () => {
    const fog = harmFog(field(() => ({})), room, WINTER, [], tile);
    expect(fog).toMatchObject({ harm: [], whole: [], areaM2: 0 });
    expect(fog.hidden).toHaveLength(0);
  });
  it('the same stuffy air everywhere is told in words, the room is not filled with color', () => {
    const fog = harmFog(field(() => ({})), { ...room, k: 0.1 }, WINTER, [], tile);
    expect(fog.harm).toEqual([]);
    expect(fog.whole.map((w) => w.cause)).toEqual(['co2']);
    expect(fog.whole[0].hours).toBeGreaterThan(1);
    expect(fog.whole[0].hours).toBeLessThan(cfg.harmH);
  });
  it('a cold stream: fog only there, in the color of the draft, at most the allowed share of the room', () => {
    const f = field(([, , z]) => (z > 4.2 ? { v: 0.3, sd: 0.1, t: 21 } : {})), fog = harmFog(f, room, WINTER, [], tile), [draft] = fog.harm, list = points(draft.puffs);
    expect(fog.harm.map((h) => h.cause)).toEqual(['draft']);
    expect(list.length).toBeGreaterThan(50);
    for (const [, y, z, strength] of list) { expect(z).toBeGreaterThan(4); expect(y).toBeLessThan(physics.comfort.topM); expect(strength).toBeGreaterThanOrEqual(0); expect(strength).toBeLessThanOrEqual(1); }
    expect(list.length * 0.16 ** 3).toBeLessThan(cfg.fog.maxShare * 4 * 5 * physics.comfort.topM * 1.1);
    expect(draft.hours[0]).toBeLessThanOrEqual(cfg.harmH);
    expect(draft.hours[1]).toBeLessThanOrEqual(draft.hours[0]);
  });
  it('the time agrees with the place list for the same air', () => {
    const f = field(([, , z]) => (z > 3.6 ? { v: 0.3, sd: 0.1, t: 21 } : {})), at: Vec3 = [2, 0.6, 4.4], m = meanAt(f, at), own = stayOf('sit', { airC: m.t, radiantC: radiantAt(f, at, m.t), speed: m.v, draftPct: m.dr, pm25: 5, co2: 0, ageShare: 1 }, { k: 1, gain: 370 }, WINTER);
    expect(harmFog(f, room, WINTER, [], tile).harm[0].hours[1] / own.safeH).toBeGreaterThan(0.9);
    expect(harmFog(f, room, WINTER, [], tile).harm[0].hours[1] / own.safeH).toBeLessThan(1.1);
  });
  it('old air in one corner gets its own color next to the draft', () => {
    const fog = harmFog(field(([x, , z]) => (z > 4.4 ? { v: 0.3, sd: 0.1, t: 21 } : x < 1 && z < 1.2 ? { age: 1100 } : {})), { ...room, k: 0.3 }, WINTER, [], tile);
    expect(fog.harm.map((h) => h.cause).sort()).toEqual(['co2', 'draft']);
    expect(points(fog.harm.find((h) => h.cause === 'co2')?.puffs ?? new Float32Array()).every(([x, , z]) => x < 1.3 && z < 1.5)).toBe(true);
  });
  it('a hidden draft is drawn at its height over its own tiles', () => {
    const f = field(([x, y, z]) => (Math.abs(x - 2) < 0.5 && Math.abs(y - 1.1) < 0.25 && z < 2 ? { v: 0.16, sd: 0.03, t: 21 } : {})), found = judge({ field: f, room, project: newProject('rect'), meanTempC: 23, tileM: tile, dust: { settledMgH: 1, meanMgM3: 0.03, breathPm25: 25 } }), list = points(found.fog.hidden);
    expect(found.hidden.list.length).toBeGreaterThan(0);
    expect(list.length).toBeGreaterThan(10);
    for (const [x, y, z] of list) { expect(Math.abs(x - 2)).toBeLessThan(0.9); expect(Math.abs(y - 1.1)).toBeLessThan(0.5); expect(z).toBeLessThan(2.3); }
    expect(() => structuredClone(found)).not.toThrow(); // it is sent from the thread to the page
  });
  it('the strip below the picture names every color, and only for the pictures with fog', () => {
    const fog = harmFog(field(([, , z]) => (z > 4.2 ? { v: 0.3, sd: 0.1, t: 21 } : {})), { ...room, k: 0.1 }, WINTER, [], tile), rows = legendOf('worst', fog, false);
    expect(rows.filter((r) => r.color).map((r) => r.color)).toEqual(fog.harm.map((h) => cfg.causes[h.cause]));
    expect(rows[rows.length - 1].text).toContain(t('sum.cause.co2'));
    for (const r of rows) expect(r.text).not.toMatch(/[{}]|sum\./);
    expect([legendOf('best', fog, false), legendOf('draft', fog, false)]).toEqual([[], []]);
    for (const v of VIEWS) { const all = legendOf(v, fog, true); expect(all[all.length - 1]).toEqual({ text: t('sum.flow'), color: [cfg.flow.colors[0], cfg.flow.colors[2]] }); }
  });
});

describe('recovery after a failure of the graphics driver', () => {
  const made = () => { const data = new Map<string, string>(); let now = 1e6; return { later: (s: number) => { now += s * 1000; }, data, of: () => createRecovery({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }, () => now) }; };
  it('loads the page again once and finishes the interrupted conclusion once', () => {
    const w = made();
    expect(w.of().pending()).toBe(false);
    expect(w.of().lost(true).reload).toBe(true);
    w.later(15);
    expect([w.of().pending(), w.of().pending()]).toEqual([true, false]);
  });
  it('a second failure soon after does not reload, a later one does', () => {
    const w = made();
    w.of().lost(false); w.later(60);
    expect(w.of().lost(true).reload).toBe(false);
    expect(w.of().pending()).toBe(false);
    w.later(editor.recover.quietS + 1);
    expect(w.of().lost(false)).toMatchObject({ reload: true });
  });
  it('broken storage is ignored', () => {
    const w = made();
    w.data.set(editor.recover.key, '{oops');
    expect(w.of().pending()).toBe(false);
    expect(w.of().lost(false).reload).toBe(true);
  });
});
