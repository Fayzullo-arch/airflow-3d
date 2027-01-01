import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import physics from '../config/physics.json';
import type { Project, RoomRating, RoomReport, StayPlace, Vec3 } from '../src/contracts';
import { addObject, newProject, updateOpening } from '../src/project/edits';
import { createStore } from '../src/project/store';
import { hiddenDrafts, leakDrafts } from '../src/report/calc/drafts';
import { heatBalance, stayOf, vapourPa, type Around } from '../src/report/calc/exposure';
import { pickPlaces, scanRoom, type Field, type RoomNow } from '../src/report/calc/scan';
import { adviceTexts, afterText, hoursText, listNote, RATES, rateNote, rateTip, rateWord } from '../src/report/draw/text';
import { rowsOf } from '../src/report/draw/sheet';
import { LANGS, setLang, t } from '../src/i18n';
import { templateProject } from '../src/templates/build';

const cfg = physics.stay, calm: Around = { airC: 23, radiantC: 23, speed: 0.05, draftPct: 0, pm25: 0, co2: 0, ageShare: 1 }, fresh = { k: 5, gain: 50 };
const around = (p: Partial<Around>): Around => ({ ...calm, ...p });

describe('stay time', () => {
  // ISO 7730:2005 table D.1 and ASHRAE 55 as in the open validation set of pythermalcomfort (tolerance 0.1): air, radiant, speed, RH, met, clo, PMV
  it.each([
    [22, 22, 0.1, 60, 1.2, 0.5, -0.75], [27, 27, 0.1, 60, 1.2, 0.5, 0.77], [27, 27, 0.3, 60, 1.2, 0.5, 0.44], [23.5, 25.5, 0.1, 60, 1.2, 0.5, -0.01], [23.5, 25.5, 0.3, 60, 1.2, 0.5, -0.55],
    [19, 19, 0.1, 40, 1.2, 1, -0.6], [23.5, 23.5, 0.3, 40, 1.2, 1, 0.12], [23, 21, 0.1, 40, 1.2, 1, 0.05], [23, 21, 0.3, 40, 1.2, 1, -0.16], [22, 22, 0.1, 60, 1.6, 0.5, 0.05], [27, 27, 0.1, 60, 1.6, 0.5, 1.17], [27, 27, 0.3, 60, 1.6, 0.5, 0.95],
    [19.6, 19.6, 0.1, 86, 1.1, 1, -0.5], [23.9, 23.9, 0.1, 66, 1.1, 1, 0.5], [25.7, 25.7, 0.1, 15, 1.1, 1, 0.5], [21.2, 21.2, 0.1, 20, 1.1, 1, -0.5], [23.6, 23.6, 0.1, 67, 1.1, 0.5, -0.5], [26.8, 26.8, 0.1, 56, 1.1, 0.5, 0.5],
  ])('PMV at %d / %d C, %d m/s, %d %%, %d met, %d clo = %d', (airC, radiantC, speed, rh, met, clo, pmv) => {
    expect(Math.abs(heatBalance({ met: met * 58.15, clo, airC, radiantC, speed, pa: vapourPa(airC, rh / 100) }).pmv - pmv)).toBeLessThan(0.1);
  });
  it('a pleasant place has no limit, a colder, draftier or dustier one has a shorter time and the right cause', () => {
    expect(stayOf('sit', around({ airC: 23.5, radiantC: 23.5 }), fresh, 0).safeH).toBe(cfg.capH);
    const cold = [20, 17, 14, 10].map((c) => stayOf('sit', around({ airC: c, radiantC: c }), fresh, 0));
    expect(cold.map((s) => s.cause)).toEqual(['cold', 'cold', 'cold', 'cold']);
    for (let k = 1; k < cold.length; k++) expect(cold[k].safeH).toBeLessThan(cold[k - 1].safeH);
    expect(stayOf('sit', around({ airC: 34, radiantC: 34 }), fresh, 30)).toMatchObject({ cause: 'heat' });
    const draft = stayOf('sit', around({ airC: 24, radiantC: 24, draftPct: 20 }), fresh, 0);
    expect([draft.cause, draft.safeH]).toEqual(['draft', (cfg.draftH * cfg.draftPct.sit) / 20]);
    const dust = stayOf('sit', around({ airC: 24, radiantC: 24, pm25: 120 }), fresh, 0);
    expect(dust.cause).toBe('dust');
    expect(dust.safeH).toBeCloseTo((15 * 16) / (120 * 0.258), 1);
  });
  it('CO2: closed room grows in a straight line, an aired one stops below the limit', () => {
    const limit = physics.airq.levels.co2Ppm[0] - physics.airq.outdoorPpm, shut = stayOf('sit', around({ airC: 24, radiantC: 24 }), { k: 0, gain: 400 }, 0);
    expect([shut.cause, shut.safeH]).toEqual(['co2', expect.closeTo(limit / 400, 2)]);
    expect(stayOf('sit', around({ airC: 24, radiantC: 24 }), { k: 1, gain: limit * 0.9 }, 0).safeH).toBe(cfg.capH);
    expect(stayOf('sit', around({ airC: 24, radiantC: 24, ageShare: 1.5 }), { k: 0, gain: 400 }, 0).safeH).toBeCloseTo(limit / 600, 2);
  });
  it('the three moments are in order and never get better', () => {
    const { after } = stayOf('sleep', around({ airC: 15, radiantC: 14, draftPct: 12, pm25: 40 }), { k: 0.3, gain: 300 }, -5);
    expect(after.map((a) => a.hours)).toEqual(cfg.afterH);
    expect(after[0].share).toBeLessThan(after[1].share);
    expect(after[1].share).toBeLessThan(after[2].share);
  });
});

const room: RoomNow = { co2: 0, ageS: 600, pm25: 5, k: 1, peopleLh: 0, volumeM3: 54 };
// Air in a 4 x 5 x 2.7 m room as a function of the point
function field(of: (p: Vec3) => { v?: number; sd?: number; t?: number; u?: Vec3 }): Field {
  const cell = 0.1, dims: Vec3 = [40, 27, 50], n = dims[0] * dims[1] * dims[2], scan = new Float32Array(8 * n), flow = new Float32Array(8 * n), air = new Float32Array(8 * n);
  for (let z = 0; z < dims[2]; z++) for (let y = 0; y < dims[1]; y++) for (let x = 0; x < dims[0]; x++) {
    const i = 8 * (x + dims[0] * (y + dims[1] * z)), q = of([(x + 0.5) * cell, (y + 0.5) * cell, (z + 0.5) * cell]), v = q.v ?? 0.05, edge = x === 0 || y === 0 || z === 0 || x === dims[0] - 1 || y === dims[1] - 1 || z === dims[2] - 1;
    scan.set([v, v * v + (q.sd ?? 0) ** 2, q.t ?? 23, 1, edge ? q.t ?? 23 : 0, edge ? 1 : 0], i);
    flow.set([q.t ?? 23, 5, 0, 0, ...(q.u ?? [0, 0, 0])], i);
    air.set([0, 0, 600, 0, 5], i);
  }
  return { dims, cell, origin: [0, 0, 0], scan, air, flow, toMs: 1 };
}
const made = (edit: ReturnType<typeof addObject>): Project => { if ('error' in edit) throw new Error(edit.error.code); return edit.project; };

describe('places', () => {
  const f = field(([, , z]) => (z > 3 ? { v: 0.35, sd: 0.14, t: 19 } : {}));
  it('best in the calm half, harmful in the cold draft, one of each posture, apart from each other', () => {
    const scan = scanRoom(f, room, newProject('rect'), editor.report.tileM), { best, worst } = pickPlaces(scan, editor.report);
    expect([best.map((p) => p.pose), worst.map((p) => p.pose)]).toEqual([['stand', 'sit', 'sleep'], ['stand', 'sit', 'sleep']]);
    for (const p of best) expect(p.at[2]).toBeLessThan(3);
    for (const p of worst) { expect(p.at[2]).toBeGreaterThan(2.5); expect(p.safeH).toBeLessThan(best.find((q) => q.pose === p.pose)?.safeH ?? 0); }
    for (const list of [best, worst]) for (const a of list) for (const b of list) if (a !== b) expect(Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2])).toBeGreaterThanOrEqual(editor.report.gapM);
    const ranks = [...scan.tiles].sort((a, b) => a.rank - b.rank);
    expect(ranks[0].z).toBeLessThan(3);
    expect(ranks[ranks.length - 1].z).toBeGreaterThan(3);
  });
  it('the same air everywhere: no place is called harmful', () => {
    expect(pickPlaces(scanRoom(field(() => ({})), room, newProject('rect'), editor.report.tileM), editor.report).worst).toEqual([]);
  });
  it('furniture and people are judged where they are', () => {
    const project = made(addObject(made(addObject(newProject('rect'), 'bed')), 'person')), scan = scanRoom(field(() => ({})), room, project, editor.report.tileM), bed = project.objects[0];
    expect(scan.places.filter((p) => p.host === bed.id).map((p) => p.pose)).toContain('sleep');
    expect(scan.people.map((p) => p.person)).toEqual([project.objects[1].id]);
    expect(pickPlaces(scan, editor.report).best.find((p) => p.pose === 'sleep')?.host).toBe(bed.id);
  });
});

describe('hidden drafts', () => {
  const project = templateProject('living'), leaks = leakDrafts(project, 21);
  it('joints and cracks: only air that comes in, the strongest first, none in a sealed room', () => {
    expect(leaks.length).toBeGreaterThan(0);
    for (const l of leaks) { expect(l.flowM3h).toBeGreaterThanOrEqual(editor.report.leaks.minM3h); expect(l.tempC).toBe(project.env.outdoorTempC); }
    expect(leaks.map((l) => l.flowM3h)).toEqual([...leaks.map((l) => l.flowM3h)].sort((a, b) => b - a));
    expect(leakDrafts({ ...project, env: { ...project.env, outdoorTempC: 21, windSpeed: 0 } }, 21)).toEqual([]);
  });
  it('a weak flow from the window is found with its source; a strong one belongs to the draft zone', () => {
    const own = made(updateOpening({ ...newProject('rect'), openings: [{ id: 'w1', kind: 'window', wall: 3, offset: 1.4, width: 1.2, height: 1.4, sill: 0.9, glazing: 'double', openPercent: 0 } as never] }, 'w1', {}));
    const stream = (v: number) => field(([x, y, z]) => (Math.abs(x - 2) < 0.4 && Math.abs(y - 1.1) < 0.25 && z < 2 ? { v, sd: 0.2 * v, t: 20, u: [0, 0, 0.1] } : {}));
    const { list, tiles } = hiddenDrafts(stream(0.16), own, [], editor.report.tileM);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ part: 'neck', source: 'glass', sourceId: 'w1' });
    expect(list[0].draftPct).toBeGreaterThan(cfg.hiddenPct[0]);
    expect(list[0].draftPct).toBeLessThanOrEqual(cfg.hiddenPct[1]);
    expect(tiles.length * editor.report.tileM ** 2).toBeCloseTo(list[0].areaM2, 6);
    expect(hiddenDrafts(stream(0.4), own, [], editor.report.tileM).tiles.every((c) => c.dr <= cfg.hiddenPct[1])).toBe(true);
    expect(hiddenDrafts(field(() => ({})), own, [], editor.report.tileM)).toEqual({ list: [], tiles: [] });
  });
});

describe('conclusion', () => {
  const project = templateProject('living'), place = (p: Partial<StayPlace>): StayPlace => ({ pose: 'sit', at: [1, 0, 1], rotY: 0, safeH: 2.1, cause: 'draft', after: [{ hours: 1, cause: 'draft', share: 0.4 }, { hours: 4, cause: 'cold', share: 1.2 }, { hours: 8, cause: 'dust', share: 3 }], tempC: 20, pmv: -1, speed: 0.2, draftPct: 30, co2Ppm: 800, pm25: 30, ageMin: 20, ...p });
  const rating: RoomRating = { totalPct: 43, energy: { pct: 42, lossRatio: 3.5, reachPct: 74 }, air: { pct: 48, ach: 0.19, needAch: 0.5, movingPct: 71 }, dust: { pct: 38, leavesPct: 30, pm25: 27 } };
  const data: RoomReport = { rating, simTimeS: 250, best: [place({ safeH: 24, cause: 'co2' })], worst: [place({}), place({ pose: 'sleep', cause: 'cold' }), place({ pose: 'stand', cause: 'heat' })], people: [place({ cause: 'dust' })], hidden: [{ at: [1, 1, 1], part: 'neck', draftPct: 15, speed: 0.2, tempC: 20, areaM2: 1, source: 'fan', sourceId: project.heaters[2].id }], leaks: [{ at: [1, 1, 1], kind: 'wall', flowM3h: 3, tempC: -5 }], areaM2: { best: 1, worst: 1, draft: 1 }, ach: 0.3, co2After8h: 1800, airLimitH: 3, images: { best: '', worst: '', draft: '' } };
  it('every sentence exists in every language', () => {
    for (const lang of LANGS) {
      setLang(lang);
      const all = [...adviceTexts(data, project), ...(['best', 'worst', 'draft'] as const).flatMap((v) => rowsOf(v, data, project).map((l) => l.text)), ...data.best[0].after.map(afterText), listNote('worst', { ...data, worst: [] }) ?? '', ...RATES.flatMap((kind) => [t(`sum.rate.${kind}`), rateNote(kind, rating), rateTip({ ...rating, [kind]: { ...rating[kind], pct: 1 } }) ?? '']), ...[10, 50, 70, 90].map(rateWord), t('sum.rate.title'), t('sum.rate.of'), hoursText(0.4), hoursText(24)];
      expect(adviceTexts(data, project).length).toBe(8);
      for (const text of all) { expect(text).toBeTruthy(); expect(text).not.toMatch(/sum\.|[{}]|undefined|NaN/); }
    }
    setLang('uz');
  });
  it('store: the command reaches the engine and the result reaches the window', () => {
    const calls: string[] = [], store = createStore({ onReport: (cmd) => void calls.push(cmd) }), { actions, getState } = store.bridge;
    expect(getState().report).toBeNull();
    actions.makeReport();
    actions.closeReport();
    expect(calls).toEqual(['make', 'close']);
    store.setReport({ state: 'ready', data });
    expect(getState().report).toEqual({ state: 'ready', data });
  });
});
