import editor from '../../config/editor.json';
import { LIMITS, TIME_SCALE_S, type DisplaySpec, type Layer, type Notice, type Opening, type Project, type ScaleSpec, type Selection, type SimStats, type UiActions, type UiBridge, type UiState, type Vec2 } from '../contracts';
import { validateProject } from '../geometry/objects';
import { setCorners } from '../corners/fit';
import { fitCeiling, fitCorners, polygonArea, roundM, roundShape } from '../geometry/shape';
import { t } from '../i18n';
import { templateProject, type StartState } from '../templates/build';
import * as edits from './edits';
import { isAbort, parseProject, serialize, type FileIo } from './io';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export type PlaceKind = Opening['kind'] | 'kitchen' | 'annex';
export interface StoreDeps {
  files?: FileIo; storage?: StorageLike; historyMax?: number; now?(): number;
  onView?(view: 'top' | 'side' | 'orbit'): void; onSim?(cmd: 'run' | 'pause' | 'reset'): void;
  onProbe?(screen: Vec2): void; onExport?(fmt: 'csv' | 'png' | 'summary'): void; onReport?(cmd: 'make' | 'close'): void;
  onPlace?(kind: PlaceKind): boolean;
  start?: StartState;
}
export interface Store {
  bridge: UiBridge;
  beginGesture(): void;
  endGesture(): void;
  notify(notice: Notice): void;
  setCells(cells: number): void;
  setStats(part: Partial<SimStats>, historyPoint?: boolean): void;
  setProbe(probe: UiState['probe']): void;
  setReport(report: UiState['report']): void;
  setScaleRange(layer: Layer, min: number, max: number): void;
  placeOpening(kind: PlaceKind, wall: number, along: number): void;
  renewed(): boolean; // new or opened project (true once)
  autosave(): boolean;
  restore(): boolean;
}

export function ultraBlock(s: UiState): Notice | null {
  const { room } = s.project, ceiling = room.ceiling ?? { kind: 'flat' }, volume = s.areaM2 * (room.height + (ceiling.kind === 'flat' ? 0 : ceiling.rise));
  if (s.settings.eco) return { code: 'ultraEco', level: 'warn' };
  return volume > LIMITS.ultraVolumeM3 + 1e-6 ? { code: 'ultraTooBig', level: 'warn', params: { max: LIMITS.ultraVolumeM3, volume: Math.round(volume) } } : null;
}

function guardUltra(s: UiState): UiState {
  const notice = s.settings.quality === 'ultra' ? ultraBlock(s) : null;
  return notice ? { ...s, notice, settings: { ...s.settings, quality: 'high' }, stats: { ...s.stats, quality: 'high' } } : s;
}

function derive(project: Project): Pick<UiState, 'project' | 'areaM2' | 'walls'> {
  const { points, walls } = edits.geometryOf(project);
  return { project, areaM2: Number(polygonArea(points).toFixed(2)), walls: walls.map((w) => ({ lengthM: roundM(w.length) })) };
}

function keepSelection(project: Project, s: Selection): Selection {
  if (s.type === 'none' || s.type === 'room' || s.type === 'env') return s;
  if (s.type === 'openings') return project.openings.some((o) => s.kind === 'all' || o.kind === s.kind) ? s : { type: 'room' };
  const list = s.type === 'opening' ? project.openings : s.type === 'heater' ? project.heaters : s.type === 'annex' ? project.annexes ?? [] : project.objects;
  return list.some((item) => item.id === s.id) ? s : { type: 'none' };
}

export function createStore(deps: StoreDeps = {}): Store {
  const listeners = new Set<() => void>();
  const past: string[] = [];
  const future: string[] = [];
  let gesture: string | null = null;
  let dirty = false, renewed = false, tick: number | null = null;
  const active = (s: SimStats['state']) => s === 'running' || s === 'converged';
  let state: UiState = {
    ...derive(deps.start?.project ?? edits.newProject()),
    selection: deps.start?.selection ?? { type: 'room' },
    stats: {
      state: 'idle', quality: 'medium', speed: '1x', realtimeFactor: 0, step: 0, simTimeS: 0, fps: 0, cells: 0, vramMB: 0,
      meanTempC: editor.env.indoorStartC, minTempC: editor.env.indoorStartC, maxTempC: editor.env.indoorStartC,
      ach: 0, meanPm25: 0, breathZonePm25: 0, settleRateMgM2h: 0,
    },
    layers: deps.start?.layers ?? { temperature: true, velocity: false, dust: false },
    slice: { axis: 'y', t: 0.5 },
    canUndo: false,
    canRedo: false,
    history: [],
    notice: null,
    scale: editor.scale as Record<Layer, ScaleSpec>,
    display: { ...(editor.display as DisplaySpec), ...deps.start?.display },
    settings: { quality: 'medium', autoQuality: true, eco: false, showVoxels: false, timeScale: 'sec', cleaning: { on: false, everyWeeks: editor.robot.everyWeeks as 2 } },
    clockS: 0,
    report: null,
    probe: null,
  };

  const set = (part: Partial<UiState>) => {
    state = guardUltra({ ...state, ...part, canUndo: past.length > 0 || gesture !== null, canRedo: future.length > 0 });
    listeners.forEach((listener) => listener());
  };
  const notify = (notice: Notice) => set({ notice });
  const push = (snapshot: string) => {
    past.push(snapshot);
    if (past.length > LIMITS.undoSteps) past.shift();
    future.length = 0;
  };
  const roomNow = (): Selection => (state.selection.type === 'room' || state.selection.type === 'openings' ? state.selection : { type: 'room' }); // the bottom panel stays as it was on load
  const replace = (project: Project, part: Partial<UiState> = {}) => {
    dirty = true;
    set({ ...derive(project), selection: keepSelection(project, part.selection ?? state.selection), ...('notice' in part ? { notice: part.notice } : {}) });
  };
  const apply = (edit: edits.Edit) => {
    if ('error' in edit) return notify(edit.error);
    const error = validateProject(edit.project);
    if (error) return notify(error);
    const before = JSON.stringify(state.project), after = JSON.stringify(edit.project);
    if (before === after) return edit.select ? set({ selection: edit.select }) : undefined;
    if (gesture === null) push(before);
    replace(edit.project, { selection: edit.select, notice: edit.notice ?? null });
  };
  const start = (project: Project, select: Selection) => {
    const was = state.project;
    apply({ project, select });
    renewed ||= state.project !== was;
  };
  const addPerson = (catalogId?: string) => {
    apply(edits.addObject(state.project, 'person', catalogId));
    if (state.project.objects.some((o) => o.kind === 'person') && !state.display.air) set({ display: { ...state.display, air: true } }); // adding a person shows the unhealthy air layer
  };
  const travel = (from: string[], to: string[]) => {
    const snapshot = from.pop();
    if (snapshot === undefined) return;
    to.push(JSON.stringify(state.project));
    replace(JSON.parse(snapshot) as Project, { notice: null });
  };

  const actions: UiActions = {
    updateRoom: (p) => {
      const from = p.corners ? setCorners(state.project, p.corners) : state.project, room = { ...from.room, ...p, shape: from.room.shape, corners: from.room.corners };
      apply({ project: edits.refit({ ...from, room: fitCeiling({ ...room, height: roundM(room.height), wallThickness: roundM(room.wallThickness) }) }) });
    },
    setShape: (shape) => apply({ project: edits.refit({ ...state.project, room: fitCorners({ ...state.project.room, shape: roundShape(shape) }) }) }),
    setShapeKind: (kind) => apply(edits.setShapeKind(state.project, kind)),
    addOpening: (kind) => (deps.onPlace?.(kind) ? notify({ code: 'pickWall', level: 'info' }) : apply(edits.addOpening(state.project, kind))),
    updateOpening: (id, p) => apply(edits.updateOpening(state.project, id, p)),
    updateOpenings: (kind, p) => apply(edits.updateOpenings(state.project, kind, p)),
    addHeater: (kind, catalogId) => apply(edits.addHeater(state.project, kind, catalogId)),
    updateHeater: (id, p) => apply(edits.updateHeater(state.project, id, p)),
    updateHeaters: (group, p) => apply(edits.updateHeaters(state.project, group, p)),
    addObject: (kind, catalogId) => (kind === 'kitchen' && deps.onPlace?.(kind) ? notify({ code: 'pickWall', level: 'info' }) : kind === 'person' ? addPerson(catalogId) : apply(edits.addObject(state.project, kind, catalogId))),
    updateObject: (id, p) => apply(edits.updateObject(state.project, id, p)),
    addAnnex: (place, wall) => (place === 'side' && wall === undefined && deps.onPlace?.('annex') ? notify({ code: 'pickWall', level: 'info' }) : apply(edits.setAnnex(state.project, place, wall))),
    updateAnnex: (id, p) => apply(edits.changeAnnex(state.project, id, p)),
    select: (selection) => set({ selection: keepSelection(state.project, selection) }),
    remove: (selection) => apply(edits.removeSelection(state.project, selection)),
    setEnv: (p) => apply({ project: edits.setEnv(state.project, p) }),
    clearNotice: () => set({ notice: null }),
    undo: () => travel(past, future),
    redo: () => travel(future, past),
    save: () => {
      void deps.files?.save(t('file.project'), serialize(state.project)).then(
        () => notify({ code: 'saveOk', level: 'info' }),
        (error) => { if (!isAbort(error)) notify({ code: 'loadFailed', level: 'error' }); },
      );
    },
    load: () => {
      void deps.files?.open().then(parseProject).then(
        (project) => {
          push(JSON.stringify(state.project));
          renewed = true;
          replace(project, { selection: roomNow(), notice: null });
        },
        (error) => { if (!isAbort(error)) notify({ code: 'loadFailed', level: 'error' }); },
      );
    },
    newProject: (kind) => start(edits.newProject(kind), { type: 'room' }),
    openTemplate: (kind) => start(templateProject(kind), { type: 'none' }),
    sim: (cmd) => deps.onSim?.(cmd),
    setSpeed: (speed) => set({ stats: { ...state.stats, speed } }),
    setQuality: (quality) => set({ settings: { ...state.settings, quality, autoQuality: quality === 'ultra' ? false : state.settings.autoQuality }, stats: { ...state.stats, quality } }),
    setAutoQuality: (autoQuality) => set({ settings: { ...state.settings, autoQuality } }),
    setEco: (eco) => set({ settings: { ...state.settings, eco } }),
    setCleaning: (p) => set({ settings: { ...state.settings, cleaning: { ...state.settings.cleaning, ...p } } }),
    setTimeScale: (timeScale) => set({ settings: { ...state.settings, timeScale }, stats: { ...state.stats, speed: timeScale === 'sec' ? '1x' : timeScale === 'hour' ? '10x' : 'max' } }),
    setLayer: (layer, on) => {
      const layers = { ...state.layers, [layer]: on };
      if (on && layer === 'temperature') layers.dust = false;
      if (on && layer === 'dust') layers.temperature = false;
      const shown = state.display.deposit === 'off' ? (editor.dustDeposit as DisplaySpec['deposit']) : state.display.deposit;
      const deposit = on && layer === 'dust' ? { deposit: shown, depositHot: true } : on && layer === 'temperature' ? { deposit: 'off' as const, depositHot: false } : {};
      set({ layers, display: { ...state.display, ...deposit }, probe: null });
    },
    setSlice: (axis, t) => set({ slice: { axis, t: Math.min(1, Math.max(0, t)) }, probe: null }),
    setScale: (layer, p) => {
      const next = { ...state.scale[layer], ...p };
      if (!(next.max > next.min)) next.max = next.min + editor.field.minSpan[layer];
      set({ scale: { ...state.scale, [layer]: next } });
    },
    setShowVoxels: (showVoxels) => set({ settings: { ...state.settings, showVoxels } }),
    setDisplay: (p) => {
      const mid = (layer: Layer) => Number(((state.scale[layer].min + state.scale[layer].max) / 2).toFixed(1));
      const start = p.scalar === 'iso' && state.display.scalar !== 'iso' ? { isoTempC: mid('temperature'), isoPm25: editor.volume.isoDust.autoLevel } : {};
      set({ display: { ...state.display, ...start, ...p }, probe: null });
    },
    setView: (view) => deps.onView?.(view),
    probeAt: (screen) => (screen ? deps.onProbe?.(screen) : set({ probe: null })),
    exportReport: (fmt) => deps.onExport?.(fmt),
    makeReport: () => deps.onReport?.('make'),
    closeReport: () => deps.onReport?.('close'),
  };

  return {
    bridge: {
      getState: () => state,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
      actions,
    },
    beginGesture: () => { gesture ??= JSON.stringify(state.project); },
    endGesture: () => {
      const start = gesture;
      gesture = null;
      if (start !== null && start !== JSON.stringify(state.project)) push(start);
      set({});
    },
    notify,
    setCells: (cells) => { if (cells !== state.stats.cells) set({ stats: { ...state.stats, cells } }); },
    setStats: (part, historyPoint = false) => {
      const stats = { ...state.stats, ...part };
      if (!('error' in part) && stats.state !== 'error') delete stats.error;
      const now = (deps.now ?? (() => performance.now()))(), scale = state.settings.timeScale, run = tick !== null && active(stats.state) && active(state.stats.state);
      const passed = scale === 'sec' ? stats.simTimeS - state.stats.simTimeS : run ? ((now - (tick ?? now)) / 1000) * TIME_SCALE_S[scale] : 0;
      const clockS = stats.step === 0 ? 0 : Math.max(0, state.clockS + passed);
      tick = now;
      const fresh = stats.step === 0 ? [] : state.history.filter((p) => p.t <= clockS);
      const point = { t: clockS, tempC: stats.meanTempC, pm25: stats.meanPm25 };
      set({ stats, clockS, history: historyPoint ? [...fresh, point].slice(-(deps.historyMax ?? 600)) : fresh });
    },
    setProbe: (probe) => set({ probe }),
    setReport: (report) => set({ report }),
    placeOpening: (kind, wall, along) => apply(kind === 'annex' ? edits.setAnnex(state.project, 'side', wall) : kind === 'kitchen' ? edits.placeKitchen(state.project, wall, along) : edits.placeOpening(state.project, kind, wall, along)),
    setScaleRange: (layer, min, max) => {
      const now = state.scale[layer];
      if (!now.auto || (now.min === min && now.max === max)) return;
      set({ scale: { ...state.scale, [layer]: { auto: true, min, max } } });
    },
    renewed: () => { const was = renewed; renewed = false; return was; },
    autosave: () => {
      if (!dirty || !deps.storage) return false;
      deps.storage.setItem(editor.autosaveKey, serialize(state.project));
      dirty = false;
      return true;
    },
    restore: () => {
      try {
        const text = deps.storage?.getItem(editor.autosaveKey);
        if (!text) return false;
        replace(parseProject(text), { selection: roomNow(), notice: { code: 'autosaveRestored', level: 'info' } });
        dirty = false;
        return true;
      } catch {
        return false;
      }
    },
  };
}
