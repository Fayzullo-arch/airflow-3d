import type { Project, UiActions, UiBridge, UiState } from '../contracts';

export interface MockBridge extends UiBridge {
  patch(part: Partial<UiState>): void;
}

const project: Project = {
  version: 2,
  room: { shape: { kind: 'rect', w: 4, d: 5 }, height: 2.7, wallMaterial: 'brick', wallThickness: 0.3 },
  openings: [],
  heaters: [],
  objects: [],
  env: { outdoorTempC: -5, indoorStartC: 20, windSpeed: 2, infiltrationAch: 0.5, pm25: 35, pm10: 50, indoorSource: { on: false, mgPerH: 0 } },
};

const initial: UiState = {
  project,
  selection: { type: 'none' },
  stats: {
    state: 'idle', quality: 'medium', speed: '1x', realtimeFactor: 0, step: 0, simTimeS: 0, fps: 0, cells: 0, vramMB: 0,
    meanTempC: 20, minTempC: 20, maxTempC: 20, ach: 0, meanPm25: 0, breathZonePm25: 0, settleRateMgM2h: 0,
  },
  layers: { temperature: true, velocity: false, dust: false },
  slice: { axis: 'y', t: 0.5 },
  canUndo: false,
  canRedo: false,
  areaM2: 20,
  walls: [{ lengthM: 4 }, { lengthM: 5 }, { lengthM: 4 }, { lengthM: 5 }],
  history: [],
  notice: null,
  scale: { temperature: { auto: true, min: 15, max: 25 }, velocity: { auto: true, min: 0, max: 0.5 }, dust: { auto: true, min: 0, max: 100 } },
  display: { scalar: 'slice', flow: 'arrows', isoTempC: 18, isoPm25: -1, isoHot: true, isoCold: true, deposit: 'off', depositSpan: 'now', depositHot: true, comfort: false, air: false },
  settings: { quality: 'medium', autoQuality: true, eco: false, showVoxels: false, timeScale: 'sec', cleaning: { on: false, everyWeeks: 2 } },
  clockS: 0,
  report: null,
  probe: null,
};

export function createMockBridge(): MockBridge {
  let state = initial;
  const listeners = new Set<() => void>();
  const patch = (part: Partial<UiState>) => {
    state = { ...state, ...part };
    listeners.forEach((listener) => listener());
  };
  const implemented: Partial<UiActions> = {
    clearNotice: () => patch({ notice: null }),
    select: (selection) => patch({ selection }),
    setQuality: (quality) => patch({ settings: { ...state.settings, quality } }),
    setAutoQuality: (autoQuality) => patch({ settings: { ...state.settings, autoQuality } }),
    setEco: (eco) => patch({ settings: { ...state.settings, eco } }),
    setTimeScale: (timeScale) => patch({ settings: { ...state.settings, timeScale } }),
    setCleaning: (p) => patch({ settings: { ...state.settings, cleaning: { ...state.settings.cleaning, ...p } } }),
    setLayer: (layer, on) => patch({ layers: { ...state.layers, [layer]: on } }),
    setSlice: (axis, t) => patch({ slice: { axis, t } }),
  };
  const actions = new Proxy(implemented, {
    get: (target, name) => target[name as keyof UiActions] ?? (() => undefined),
  }) as UiActions;
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    actions,
    patch,
  };
}
