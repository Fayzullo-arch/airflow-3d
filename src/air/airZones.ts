import { Color } from 'three/webgpu';
import editor from '../../config/editor.json';
import physics from '../../config/physics.json';
import type { VolumeRequest, VolumeResult } from '../app/volumeWorker';
import type { AirStats, AnnexStats, PersonAir, Project, UiState } from '../contracts';
import { num, onLang, t } from '../i18n';
import { headTop, isPerson } from '../people/body';
import type { Store } from '../project/store';
import { createIsoLayer } from '../render/field/surfaceLayers';
import { createBadges, type Badge } from '../render/people/badge';
import type { View } from '../render/view';
import { createAir, type AirRead, type AirVolume } from '../solver/air/air';
import { grade, levelOf, o2Pct } from '../solver/air/ref';
import { CELL, type VoxelGrid, type VoxelMeta } from '../voxel/voxelizer';
import { peaksOf, peopleCells, worstLevels, type PersonCells } from './cells';
import { airVolume } from '../annex/plan';
import { stepGas, type Gas } from '../zones/gas';
import { createExchange, mixedAge, type Means } from './forecast';

const cfg = editor.air, lim = physics.airq;
export const ageText = (min: number): string => (min < 90 ? t('air.minutes', { n: Math.round(min) }) : t('air.hours', { n: num(min / 60, 1) }));
export interface AirSample { volume: AirVolume; room: { co2: number; ageS: number; k: number; peopleLh: number; volumeM3: number } } // room means, exchange 1/h
export interface AirZones { sample(maxCells: number): Promise<AirSample | null>; setGrid(grid: VoxelGrid, project: Project): void; tick(): void; sync(state: UiState): void; check(): Promise<unknown> }

export type Doors = () => { surface: number; id: string }[]; // faces where air from a neighboring room enters
export function createAirZones(device: GPUDevice, view: View, store: Store, doors: Doors): AirZones {
  const air = createAir(device), exchange = createExchange(), badges = createBadges(), layers = cfg.tones.map((_, q) => createIsoLayer(cfg.renderOrder + q)), colors = cfg.tones.map((c) => new Color(c));
  layers.forEach(({ mesh }) => Object.assign(mesh.material, { polygonOffset: true, polygonOffsetFactor: cfg.lift[0], polygonOffsetUnits: cfg.lift[1] })); // keeps faces that touch the floor or a wall from flickering
  view.overlay.add(...layers.map((l) => l.mesh), badges.group);
  const worker = new Worker(new URL('../app/volumeWorker.ts', import.meta.url), { type: 'module' });
  let running = false, meta: VoxelMeta | null = null, people: PersonCells[] = [], volumeM3 = 0, wanted = false, shown = false, busy = false, short = false, id = 0, step = 0, lastStats = 0, lastVolume = 0, project: Project | null = null;
  let clock = { clockS: 0, simS: 0 }, was: { means: Means; simS: number } | null = null, peaks: Badge[] = [];

  const gases = new Map<string, Gas>();
  let gasClock = 0;
  // Neighboring rooms: CO2 and age of air; air entering our room carries these values
  const neighbours = (room: Gas, clockS: number, list: AnnexStats[]): AnnexStats[] => {
    const now = store.bridge.getState().project.room, { volumeM3: v } = airVolume(now), dt = Math.max(0, clockS - gasClock);
    gasClock = clockS;
    for (const id of gases.keys()) if (!list.some((a) => a.id === id)) gases.delete(id);
    const next = list.map((a) => { const g = gases.get(a.id) ?? { co2: 0, age: 0 }; gases.set(a.id, g); stepGas(g, a, v, room, dt); return { ...a, co2Ppm: g.co2 + lim.outdoorPpm, ageMin: g.age / 60 }; });
    air.setSupply(doors().flatMap(({ surface, id }) => { const g = gases.get(id); return g ? [{ surface, ...g }] : []; }));
    return next;
  };
  // Fresh air through a neighboring room: two exchanges in series (from us to it, from it to the outside)
  const through = (list: AnnexStats[]) => list.reduce((s, a) => s + (a.outM3h > 0 && a.outdoorM3h > 0 ? (a.outM3h * a.outdoorM3h) / (a.outM3h + a.outdoorM3h) : 0), 0) / Math.max(volumeM3, 1e-9);

  const draw = () => {
    const { project: now, stats } = store.bridge.getState(), list = stats.air?.people ?? [], body = now.objects.filter(isPerson).map((o, n): Badge => {
      const p = list.find((q) => q.id === o.id), top = headTop(o);
      return { key: o.id, at: [top[0], top[1] + cfg.badge.liftM, top[2]], title: t('air.badgeTitle', { n: n + 1, state: t(p ? `air.level.${p.level}` : 'air.wait').toLowerCase() }), note: p ? t('air.badge', { co2: num(p.co2Ppm), o2: num(p.o2Pct, 1) }) : '', tone: p ? p.level : -1 };
    });
    badges.set(shown ? [...body, ...peaks] : []);
    view.invalidate();
  };
  onLang(() => { draw(); void refresh(); });
  const clear = () => { layers.forEach((l) => l.clear()); peaks = []; id++; draw(); };
  worker.onmessage = ({ data: r }: MessageEvent<VolumeResult>) => {
    busy = false;
    if (!shown || r.id !== id || !r.comfort) return;
    const list = r.comfort;
    layers.forEach((layer, q) => {
      const band = list[q - layers.length + list.length]; // if everything is harmful only the dark fog arrives
      if (band) layer.update(band.positions, band.normals, band.vertices, colors[q], cfg.opacity[q]);
      else layer.clear();
    });
    view.invalidate();
  };
  const refresh = async () => {
    if (busy || !meta || !shown || step === 0) return;
    busy = true;
    const v = await air.volume(editor.volume.maxCells), grid = meta;
    if (!v || !shown || step === 0) { busy = false; return; }
    peaks = peaksOf(v, grid).filter((q) => q.sign !== 1 || q.value >= 60).map(({ sign, value, at }) => {
      const level = levelOf(grade([0, 1, 2].map((q) => (q === sign ? value : 0))));
      return { key: `peak${sign}`, at, tone: level, title: sign === 0 ? t('air.peak.co2', { n: num(value + lim.outdoorPpm) }) : sign === 1 ? t(level ? 'air.peak.age' : 'air.peak.calm', { time: ageText(value / 60) }) : t('air.peak.dust', { n: num(value) }), note: '' };
    });
    draw();
    const [low, high] = worstLevels(v, cfg.topShare), request: VolumeRequest = { id: ++id, dims: v.dims, factor: v.factor, data: v.data, origin: grid.origin, dx: grid.dx, toMs: 1, iso: null, flow: null, comfort: low < high ? [[0, low], [0, high]] : [[0, high]] };
    worker.postMessage(request, [v.data.buffer]);
  };
  const statsOf = (r: AirRead): AirStats => {
    const pct = (n: number) => (r.band > 0 ? (100 * n) / r.band : 0), [co2, stale, dust, bad] = r.over.map(pct);
    return {
      co2Pct: co2, co2MaxPpm: r.max[0] + lim.outdoorPpm, co2MeanPpm: r.after.co2 + lim.outdoorPpm, o2MinPct: o2Pct(r.max[0]), stalePct: stale, ageMaxMin: r.max[1] / 60, ageMeanMin: r.after.age / 60, dustPct: dust, dustMax: r.max[2], badPct: bad,
      people: people.flatMap((p, q): PersonAir[] => {
        const v = r.people[q];
        return v && v.cells > 0 ? [{ id: p.id, co2Ppm: v.co2 + lim.outdoorPpm, o2Pct: o2Pct(v.co2), ageMin: v.age / 60, pm25: v.pm25, level: levelOf(grade([v.co2, v.age, v.pm25])) }] : [];
      }),
    };
  };
  const publish = async () => {
    const s = store.bridge.getState(), annexes = s.stats.annexes ?? [], ach = s.stats.ach + through(annexes), now = { clockS: s.clockS, simS: s.stats.simTimeS };
    const opened = air.enable(wanted, mixedAge(s.clockS, ach));
    if (opened === 'memory') { if (!short) store.notify({ code: 'vramLimit', level: 'warn' }); short = true; return; }
    if (opened === 'made') { clock = now; was = null; }
    if (s.stats.step === 0) return;
    const gain = people.reduce((sum, p) => sum + p.co2Lh, 0) / 3.6 / Math.max(volumeM3, 1e-9), extraS = now.clockS - clock.clockS - (now.simS - clock.simS); // ppm / s
    const r = await air.stats(extraS >= lim.ahead.minS ? { extraS, ...exchange.now(ach), gain } : null);
    if (!r || store.bridge.getState().stats.step === 0) return;
    if (extraS >= lim.ahead.minS) clock = now;
    exchange.smooth(r.before, was?.means ?? null, was ? now.simS - was.simS : 0, ach, gain);
    was = { means: r.after, simS: now.simS };
    store.setStats({ air: statsOf(r), ...(annexes.length || gases.size ? { annexes: neighbours(r.after, now.clockS, store.bridge.getState().stats.annexes ?? []) } : {}) });
    draw();
  };
  const settle = () => { if (busy) setTimeout(settle, 100); else void publish().then(refresh); }; // when paused, the fog and labels show the last state
  const restart = () => { clock = { clockS: 0, simS: 0 }; was = null; exchange.reset(); gases.clear(); gasClock = 0; };

  return {
    async sample(maxCells) {
      const volume = await air.volume(maxCells), { stats } = store.bridge.getState(), ach = stats.ach + through(stats.annexes ?? []);
      const k = (stats.simTimeS * ach) / 3600 >= 1 ? exchange.now(ach).kCo2 * 3600 : ach; // the means of the run tell the exchange only after the air has been renewed once
      return volume && { volume, room: { co2: was?.means.co2 ?? 0, ageS: was?.means.age ?? 0, k: Math.max(k, 1e-4), peopleLh: people.reduce((sum, p) => sum + p.co2Lh, 0), volumeM3: Math.max(volumeM3, 1e-9) } };
    },
    setGrid(grid, next) {
      meta = grid.meta;
      people = peopleCells(grid, next);
      short = false;
      volumeM3 = grid.types.reduce((n, type) => n + (type === CELL.FLUID ? 1 : 0), 0) * meta.dx ** 3;
      air.setGrid({ dims: [meta.nx, meta.ny, meta.nz], dx: meta.dx, origin: meta.origin, sources: people.map((p) => ({ cells: p.source, co2Lh: p.co2Lh })), heads: people.map((p) => p.breath) });
      was = null;
      if (shown) { lastVolume = 0; clear(); }
    },
    tick() {
      const now = performance.now();
      if (!wanted) return;
      if (now - lastStats >= cfg.statsMs) { lastStats = now; void publish(); }
      if (shown && now - lastVolume >= cfg.refreshMs) { lastVolume = now; void refresh(); }
    },
    sync(state) {
      if (state.stats.step === 0 && step > 0) {
        step = 0;
        restart();
        air.reset();
        if (state.stats.air) store.setStats({ air: undefined });
        clear();
      }
      step = state.stats.step;
      const live = state.stats.state === 'running' || state.stats.state === 'converged';
      if (running && !live && step > 0 && wanted) settle();
      running = live;
      const need = state.display.air || state.report?.state === 'running' || state.project.objects.some(isPerson), moved = state.project !== project;
      project = state.project;
      if (need !== wanted) {
        wanted = need;
        if (!need) { air.enable(false, 0); restart(); if (state.stats.air) store.setStats({ air: undefined }); }
        else void publish();
      }
      if (state.display.air !== shown) {
        shown = state.display.air;
        if (!shown) return clear();
        draw();
        lastVolume = performance.now();
        void refresh();
      } else if (moved && shown) draw();
    },
    async check() {
      const f = await air.check({ extraS: 1800, ...exchange.now(store.bridge.getState().stats.ach), gain: 0.05 });
      return f;
    },
  };
}
