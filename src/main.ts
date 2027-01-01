import editor from '../config/editor.json';
import physics from '../config/physics.json';
import { createWarmStart, startAutoQuality } from './app/autoQuality';
import { createFields, type Fields } from './app/fields';
import { createShade } from './app/tree/shade';
import { QUALITY_DX, type Project, type Quality, type SimSpeed } from './contracts';
import { browserFiles, reportCsv, saveBlob } from './project/io';
import { createStore } from './project/store';
import { createAmbience } from './render/sky/sky';
import { createLampLights } from './render/living/lights';
import { createTree } from './render/outdoor/tree';
import { createAnnexLabels } from './render/annex/label';
import { createWeather } from './render/sky/weather';
import { createDims } from './render/dims/dims';
import { createPoseBar } from './render/people/poses';
import { airBefore } from './render/pick/pick';
import { createView, type View } from './render/view';
import type { VoxelGrid, VoxelMeta } from './voxel/voxelizer';
import { initGpu, watchDeviceLost } from './solver/gpu';
import { LbmSolver } from './solver/lbm/solver';
import { memoryMB, watchCard } from './solver/meter';
import { createSim, type Sim } from './solver/sim/controller';
import { onLang, t } from './i18n';
import { startState } from './templates/build';
import { mountUi } from './ui';
import { createVoxelClient } from './voxel/client';
import { createZones, type Zones } from './comfort/zones';
import { createAirZones, type AirZones } from './air/airZones';
import { createRecovery } from './recover/recover';
import { createReports, type Reports } from './report/report';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

let fields: Fields | null = null;
let view: View | null = null;
let sim: Sim | null = null;
let zones: Zones | null = null;
let airZones: AirZones | null = null;
let reports: Reports | null = null;
let lost = false; // the graphics device is gone: only loading the page again helps
const store = createStore({
  files: browserFiles, storage: localStorage, historyMax: physics.run.historyMax,
  onView: (kind) => view?.setView(kind), onSim: (cmd) => (lost && cmd === 'reset' ? location.reload() : sim?.command(cmd)),
  onProbe: (screen) => view?.probeAt(screen), onExport: (fmt) => void exportReport(fmt),
  onReport: (cmd) => (reports ? reports[cmd]() : cmd === 'make' ? store.notify({ code: 'webgpuMissing', level: 'error' }) : undefined),
  onPlace: (kind) => { view?.armPlacement(kind); return view !== null; }, start: startState(),
});

async function exportReport(fmt: 'csv' | 'png' | 'summary'): Promise<void> {
  if (fmt === 'csv') return saveBlob(t('file.report'), new Blob([reportCsv(store.bridge.getState())], { type: 'text/csv;charset=utf-8' }));
  const blob = await (fmt === 'summary' ? reports?.sheet() : view?.capture());
  if (blob) saveBlob(t(fmt === 'summary' ? 'file.summary' : 'file.image'), blob);
}
const { bridge } = store;
const { viewport } = mountUi(root, bridge);
const query = new URLSearchParams(location.search);
const mode = query.get('probe'), selftest = query.get('selftest');
if (query.has('f16')) LbmSolver.preferHalf = query.get('f16') !== '0';

async function startSelftest(which: string): Promise<void> {
  const gpu = await initGpu();
  if (!gpu.ok) return gpu.notices.forEach(store.notify);
  const { runSelftest } = await import('./solver/sim/selftest');
  await runSelftest(gpu.device, viewport, which, gpu.report.vendor);
}

function watchBattery(): void {
  type Battery = { charging: boolean; addEventListener(type: 'chargingchange', listener: () => void): void };
  const getBattery = (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery;
  if (!getBattery) return;
  void getBattery.call(navigator).then((battery) => {
    const apply = () => {
      if (battery.charging || bridge.getState().settings.eco) return;
      bridge.actions.setEco(true);
      store.notify({ code: 'ecoOnBattery', level: 'info' });
    };
    battery.addEventListener('chargingchange', apply);
    apply();
  });
}

async function startEditor(): Promise<void> {
  const restored = store.restore();
  const gpu = await initGpu();
  lost = !gpu.ok; // no GPU yet, for example the driver is still restarting: the restart button tries again
  const touch = window.matchMedia(editor.phone.touchQuery).matches, notices = gpu.notices.filter((n) => !touch || n.code !== 'gpuNotDiscrete'), showGpuNotices = () => notices.forEach(store.notify); // a phone has one graphics chip, nothing to choose
  if (touch) bridge.actions.setQuality(editor.phone.quality as Quality);
  if (!restored) showGpuNotices();
  else {
    const off = bridge.subscribe(() => {
      if (bridge.getState().notice?.code === 'autosaveRestored') return;
      off();
      if (bridge.getState().notice === null) showGpuNotices();
    });
  }
  const editorView = (view = await createView(viewport, gpu.ok ? gpu.device : undefined, {
    select: bridge.actions.select,
    dragStart: store.beginGesture,
    dragEnd: store.endGesture,
    moveItem: (selection, pos) => {
      if (selection.type === 'heater') bridge.actions.updateHeater(selection.id, { pos });
      else if (selection.type === 'object') bridge.actions.updateObject(selection.id, { pos });
    },
    moveOpening: (id, offset, wall) => bridge.actions.updateOpening(id, { offset, wall }),
    place: (kind, wall, along) => store.placeOpening(kind, wall, along),
    cancelPlace: bridge.actions.clearNotice,
    fieldPick: (ray) => fields?.pick(ray) ?? null,
    shellPick: (hit, ray) => { const cell = lastGrid ? airBefore(lastGrid, hit, ray, editor.shellPick.cells) : -1; return cell < 0 ? null : { cell, distance: hit.distance }; },
    probe: (screen, cell, deposit) => {
      const { type } = bridge.getState().selection;
      if (screen && (type === 'none' || type === 'env')) bridge.actions.select({ type: 'room' }); // clicked inside the room: the room panel opens at the bottom
      if (!screen || !sim) return store.setProbe(null);
      void sim.probe(cell).then((v) => store.setProbe(v && { screen, ...v, ...(deposit === undefined ? {} : { depositMgM2: deposit }) }));
    },
  }));
  const warm = createWarmStart();
  startAutoQuality(editorView, bridge, warm.active, touch);
  let meta: VoxelMeta | null = null;
  fields = createFields(editorView, store, () => sim, () => meta);
  const fieldsNow = fields;
  if (gpu.ok) {
    zones = createZones(gpu.device, editorView, store);
    airZones = createAirZones(gpu.device, editorView, store, () => sim?.doors() ?? []);
    reports = createReports({ view: editorView, store, zones, airZones, sim: () => sim, meta: () => meta, phone: touch });
    const recovery = createRecovery(sessionStorage), again = recovery.pending();
    watchDeviceLost(gpu.device, ({ params, ...notice }) => {
      const { reload, text } = recovery.lost(bridge.getState().report?.state === 'running'), error = { ...notice, params: { ...params, next: text } };
      store.autosave(); sim?.dispose();
      [lost, sim] = [true, null];
      store.setReport(null); store.setStats({ state: 'error', error }); store.notify(error);
      if (reload) setTimeout(() => location.reload(), editor.recover.waitS * 1000);
    });
    if (again) setTimeout(() => reports?.make());
    sim = createSim({
      device: gpu.device, getState: bridge.getState, setStats: store.setStats, notify: store.notify, frames: editorView.frames,
      onCore: (s) => { document.documentElement.dataset.core = JSON.stringify(s); },
      onTick: () => { fieldsNow.tick(); zones?.tick(); airZones?.tick(); },
    });
    document.addEventListener('visibilitychange', () => sim?.setHidden(document.hidden));
    watchBattery();
    if (gpu.report.nvidia) watchCard((card) => {
      const { stats } = bridge.getState(), vramMB = memoryMB(gpu.device);
      if (JSON.stringify(card) !== JSON.stringify(stats.gpu) || vramMB !== stats.vramMB) store.setStats({ gpu: card, vramMB });
    });
  }
  const ambience = createAmbience(editorView), weather = createWeather(editorView), lamps = createLampLights(editorView), tree = createTree(editorView), shade = createShade(editorView, store), labels = createAnnexLabels(editorView), dims = createDims(viewport, editorView, bridge.actions.updateOpening), poses = createPoseBar(viewport, editorView, bridge.actions.updateObject);
  let lastGrid: VoxelGrid | null = null;
  const voxels = createVoxelClient((grid, quality, ms, made) => {
    store.setCells(grid.meta.cells);
    meta = grid.meta;
    fieldsNow.setNote('sun', ambience.update(bridge.getState().project, (lastGrid = grid)));
    zones?.setGrid(grid.meta);
    airZones?.setGrid(grid, bridge.getState().project);
    sim?.setGrid(grid, made, made === bridge.getState().project && store.renewed());
    fieldsNow.setGrid(grid);
    fieldsNow.refresh();
    editorView.setVoxels(quality === 'high' || quality === 'ultra' ? null : grid);
    document.documentElement.dataset.voxelMs = ms.toFixed(1);
  });
  let project: Project | null = null, quality: Quality | null = null, selection = bridge.getState().selection, eco: boolean | null = null, renamed = false;
  const sync = () => {
    const state = bridge.getState();
    if (state.project !== project || state.selection !== selection) editorView.update(state.project, state.selection);
    if (state.project !== project || state.selection !== selection || renamed) { dims.sync(state.project, state.selection); poses.sync(state.project, state.selection); }
    if (state.project !== project || renamed) fieldsNow.setNote('sun', ambience.update(state.project, lastGrid));
    const was = warm.active(), target = warm.quality(state);
    if (was && target !== quality && state.notice?.code === 'converged') bridge.actions.clearNotice();
    const pace: SimSpeed = state.report?.state === 'running' ? 'max' : warm.active() && state.settings.quality === 'ultra' ? 'max' : state.settings.timeScale === 'sec' ? '1x' : state.settings.timeScale === 'hour' ? '10x' : 'max';
    if (state.stats.speed !== pace) return bridge.actions.setSpeed(pace);
    fieldsNow.setNote('warm', warm.active() ? t('warm.note', { now: t(`quality.${target}`), cm: Math.round(QUALITY_DX[target] * 100), q: t(`quality.${state.settings.quality}`) }) : null);
    if (state.project !== project || target !== quality) voxels.request(state.project, target);
    if (state.settings.eco !== eco) editorView.setEco(state.settings.eco);
    const rich = !state.settings.eco && state.settings.quality !== 'low';
    editorView.setShadows(rich);
    ambience.setShadows(rich);
    editorView.setField(Object.values(state.layers).some(Boolean));
    editorView.setShowVoxels(state.settings.showVoxels);
    editorView.setRenderScale(touch ? editor.phone.renderScale : editor.field.renderScale[state.settings.quality]);
    fieldsNow.sync(state);
    zones?.sync(state);
    airZones?.sync(state);
    const running = state.stats.state === 'running' || state.stats.state === 'converged';
    lamps.sync(state.project);
    weather.sync(state.project, running, state.settings.eco);
    tree.sync(state.project, running, state.settings.eco);
    shade.sync(state.project);
    labels.sync(state);
    ({ project, selection } = state);
    quality = target;
    ({ eco } = state.settings);
    renamed = false;
  };
  bridge.subscribe(sync);
  onLang(() => { renamed = true; sync(); fieldsNow.refresh(); editorView.invalidate(); });
  sync();
  setInterval(store.autosave, editor.autosaveMs);
  window.addEventListener('pagehide', store.autosave);
  Object.assign(window, { airflow: { bridge, frames: editorView.frames, poison: () => sim?.poison(), place: store.placeOpening, look: editorView.look, sim: () => sim, weather, comfort: () => zones?.check(), air: () => airZones?.check(), report: () => reports?.facts() } });
}

if (selftest) void startSelftest(selftest);
else if (mode) void import('./dev/probe').then(({ mountProbe }) => mountProbe({ root: viewport, notify: store.notify, mode }));
else void startEditor();
