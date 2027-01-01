import editor from '../../config/editor.json';
import physics from '../../config/physics.json';
import type { AirZones } from '../air/airZones';
import { airVolume } from '../annex/plan';
import { outlineOf, polygonArea } from '../geometry/shape';
import type { Zones } from '../comfort/zones';
import { QUALITY_DX, type ReportView, type RoomReport, type UiState } from '../contracts';
import type { Store } from '../project/store';
import type { View } from '../render/view';
import type { Sim } from '../solver/sim/controller';
import type { VoxelMeta } from '../voxel/voxelizer';
import { co2At } from './calc/exposure';
import type { Field, RoomNow } from './calc/scan';
import { createMarks, type Marks, type Patches } from './draw/marks';
import { drawSheet } from './draw/sheet';
import { VIEWS } from './draw/text';
import { legendOf, withLegend } from './legend/legend';
import type { Task, Verdict } from './fog/worker';
import type { DustNow } from './rating/rating';

const cfg = editor.report, stay = physics.stay;
export interface ReportHost { view: View; store: Store; zones: Zones; airZones: AirZones; sim(): Sim | null; meta(): VoxelMeta | null; phone: boolean }
export interface Reports { make(): void; close(): void; sheet(): Promise<Blob | null>; facts(): unknown }
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const live = (s: UiState) => s.stats.state === 'running' || s.stats.state === 'converged';

export function createReports({ view, store, zones, airZones, sim, meta, phone }: ReportHost): Reports {
  const now = () => store.bridge.getState();
  let job = 0, resume = false, marks: Marks | null = null, last: unknown = null, stop: (() => void) | null = null;
  const free = () => { const r = now().report; if (r?.state === 'ready') Object.values(r.data.images).forEach((url) => URL.revokeObjectURL(url)); };

  // The three fields are read from a paused calculation on the same coarse grid, one after another to keep the graphics card free; a reader may be busy with the last frame
  const read = async (): Promise<{ field: Field; room: RoomNow } | null> => {
    for (let k = 0; k < 40; k++) {
      const scan = await zones.scan(cfg.maxCells), air = scan && (await airZones.sample(cfg.maxCells)), flow = air && (await sim()?.volume(cfg.maxCells)), grid = meta();
      if (grid && scan && flow && air && Math.ceil(grid.nx / scan.factor) === scan.dims[0] && Math.ceil(grid.nz / scan.factor) === scan.dims[2] && scan.dims.every((v, a) => v === flow.dims[a] && v === air.volume.dims[a])) {
        const field: Field = { dims: scan.dims, cell: scan.factor * grid.dx, origin: grid.origin, scan: scan.data, air: air.volume.data, flow: flow.data, toMs: flow.toMs };
        return { field, room: { ...air.room, pm25: now().stats.meanPm25 } };
      }
      await sleep(60);
    }
    return null;
  };

  // The thread lives for one conclusion: a cancelled one is simply stopped
  const judge = (task: Task): Promise<Verdict | null> => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./fog/worker.ts', import.meta.url), { type: 'module' });
    const end = (act: () => void) => () => { worker.terminate(); stop = null; act(); };
    stop = end(() => resolve(null));
    worker.onmessage = ({ data }: MessageEvent<Verdict>) => end(() => resolve(data))();
    worker.onerror = (event) => end(() => reject(new Error(event.message)))();
    worker.postMessage(task);
  });

  // Dust that settled since the flow became calm, per hour
  const dustSince = (from: ReturnType<Sim['counts']>): DustNow => {
    const to = sim()?.counts() ?? null, { breathZonePm25: breathPm25, meanPm25 } = now().stats, hours = from && to ? (to.simS - from.simS) / 3600 : 0;
    if (!from || !to || hours <= 0) return { settledMgH: 0, meanMgM3: meanPm25 / 1000, breathPm25 };
    return { settledMgH: (to.dust.dep * to.cellM3 - from.dust.dep * from.cellM3) / 1000 / hours, meanMgM3: (to.dust.sum[0] + to.dust.sum[1]) / to.cells / 1000, breathPm25 };
  };

  const build = async (own: number, from: ReturnType<Sim['counts']>): Promise<RoomReport | null> => {
    const dust = dustSince(from), got = await read(), { project, stats } = now();
    if (!got || own !== job) return null;
    const tileM = cfg.tileM * Math.ceil(Math.sqrt(polygonArea(outlineOf(project.room)) / cfg.tileAreaM2)); // a large room is checked with a larger step, otherwise the page would stand still for seconds
    const { field, room } = got, found = await judge({ field, room, project, meanTempC: stats.meanTempC, tileM, dust });
    if (!found || own !== job) return null;
    const { best, worst, people, leaks, hidden, fog, rating, streams } = found;
    const order = [...found.tiles].sort((a, b) => a.rank - b.rank), n = Math.max(1, Math.round(order.length * cfg.zoneShare)), tiles: Patches = { best: order.slice(0, n), worst: worst.length ? order.slice(-n).filter((c) => c.safeH < cfg.harmH) : [], draft: hidden.tiles };
    const mean = { airC: 0, radiantC: 0, speed: 0, draftPct: 0, pm25: 0, co2: room.co2, ageShare: 1 }, lh = Math.max(room.peopleLh, physics.airq.person.co2Lh.sit), air = { k: room.k, gain: (lh * 1000) / room.volumeM3 }, limit = physics.airq.levels.co2Ppm[0] - physics.airq.outdoorPpm;
    let airLimitH = 0;
    while (airLimitH < stay.capH && co2At(mean, air, airLimitH) < limit) airLimitH += 0.1;
    const area = (v: ReportView) => tiles[v].length * tileM ** 2;
    const facts = {
      simTimeS: stats.simTimeS, best, worst, people: people.map((p) => ({ ...p, co2Ppm: stats.air?.people.find((q) => q.id === p.person)?.co2Ppm ?? p.co2Ppm })), hidden: hidden.list, leaks,
      areaM2: { best: area('best'), worst: fog.areaM2 || area('worst'), draft: area('draft') }, ach: room.k, co2After8h: co2At(mean, air, 8) + physics.airq.outdoorPpm, airLimitH, rating,
    };
    last = { ...facts, tiles: found.tiles.length, places: found.places, fog: { harm: fog.harm.map(({ cause, hours, puffs }) => ({ cause, hours, puffs: puffs.length / 4 })), whole: fog.whole, hidden: fog.hidden.length / 4 }, streams: streams.length, dust, room, volumeM3: airVolume(project.room).volumeM3 };
    const made = (marks ??= createMarks()), size = (phone ? cfg.shotPhone : cfg.shot) as [number, number];
    const pictures = await view.shots(size, made.group, VIEWS.map((v) => () => { made.show(v, facts, tiles, tileM, project, fog, streams); return own === job; }));
    const marked = pictures && (await Promise.all(pictures.map((p, k) => withLegend(p, legendOf(VIEWS[k], fog, streams.length > 0)))));
    if (!marked || own !== job || marked.some((p) => !p)) return null;
    const images = Object.fromEntries(VIEWS.map((v, k) => [v, URL.createObjectURL(marked[k] as Blob)])) as Record<ReportView, string>;
    return { ...facts, images };
  };

  const close = () => {
    const s = now();
    if (s.report?.state === 'running' && !resume && live(s)) sim()?.command('pause');
    job++;
    stop?.();
    free();
    store.setReport(null);
  };
  const make = async () => {
    if (now().report?.state === 'running') return;
    if (!sim()) return store.notify({ code: 'webgpuMissing', level: 'error' });
    free();
    const own = ++job, was = live(now()), opened = performance.now();
    resume = was;
    let seen: VoxelMeta | null = null, since = 0, from: ReturnType<Sim['counts']> = null;
    store.setReport({ state: 'running', share: 0 });
    for (;;) {
      await sleep(cfg.pollMs);
      const s = now(), { simTimeS, comfort } = s.stats, grid = meta();
      const settled = grid !== null && Math.abs(grid.dx - QUALITY_DX[s.settings.quality]) < 1e-6 && performance.now() - opened > cfg.settleMs; // not in the middle of moving to another grid (warm start, a fresh edit)
      if (!settled || grid !== seen) [seen, since, from] = [grid, simTimeS, null];
      if (simTimeS - since >= 1) from ??= sim()?.counts() ?? null; // not the numbers of the grid before
      // the flow needs time to calm down after a move
      const share = Math.min(simTimeS / stay.minSimS, (simTimeS - since) / stay.minGridS, (comfort?.averagedS ?? 0) / stay.minAvgS);
      if (own !== job) return;
      if (s.stats.state === 'error' || !sim()) return close();
      if (share >= 1 && s.stats.air && live(s) && (await zones.averagedS()) >= stay.minAvgS) break; // the value on the screen may be from before a new grid
      if (!live(s) && s.stats.cells > 0 && !document.hidden) sim()?.command('run'); // also when the grid became ready only now
      store.setReport({ state: 'running', share: Math.min(0.99, Math.max(0, share)) });
    }
    sim()?.command('pause');
    const data = await build(own, from).catch((error: unknown) => { console.error(error); return null; });
    marks?.dispose();
    if (was) sim()?.command('run');
    if (own === job) store.setReport(data ? { state: 'ready', data } : { state: 'failed' });
  };
  return {
    make: () => void make(), close, facts: () => last,
    sheet: async () => { const r = now().report; return r?.state === 'ready' ? drawSheet(r.data, now().project) : null; },
  };
}
