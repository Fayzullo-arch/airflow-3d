import { Color } from 'three/webgpu';
import editor from '../../config/editor.json';
import physics from '../../config/physics.json';
import type { UiState } from '../contracts';
import type { VolumeRequest, VolumeResult } from '../app/volumeWorker';
import type { Store } from '../project/store';
import { createIsoLayer } from '../render/field/surfaceLayers';
import type { View } from '../render/view';
import { createComfort, type ComfortVolume } from '../solver/comfort/comfort';
import { comfortRef } from '../solver/comfort/ref';
import type { VoxelMeta } from '../voxel/voxelizer';

export interface Zones {
  setGrid(meta: VoxelMeta): void;
  tick(): void;
  sync(state: UiState): void;
  scan(maxCells: number): Promise<ComfortVolume | null>; // means for the conclusion
  averagedS(): Promise<number>; // how long the means have been collected, read from the GPU now
  check(): Promise<{ gpu: unknown; cpu: unknown } | null>;
}

export function createZones(device: GPUDevice, view: View, store: Store): Zones {
  const cfg = editor.comfort, lim = physics.comfort, comfort = createComfort(device);
  const layers = cfg.tones.map((_, k) => createIsoLayer(cfg.renderOrder + k)), colors = cfg.tones.map((c) => new Color(c));
  const levels: [number, number][] = [[0, lim.draftMaxPct], [1, lim.dtHeadC], [2, 0]];
  view.overlay.add(...layers.map((layer) => layer.mesh));
  const worker = new Worker(new URL('../app/volumeWorker.ts', import.meta.url), { type: 'module' });
  let meta: VoxelMeta | null = null, on = false, busy = false, id = 0, lastStats = 0, lastVolume = 0, step = 0;

  const hide = () => { layers.forEach((layer) => layer.clear()); view.invalidate(); };
  worker.onmessage = ({ data: r }: MessageEvent<VolumeResult>) => {
    busy = false;
    if (!on || r.id !== id || !r.comfort) return;
    r.comfort.forEach((band, k) => layers[k].update(band.positions, band.normals, band.vertices, colors[k], cfg.opacity));
    view.invalidate();
  };
  const refresh = async () => {
    if (busy || !meta || !on) return;
    busy = true;
    const v = await comfort.volume(editor.volume.maxCells), grid = meta;
    if (!v || !grid || !on) { busy = false; return; }
    const request: VolumeRequest = { id: ++id, dims: v.dims, factor: v.factor, data: v.data, origin: grid.origin, dx: grid.dx, toMs: 1, iso: null, flow: null, comfort: levels };
    worker.postMessage(request, [v.data.buffer]);
  };
  const publish = async () => {
    const stats = await comfort.stats();
    if (stats && store.bridge.getState().stats.step > 0) store.setStats({ comfort: stats });
  };

  return {
    setGrid(next) {
      meta = next;
      comfort.setGrid({ dx: next.dx, originY: next.origin[1] });
      if (on) { lastVolume = 0; hide(); }
    },
    tick() {
      const now = performance.now();
      if (now - lastStats >= cfg.statsMs) { lastStats = now; void publish(); }
      if (on && now - lastVolume >= cfg.refreshMs) { lastVolume = now; void refresh(); }
    },
    sync(state) {
      if (state.stats.step === 0 && step > 0) {
        comfort.reset();
        if (state.stats.comfort) store.setStats({ comfort: undefined });
        if (on) hide();
      }
      step = state.stats.step;
      if (state.display.comfort === on) return;
      on = state.display.comfort;
      if (!on) return hide();
      lastVolume = performance.now();
      void refresh();
    },
    scan: (maxCells) => comfort.volume(maxCells, true),
    averagedS: async () => (await comfort.stats())?.averagedS ?? 0,
    async check() {
      const f = await comfort.fields(), s = await comfort.volume(Infinity, true);
      let scan = 0; // largest difference between the scan and the same cells read directly
      if (f && s) for (let i = 0; i < f.flags.length; i++) for (let a = 0; a < 3; a++) scan = Math.max(scan, Math.abs(s.data[8 * i + a] - ((f.flags[i] & 7) === 0 && f.cs[4 * i + 3] > 0 ? f.cs[4 * i + a] : 0)));
      return f && { gpu: f.stats, cpu: comfortRef(f.flags, f.cs, f.levels), scan: s && { maxDiff: scan, cells: s.data.length / 8, air: s.data.reduce((n, v, i) => n + (i % 8 === 3 ? v : 0), 0) } };
    },
  };
}
