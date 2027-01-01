import physics from '../../../config/physics.json';
import { LIMITS, type Notice, type Project, type SimStats, type UiState } from '../../contracts';
import type { VoxelGrid, VoxelMeta } from '../../voxel/voxelizer';
import { cellBytes, type CoreStats, type HeatHeld, type SimSetup } from '../core/reference';
import { carryGpu } from '../carry/carry';
import { fillList, onlyPeople } from '../carry/fill';
import { buildRoom, type RoomModel } from '../core/room';
import { LbmSolver } from '../lbm/solver';
import { memoryMB } from '../meter';
import { createZoneLink } from '../zone/link';
import type { SlotFlux } from '../zone/flux';
import { zonesOf } from '../../zones/zone';
import { createReader, type Reader, type SliceData, type VolumeData } from './reader';

const run = physics.run, MB = 1024 * 1024, SPEED = { '1x': 1, '10x': 10, max: Infinity } as const;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface SimHost {
  device: GPUDevice;
  getState(): UiState;
  setStats(part: Partial<SimStats>, historyPoint?: boolean): void;
  notify(notice: Notice): void;
  frames(): number;
  onCore?(stats: CoreStats): void;
  onTick?(): void;
}
export interface FieldSlice extends SliceData { toMs: number }
export interface FieldVolume extends VolumeData { toMs: number }
export interface Sim {
  setGrid(grid: VoxelGrid, project: Project, renewed?: boolean): void; // renewed: new or opened project, the old state is not carried over
  command(cmd: 'run' | 'pause' | 'reset'): void; setHidden(hidden: boolean): void;
  slice(axis: 0 | 1 | 2, t: number): Promise<FieldSlice | null>;
  volume(maxCells: number): Promise<FieldVolume | null>;
  deposit(cells: Uint32Array): Promise<Float32Array | null>;
  probe(cell: number): Promise<{ tempC: number; speed: number; pm25: number } | null>;
  doors(): { surface: number; id: string }[]; // faces where air from a neighboring room enters
  held(): HeatHeld | null; // share of heat held back by the heater guard
  counts(): { simS: number; cellM3: number; cells: number; dust: CoreStats['dust'] } | null; // dust totals since the start, ug/m3 x cells
  poison(): void; dispose(): void;
}

const sameFluid = (a: SimSetup, b: SimSetup): boolean => a.dims.every((v, i) => v === b.dims[i]) && a.flags.every((v, i) => (v === 0) === (b.flags[i] === 0));

export function createSim(host: SimHost): Sim {
  const link = createZoneLink(host.device);
  let solver: LbmSolver | null = null, reader: Reader | null = null, setup: SimSetup | null = null, model: RoomModel | null = null;
  let thermo: boolean[] = [], intakeC: number[] = [];
  let state: SimStats['state'] = 'idle';
  let token = 0, perSubmit = 1, simTime = 0, autoPaused = false, warned = false, calm = 0, carrying = false, resume = false, fresh = false;
  let anchorReal = 0, anchorSim = 0, anchorFactor = 0, dxM = 1, meta: VoxelMeta | null = null, carryJob = 0;
  let placed: Project | null = null, waiting: (() => void) | null = null;
  let saved: { sim: number; tRef: number } | null = null, restores = 0;
  let last = { real: 0, sim: 0, frames: 0, stats: null as CoreStats | null };

  const active = () => state === 'running' || state === 'converged';
  const publish = (part: Partial<SimStats> = {}, point = false) =>
    host.setStats({ state, step: solver?.steps ?? 0, simTimeS: simTime, vramMB: memoryMB(host.device), ...part }, point);
  const stop = (next: SimStats['state'], part: Partial<SimStats> = {}) => { state = next; token++; publish({ realtimeFactor: 0, ...part }); };

  const warnOnce = () => { if (!warned) host.notify({ code: 'bigDeltaT', level: 'warn' }); warned = true; };

  const build = (keep = false) => {
    reader?.destroy();
    reader = null;
    const steps = keep ? solver?.steps ?? 0 : 0;
    if (!keep) solver?.destroy();
    solver = null;
    simTime = keep ? simTime : 0; perSubmit = 1; calm = 0; warned = false; saved = null; restores = 0;
    if (!setup) return;
    if (setup.flags.length * cellBytes(LbmSolver.preferHalf && host.device.features.has('shader-f16')) > LIMITS.vramBudgetMB * MB) return host.notify({ code: 'vramLimit', level: 'error' });
    solver = Object.assign(new LbmSolver(host.device, setup), { steps });
    reader = createReader(host.device, solver);
    const t = setup.t0, pm = setup.dust?.params.c0[0] ?? 0;
    publish({ meanTempC: t, minTempC: t, maxTempC: t, ach: model?.achInf ?? 0, meanPm25: pm, breathZonePm25: pm, settleRateMgM2h: 0, error: undefined });
  };

  const onStats = (s: CoreStats, now: number, flux: SlotFlux[] | null) => {
    if (!solver || !setup) return;
    host.onCore?.(s);
    const real = (now - last.real) / 1000, dSim = simTime - last.sim, frames = host.frames();
    const part: Partial<SimStats> = { realtimeFactor: real > 0 ? dSim / real : 0, fps: real > 0 ? Math.round((frames - last.frames) / real) : 0 };
    if (s.bad > 0) {
      if (saved && restores < run.maxRestores && solver.restore()) {
        restores++;
        const lost = simTime - saved.sim;
        simTime = saved.sim;
        setup.params.tRef = saved.tRef;
        solver.setParams(setup.params);
        last = { real: now, sim: simTime, frames, stats: last.stats };
        host.notify({ code: 'simRestored', level: 'warn', params: { seconds: Math.max(1, Math.round(lost)) } });
        return publish(part);
      }
      const error: Notice = { code: 'nanDetected', level: 'error' };
      host.notify(error);
      return stop('error', { ...part, error });
    }
    if (s.maxU > run.uWarn) warnOnce();
    const prev = last.stats;
    if (prev && dSim > 0) {
      const dEk = s.ek > 1e-12 ? Math.abs(s.ek - prev.ek) / s.ek : 0;
      calm = Math.max(Math.abs(s.meanT - prev.meanT), dEk) / dSim < run.convergeEps ? calm + 1 : 0;
    }
    last = { real: now, sim: simTime, frames, stats: s };
    setup.params.tRef = s.meanT;
    solver.setParams(setup.params);
    if (!saved || simTime - saved.sim >= run.checkpointS) {
      solver.checkpoint();
      saved = { sim: simTime, tRef: s.meanT };
      restores = 0;
    }
    Object.assign(part, { meanTempC: s.meanT, minTempC: s.minT, maxTempC: s.maxT });
    if (model) {
      const d = s.dust, fluid = Math.max(1, s.count - s.bad);
      part.meanPm25 = d.sum[0] / fluid;
      part.breathZonePm25 = d.breathN > 0 ? d.breathF / d.breathN : part.meanPm25;
      if (prev && dSim > 0) part.settleRateMgM2h = (((d.dep - prev.dust.dep) * model.cellM3) / 1000 / (dSim / 3600)) / Math.max(model.floorM2, 1e-9);
      part.ach = model.achInf + (s.portIn * model.flowPerLattice * 3600) / Math.max(model.volumeM3, 1e-9);
      let switched = false;
      model.heaters.forEach((h, k) => {
        if (h.thermostatC === undefined) return;
        const t = s.probes[h.probe], was = thermo[k] !== false;
        if (t === undefined) return;
        const hy = physics.room.thermostat.hysteresisK, now = h.cooling ? (was ? t > h.thermostatC : t >= h.thermostatC + hy) : was ? t < h.thermostatC : t <= h.thermostatC - hy;
        if (now !== was) { thermo[k] = now; switched = true; }
      });
      const fresh = model.fans.map((p) => s.probes[p] ?? s.meanT);
      const retune = fresh.some((t, k) => Math.abs(t - (intakeC[k] ?? Infinity)) > physics.room.purifier.retuneK);
      if (retune) intakeC = fresh;
      const moved = link.step(model, flux, s, dSim);
      part.annexes = link.stats(model, host.getState().stats.annexes);
      if (switched || retune || moved) {
        setup.surf = model.surfaces(thermo, intakeC);
        solver.setSurfaces(setup.surf);
        if (switched) calm = 0;
      }
    }
    if (state === 'running' && calm >= run.convergeCount) {
      state = 'converged';
      host.notify({ code: 'converged', level: 'info' });
    }
    publish(part, true);
  };

  const loop = async (mine: number) => {
    const active = solver;
    if (!active || !setup) return;
    const dt = setup.dt;
    anchorFactor = 0;
    last = { real: performance.now(), sim: simTime, frames: host.frames(), stats: last.stats };
    while (mine === token && solver === active) {
      const ui = host.getState(), factor = SPEED[ui.stats.speed];
      let k = perSubmit;
      if (factor !== Infinity) {
        if (factor !== anchorFactor) { anchorFactor = factor; anchorReal = performance.now(); anchorSim = simTime; }
        const due = ((performance.now() - anchorReal) / 1000) * factor - (simTime - anchorSim);
        if (due > 1) { anchorReal = performance.now(); anchorSim = simTime; }
        const allowed = Math.floor(Math.min(due, 1) / dt);
        if (allowed < 1) { await sleep(run.idleSleepMs); continue; }
        k = Math.min(k, allowed);
      }
      const ms = await active.submitSteps(k);
      if (mine !== token || solver !== active) return;
      simTime += k * dt;
      // ms also holds the drawing of a frame (one per ~33 ms), so it is no reason to take fewer steps: grow slowly while frames keep pace, halve above the budget
      if (k === perSubmit && ms <= run.submitTargetMs) perSubmit = Math.max(1, Math.min(run.maxStepsPerSubmit, Math.round((k * run.submitTargetMs) / Math.max(ms, 0.05))));
      else if (ms > run.submitBudgetMs) perSubmit = Math.max(1, Math.floor(perSubmit / 2));
      else if (k === perSubmit && (ms <= run.frameMs || (ui.stats.fps < run.minFps && !ui.settings.eco))) perSubmit = Math.min(run.maxStepsPerSubmit, Math.max(1, perSubmit + (ms <= run.frameMs ? 1 : -1) * Math.ceil(perSubmit * run.grow)));
      const now = performance.now();
      if (now - last.real >= run.statsMs) {
        const [stats, flux] = await Promise.all([active.readStats(), link.read()]);
        if (mine !== token || solver !== active) return;
        if (stats) onStats(stats, performance.now(), flux);
      }
      host.onTick?.();
      await sleep(ui.settings.eco ? Math.max(run.idleSleepMs, ms) : 0);
    }
  };

  const start = () => {
    if (carrying) { resume = true; return; }
    if (!solver || active() || state === 'error') return;
    state = 'running';
    calm = 0;
    if (model?.warn) warnOnce();
    publish();
    void loop(++token);
  };

  const adoptGrid = (grid: VoxelGrid, project: Project, renewed = false) => {
    const prevMeta = meta, people = solver && setup && placed && !renewed && meta?.dx === grid.meta.dx && onlyPeople(placed, project);
    waiting = people && carrying ? () => adoptGrid(grid, project) : null; // if the state is being carried over, the person is placed afterwards
    if (waiting) return;
    placed = project; dxM = grid.meta.dx; carryJob++;
    let next = buildRoom(grid, project, Infinity, zonesOf(project, model?.zones));
    if (solver && setup && (people || sameFluid(setup, next.setup)) && next.setup.dt >= setup.dt * (1 - 1e-9)) {
      const cells = people ? fillList(setup.dims, setup.flags, next.setup.flags) : null;
      next = buildRoom(grid, project, setup.dt, next.zones);
      if (next.heaters.length !== thermo.length) thermo = next.heaters.map((_, k) => !people || thermo[k] !== false);
      if (setup.dust && next.setup.dust) next.setup.dust.params.cRef = setup.dust.params.cRef;
      model = next;
      setup = { ...next.setup, surf: next.surfaces(thermo, intakeC), params: { ...next.setup.params, tRef: setup.params.tRef } };
      solver.setFlags(setup.flags); solver.setProbes(setup.probes ?? []); solver.setSurfaces(setup.surf);
      solver.setParams(setup.params); solver.setDust(setup.dust);
      if (cells?.length) { solver.fill(cells); saved = null; }
      [meta, calm] = [grid.meta, 0];
      if (carrying) {
        carrying = false;
        reader = createReader(host.device, solver);
        if (resume) start();
      }
      if (state === 'converged') { state = 'running'; publish(); }
      return;
    }
    const wasRunning = active() || (carrying && resume), from = !renewed && solver && setup && prevMeta && prevMeta.dx !== grid.meta.dx ? { solver, setup, prevMeta, simTime } : null;
    const adopt = () => { model = next; setup = next.setup; meta = grid.meta; thermo = next.heaters.map(() => true); intakeC = []; };
    stop('idle');
    if (!from) {
      carrying = false;
      if (next.zones.length) next = buildRoom(grid, project); // from the start: the neighboring room is in its initial state too
      adopt();
      build();
      if (wasRunning) start();
      return;
    }
    const after = () => { waiting?.(); if (resume) start(); };
    const job = carryJob, old = from.setup, ref = (s: SimSetup, m: VoxelMeta) => ({ dims: s.dims, dx: m.dx, origin: m.origin, flags: s.flags, dt: s.dt });
    carrying = true;
    resume = wasRunning;
    fresh = false;
    reader?.destroy();
    reader = null;
    adopt();
    build(true);
    const target = solver as LbmSolver | null, alive = () => job === carryJob && solver === target && !fresh;
    void (target && setup ? carryGpu(from.solver, target, ref(old, from.prevMeta), ref(setup, grid.meta), alive) : Promise.resolve(false)).then((done) => {
      from.solver.destroy();
      if (job !== carryJob) return;
      carrying = false;
      if (!done || !solver || !setup) { if (fresh) build(); return after(); }
      simTime = from.simTime;
      setup.params.tRef = old.params.tRef;
      if (setup.dust && old.dust) setup.dust.params.cRef = old.dust.params.cRef;
      solver.setParams(setup.params);
      last = { ...last, stats: null };
      publish();
      after();
    }, () => {
      from.solver.destroy();
      if (job !== carryJob) return;
      carrying = false;
      build();
      after();
    });
  };

  return {
    setGrid(grid, project, renewed) { adoptGrid(grid, project, renewed); publish({ annexes: link.stats(model, host.getState().stats.annexes) }); },
    command(cmd) {
      if (cmd === 'run') start();
      else if (cmd === 'pause') { resume = false; if (active()) stop('paused'); }
      else if (carrying) { resume = false; fresh = true; }
      else {
        thermo = thermo.map(() => true);
        model?.restart(); link.clear(); publish({ annexes: link.stats(model) });
        if (setup && model) setup.surf = model.surfaces(thermo, intakeC);
        stop('idle');
        build();
      }
      autoPaused = false;
    },
    setHidden(hidden) {
      if (hidden && active()) { stop('paused'); autoPaused = true; }
      else if (!hidden && autoPaused) { autoPaused = false; start(); }
    },
    async slice(axis, t) {
      if (!reader || !setup) return null;
      const n = setup.dims[axis], toMs = dxM / setup.dt;
      const data = await reader.slice(axis, 1 + Math.round(Math.min(1, Math.max(0, t)) * Math.max(0, n - 3)));
      return data && { ...data, toMs };
    },
    async volume(maxCells) {
      if (!reader || !setup) return null;
      const toMs = dxM / setup.dt, data = await reader.volume(maxCells);
      return data && { ...data, toMs };
    },
    deposit: async (cells) => (reader ? reader.deposit(cells) : null),
    async probe(cell) {
      if (!solver || !setup) return null;
      const c = (await reader?.cell(cell)) ?? null;
      return c && { tempC: c.t, speed: Math.hypot(...c.u) * (dxM / setup.dt), pm25: c.pm25 };
    },
    doors: () => (model?.supplies ?? []).map(({ surface, zone }) => ({ surface, id: zone.plan.annex.id })),
    held: () => last.stats?.heat ?? null, counts: () => (last.stats && model ? { simS: last.sim, cellM3: model.cellM3, cells: Math.max(1, last.stats.count - last.stats.bad), dust: last.stats.dust } : null), poison: () => solver?.poison(),
    dispose() {
      token++;
      reader?.destroy(); solver?.destroy();
      solver = null;
    },
  };
}
