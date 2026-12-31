import { Color, SRGBColorSpace, type Ray } from 'three/webgpu';
import maps from '../../config/colormaps.json';
import editor from '../../config/editor.json';
import physics from '../../config/physics.json';
import { bodyCells } from '../air/cells';
import { TIME_SCALE_S, type Layer, type UiState, type Vec3 } from '../contracts';
import type { Store } from '../project/store';
import { lutIndex, lutOf } from '../render/colormaps';
import { createFieldLayer } from '../render/field/fieldLayer';
import { conformSpots, createDepositLayer, createIsoLayer, FACE_DIRS, type DepositSpot } from '../render/field/surfaceLayers';
import { deviceOutlets } from '../render/devices/devices';
import { createCleaner } from '../render/devices/robot';
import { createParticleLayer } from '../render/field/particleLayer';
import type { View } from '../render/view';
import { windCapped } from '../solver/fans/vent';
import { ventText } from '../solver/fans/notes';
import type { Sim } from '../solver/sim/controller';
import { curtainCovers } from '../geometry/objects';
import { ceilingOf, shapeToPoints } from '../geometry/shape';
import { dec, spanText, t } from '../i18n';
import { AUX, CELL, type VoxelGrid, type VoxelMeta } from '../voxel/voxelizer';
import type { IsoBand, IsoTone, VolumeRequest, VolumeResult } from './volumeWorker';

const mg = (v: number): string => (v >= editor.deposit.wholeFromMgM2 ? String(Math.round(v)) : dec(Number(v.toPrecision(2))));
const AXIS = { x: 0, y: 1, z: 2 } as const, LAYERS: Layer[] = ['temperature', 'velocity', 'dust'], CLEANED = ['sofa', 'armchair', 'bed', 'table', 'bench', 'nightstand', 'dresser', 'kitchen'], STRIDE = 8;
export interface Fields { setNote(key: 'sun' | 'warm', text: string | null): void; setGrid(grid: VoxelGrid): void; refresh(): void; tick(): void; sync(state: UiState): void; pick(ray: Ray): { cell: number; distance: number; deposit?: number } | null }

function modeOf(s: UiState) {
  const scalar = s.layers.temperature ? 'temperature' : s.layers.dust ? 'dust' : null, iso = s.display.scalar === 'iso';
  const particles = s.layers.velocity && s.display.flow === 'particles', arrows = s.layers.velocity && !particles;
  return { sliceScalar: iso ? null : scalar, isoScalar: iso ? scalar : null, arrows, particles } as const;
}

export function createFields(view: View, store: Store, sim: () => Sim | null, meta: () => VoxelMeta | null): Fields {
  const tones = editor.volume.isoTemp, SLOTS: IsoTone[] = ['hot', 'warm', 'cold', 'cool'];
  const slices = createFieldLayer(), isos = SLOTS.map((_, k) => createIsoLayer(tones.renderOrder + (k % 2))), particles = createParticleLayer(), deposit = createDepositLayer(), cleaner = createCleaner();
  view.overlay.add(slices.group, ...isos.map((iso) => iso.mesh), particles.mesh, deposit.group, cleaner.group);
  let spots: { list: Uint32Array; slot: Uint32Array; face: Uint8Array; cell: Uint32Array; side: Uint8Array; grid: VoxelMeta } | null = null, depositBusy = false, building: VoxelMeta | null = null;
  let depositMg: Float32Array | null = null, voxels: VoxelGrid | null = null, lastRaw: Float32Array | null = null, painted = 0;
  const cleanOn = (s: UiState) => s.settings.cleaning.on && s.display.deposit !== 'off';
  const blocked = (x: number, z: number) => {
    if (!voxels) return false;
    const { nx, ny, dx, origin } = voxels.meta;
    return voxels.types[Math.floor((x - origin[0]) / dx) + nx * (1 + ny * Math.floor((z - origin[2]) / dx))] !== CELL.FLUID;
  };
  const worker = new Worker(new URL('./volumeWorker.ts', import.meta.url), { type: 'module' });
  const state = () => store.bridge.getState();
  const busy = { slice: false, volume: false }, dirty = { slice: false, volume: false }, last = { slice: 0, volume: 0, deposit: 0 };
  let sourcesOf: UiState['project'] | null = null, key = '', tRange: [number, number] = [editor.scale.temperature.min, editor.scale.temperature.max], animating = false;
  let job: { id: number; grid: VoxelMeta; dims: [number, number, number]; factor: number; toMs: number; layer: Layer | null } | null = null;
  const push = (layer: Layer, range: [number, number]) => store.setScaleRange(layer, range[0], range[1]);
  const count = () => editor.particles.count[state().settings.quality];
  const notes: { iso: string | null; deposit: string | null; hot: string | null; clean: string | null; gap: (() => string) | null; heat: string | null; vent: string | null; sun: string | null; wind: string | null; warm: string | null } = { iso: null, deposit: null, hot: null, clean: null, gap: null, heat: null, vent: null, sun: null, wind: null, warm: null };
  const showNotes = () => {
    const rows = [notes.warm, notes.heat, notes.sun, notes.wind, notes.vent, notes.iso, notes.deposit, notes.hot, notes.clean, notes.gap?.() ?? null].flatMap((row) => (row === null ? [] : row.split('\n')));
    view.note(rows.length ? rows.map((row) => `<div class="view-note-row">${row}</div>`).join('') : null);
  };
  const tempNote = (bands: IsoBand[]) => {
    const rows = (['hot', 'cold'] as const).flatMap((tone, k) => {
      const main = bands.find((b) => b.tone === tone), soft = bands.find((b) => b.tone === SLOTS[2 * k + 1]);
      if (!main || !soft) return [];
      const bar = `<span class="view-note-bar" style="background:linear-gradient(to right, ${tones.color[soft.tone as 'warm']}, ${tones.color[tone]})"></span>`;
      return [bar + t(`iso.note.${tone}`, { a: dec(main.level, 1), b: dec(soft.level, 1), share: Math.round(tones.share * 100), min: dec(main.real[0], 1), max: dec(main.real[1], 1) })];
    });
    return rows.length ? rows.join('\n') : t('iso.note.pick');
  };
  const isoNote = (r: { level: number; share: number; real: [number, number] }, auto: boolean) => {
    const digits = r.real[1] - r.real[0] < editor.volume.isoDust.fineSpan ? 2 : 1;
    const p = { level: dec(r.level, digits), share: Math.round(r.share * 100), min: dec(r.real[0], digits), max: dec(r.real[1], digits) };
    return t(r.share <= 0 ? 'iso.note.none' : auto ? 'iso.note.auto' : 'iso.note.manual', p);
  };

  const refreshSlice = async (): Promise<void> => {
    const s = state(), m = modeOf(s), engine = sim(), grid = meta();
    if (!engine || !grid || (!m.sliceScalar && !m.arrows)) {
      slices.clear();
      return view.invalidate();
    }
    if (busy.slice) { dirty.slice = true; return; }
    busy.slice = true;
    const slice = await engine.slice(AXIS[s.slice.axis], s.slice.t);
    busy.slice = false;
    if (modeOf(state()).sliceScalar !== m.sliceScalar || modeOf(state()).arrows !== m.arrows) return void refreshSlice();
    if (slice && meta() === grid && slice.w * slice.h * STRIDE === slice.data.length) {
      const ranges = slices.update({ slice, meta: grid, scalar: m.sliceScalar, arrows: m.arrows, scale: s.scale, maxArrows: editor.field.arrows[s.settings.quality] });
      LAYERS.forEach((layer) => { const r = ranges[layer]; if (r) push(layer, r); });
      view.invalidate();
    }
    if (dirty.slice) { dirty.slice = false; void refreshSlice(); }
  };

  const refreshVolume = async (): Promise<void> => {
    const s = state(), m = modeOf(s), engine = sim(), grid = meta();
    if (!engine || !grid || (!m.isoScalar && !m.particles)) {
      isos.forEach((iso) => iso.clear());
      particles.clear();
      notes.iso = null;
      showNotes();
      return view.invalidate();
    }
    if (busy.volume) { dirty.volume = true; return; }
    busy.volume = true;
    const volume = await engine.volume(editor.volume.maxCells);
    if (!volume || meta() !== grid) { busy.volume = false; return; }
    const layer = m.isoScalar;
    job = { id: (job?.id ?? 0) + 1, grid, dims: volume.dims, factor: volume.factor, toMs: volume.toMs, layer };
    const request: VolumeRequest = {
      id: job.id, dims: volume.dims, factor: volume.factor, data: volume.data, origin: grid.origin, dx: grid.dx, toMs: volume.toMs,
      iso: layer ? { layer, channel: layer === 'dust' ? 1 : 0, level: layer === 'dust' ? s.display.isoPm25 : s.display.isoTempC, scale: s.scale[layer], auto: layer === 'dust' && s.display.isoPm25 < 0, hot: s.display.isoHot, cold: s.display.isoCold } : null,
      flow: m.particles ? { scale: s.scale.velocity, temperature: s.scale.temperature } : null,
    };
    worker.postMessage(request, [volume.data.buffer]);
  };

  worker.onmessage = ({ data: r }: MessageEvent<VolumeResult>) => {
    busy.volume = false;
    const m = modeOf(state());
    if (job && r.id === job.id && meta() === job.grid) {
      if (r.iso && job.layer && m.isoScalar === job.layer) {
        const [lo, hi] = r.iso.range, bands = r.iso.bands, lut = lutOf(job.layer);
        isos.forEach((iso, slot) => {
          const b = bands.find((band) => band.tone === SLOTS[slot] || (slot === 0 && band.tone === 'dust'));
          if (!b) return iso.clear();
          if (b.tone !== 'dust') return iso.update(b.positions, b.normals, b.vertices, new Color(tones.color[b.tone]), tones.opacity[b.tone]);
          const k = lutIndex(Math.min(b.level, lo + (hi - lo) * editor.volume.isoDust.maxShade), lo, hi);
          iso.update(b.positions, b.normals, b.vertices, new Color().setRGB(lut[k] / 255, lut[k + 1] / 255, lut[k + 2] / 255, SRGBColorSpace));
        });
        push(job.layer, r.iso.range);
        notes.iso = job.layer === 'dust' ? isoNote(bands[0], state().display.isoPm25 < 0) : tempNote(bands);
      } else {
        isos.forEach((iso) => iso.clear());
        notes.iso = null;
      }
      showNotes();
      if (r.flow && m.particles) {
        tRange = r.flow.tRange;
        particles.setVolume({ dims: job.dims, factor: job.factor, data: r.data, toMs: job.toMs }, job.grid, r.flow.fluid, r.flow.weight);
        if (!animating) particles.step(0, count(), tRange);
        push('velocity', r.flow.range);
        push('temperature', r.flow.tRange);
      } else particles.clear();
      view.invalidate();
    }
    if (dirty.volume) { dirty.volume = false; void refreshVolume(); }
  };
  const buildSpots = async (grid: VoxelGrid): Promise<void> => {
    const { nx, ny, dx, origin } = grid.meta, n = grid.types.length, list: number[] = [], slot: number[] = [], places: DepositSpot[] = [], kinds: number[] = [], sides: number[] = [], items = state().project.objects;
    const room = state().project.room, points = shapeToPoints(room.shape), ceiling = ceilingOf(room), far = dx * editor.deposit.rayCells;
    const shell = (c: Vec3, d: Vec3): number | null => {
      if (d[1] !== 0) return d[1] > 0 ? ceiling.heightAt(c[0], c[2]) - c[1] : c[1];
      let best = Infinity;
      points.forEach((a, e) => {
        const b = points[(e + 1) % points.length], ex = b[0] - a[0], ez = b[1] - a[1], den = d[0] * ez - d[2] * ex, qx = a[0] - c[0], qz = a[1] - c[2];
        if (Math.abs(den) < 1e-12) return;
        const along = (qx * ez - qz * ex) / den, s = (qx * d[2] - qz * d[0]) / den;
        if (along > 0 && s >= 0 && s <= 1) best = Math.min(best, along);
      });
      return best <= far ? best : null;
    };
    const steps = [-1, 1, -nx, nx, -nx * ny, nx * ny], back = editor.deposit.rayBack * dx, sub = Math.max(1, Math.min(editor.deposit.subMax, Math.ceil(dx / editor.deposit.subM - 1e-6)));
    const curtains = state().project.objects.filter((o) => o.kind === 'curtain'), reach = editor.curtainGap, front = reach + editor.devices.tulle.depthM + editor.deposit.liftM, onBody = bodyCells(state().project);
    let t0 = performance.now();
    for (let i = 0; i < n; i++) {
      if (performance.now() - t0 > editor.deposit.sliceMs) {
        t0 = await new Promise<number>((r) => setTimeout(() => r(performance.now())));
        if (voxels !== grid) return;
      }
      if (grid.types[i] !== CELL.FLUID) continue;
      const c: Vec3 = [origin[0] + ((i % nx) + 0.5) * dx, origin[1] + ((Math.floor(i / nx) % ny) + 0.5) * dx, origin[2] + (Math.floor(i / (nx * ny)) + 0.5) * dx];
      for (let f = 0; f < 6; f++) {
        const j = i + steps[f], kind = j >= 0 && j < n ? grid.types[j] : CELL.FLUID;
        const d = FACE_DIRS[f], draped = d[1] === 0 && kind !== CELL.FLUID && kind !== CELL.SOLID && curtains.some((o) => curtainCovers(o, c[0] + d[0] * dx, c[1], c[2] + d[2] * dx, reach + dx));
        if (kind === CELL.FLUID || (kind === CELL.PORT && !draped) || onBody(kind, grid.aux[j] & AUX.INDEX)) continue;
        if (list[list.length - 1] !== i) list.push(i);
        const carpet = f === 2 && (grid.aux[i] & AUX.CARPET) !== 0;
        const isShell = !carpet && (kind === CELL.WALL || kind === CELL.GLASS || kind === CELL.DOOR || kind === CELL.PORT);
        const hit = isShell ? shell(c, d) : null, along = hit === null ? dx / 2 : draped ? hit - front : hit;
        const owner = f === 2 && kind === CELL.SOLID ? items[(grid.aux[j] & AUX.INDEX) - 1]?.kind : undefined;
        const parts = isShell ? [] : conformSpots(c, f, dx, back, far, kind === CELL.SOLID && !carpet && f === 2 ? sub : 1, view.surfaceHit);
        for (const p of parts.length ? parts : [{ x: c[0] + d[0] * along, y: c[1] + d[1] * along, z: c[2] + d[2] * along }]) {
          kinds.push(f !== 2 ? 0 : kind === CELL.WALL ? 1 : owner && CLEANED.includes(owner) ? 2 : 0);
          sides.push(f !== 2 && !draped ? 1 : 0);
          slot.push(list.length - 1);
          places.push({ cell: i, face: f, ...p });
        }
      }
    }
    spots = { list: Uint32Array.from(list), slot: Uint32Array.from(slot), face: Uint8Array.from(places, (p) => p.face), cell: Uint32Array.from(places, (p) => p.cell), side: Uint8Array.from(sides), grid: grid.meta };
    deposit.setSpots(places, dx);
    cleaner.setSpots(Float32Array.from(places, (p) => p.x), Float32Array.from(places, (p) => p.z), Uint8Array.from(kinds));
    lastRaw = null;
  };

  const paint = () => {
    const s = state(), mode = s.display.deposit, current = spots, raw = lastRaw;
    if (!raw || !current || mode === 'off') return;
    const k = s.stats.simTimeS > 0 ? current.grid.dx / 1000 / s.stats.simTimeS : 0;
    depositMg = Float32Array.from(current.slot, (slot, q) => Math.max(0, raw[7 * slot + 1 + current.face[q]] * k * cleaner.age(q, s.clockS)));
    let shown = depositMg;
    if (mode === 'coat') {
      let sum = 0, n = 0;
      depositMg.forEach((v, q) => { if (current.side[q]) { sum += v; n++; } });
      const cut = n ? (sum / n) * editor.deposit.wallShow : 0;
      shown = depositMg.map((v, q) => (current.side[q] && v < cut ? 0 : v));
    }
    const r = deposit.update(shown, mode === 'coat', s.display.depositHot ? (v) => t('deposit.peak', { value: mg(v) }) : null), range = r?.range, when = spanText(s.clockS);
    const bar = `<span class="view-note-bar" style="background:linear-gradient(to right, ${(mode === 'coat' ? ['#ffffff00', editor.deposit.coatColor] : maps.dust).join(', ')})"></span>`;
    notes.deposit = range ? `${bar}${t(mode === 'coat' ? 'deposit.coatLegend' : 'deposit.legend', { when, min: mg(range[0]), max: mg(range[1]) })}` : t('deposit.empty', { when });
    notes.hot = r && r.hot !== null ? `<span class="view-note-bar" style="background:${editor.deposit.hot.bg}"></span>${t('deposit.hot', { share: Math.round(editor.deposit.hot.share * 100), min: mg(r.hot) })}` : null;
    const done = cleaner.last();
    notes.clean = !cleanOn(s) ? null : t(done === null ? 'clean.wait' : 'clean.note', { every: s.settings.cleaning.everyWeeks, ago: spanText(s.clockS - (done ?? 0)) });
    showNotes();
    view.invalidate();
  };

  const refreshDeposit = async (): Promise<void> => {
    const engine = sim(), grid = meta();
    if (state().display.deposit !== 'off' && voxels && voxels.meta === grid && spots?.grid !== grid) {
      if (building === grid) return;
      building = grid;
      await buildSpots(voxels).finally(() => { building = null; });
      if (meta() !== grid) return;
    }
    if (state().display.deposit === 'off' || !engine || !spots || spots.grid !== grid) {
      deposit.clear();
      depositMg = null;
      notes.deposit = notes.hot = notes.clean = null;
      lastRaw = null;
      showNotes();
      return view.invalidate();
    }
    if (depositBusy) return;
    depositBusy = true;
    const current = spots, raw = await engine.deposit(current.list);
    depositBusy = false;
    if (!raw || spots !== current || state().display.deposit === 'off') return;
    lastRaw = raw;
    paint();
  };

  const pace = () => {
    const f = state().stats.realtimeFactor, scale = state().settings.timeScale;
    return scale !== 'sec' ? editor.motion.scalePace[scale] : f <= 1 ? Math.max(editor.motion.minPace, f) : 1 + Math.log2(f);
  };
  const animate = (s: UiState) => {
    const m = modeOf(s), on = (m.particles || m.arrows || (s.display.deposit !== 'off' && s.display.depositHot) || cleanOn(s)) && (s.stats.state === 'running' || s.stats.state === 'converged');
    if (on === animating) return;
    animating = on;
    view.setAnimator(on ? (dt) => {
      const k = dt * pace(), now = modeOf(state());
      if (now.particles) particles.step(k, count(), tRange);
      if (now.arrows) slices.advance(k);
      const st = state(), every = st.settings.cleaning.everyWeeks * TIME_SCALE_S.week, at = performance.now();
      if (cleaner.tick(cleanOn(st) && spots !== null, st.clockS, every, TIME_SCALE_S[st.settings.timeScale], blocked) && at - painted > editor.robot.paintMs) { painted = at; paint(); }
    } : null);
  };

  return {
    setNote(key, text) { if (text !== notes[key]) { notes[key] = text; showNotes(); } },
    setGrid(grid) {
      voxels = grid;
      const tight = grid.meta.gaps.filter((g) => g.cells < editor.gap.minCells).sort((a, b) => a.m - b.m), narrow = tight[0], count = tight.length;
      notes.gap = narrow ? () => t('gap.note', { count, cm: Math.round(narrow.m * 100), cells: narrow.cells }) + (state().settings.quality === 'high' || state().settings.quality === 'ultra' ? '' : t('gap.hint')) : null;
      showNotes();
      spots = null;
      void refreshDeposit();
    },
    refresh() {
      void refreshSlice();
      void refreshVolume();
      void refreshDeposit();
    },
    tick() {
      const now = performance.now(), slow = state().settings.eco ? 2 : 1;
      if (now - last.slice >= editor.field.refreshMs * slow) { last.slice = now; void refreshSlice(); }
      if (now - last.volume >= editor.volume.refreshMs * slow) { last.volume = now; void refreshVolume(); }
      if (now - last.deposit >= editor.deposit.refreshMs * slow) { last.deposit = now; void refreshDeposit(); }
    },
    sync(s) {
      animate(s);
      const limit = physics.room.heaterLimit, held = sim()?.held(), heat = held && held.open >= limit.warnShare ? `<span class="view-note-warn">${t(s.project.objects.some((o) => o.kitchen?.hob.on) ? 'hood.limited' : 'heater.limited', { from: limit.maxC - limit.bandK, max: s.stats.maxTempC.toFixed(0), pct: Math.round(held.all * 100) })}</span>` : null;
      const vent = ventText(s.project, s.stats.meanTempC);
      const wind = windCapped(s.project) ? t('wind.capped', { cap: physics.room.vent.portCapMs }) : null;
      if (heat !== notes.heat || vent !== notes.vent || wind !== notes.wind) { notes.heat = heat; notes.vent = vent; notes.wind = wind; showNotes(); }
      if (!cleanOn(s)) cleaner.tick(false, 0, 1, 1, blocked);
      if (s.project !== sourcesOf) { sourcesOf = s.project; particles.setSources(deviceOutlets(s.project)); }
      const next = JSON.stringify([s.layers, s.slice, s.display, s.settings.cleaning, LAYERS.map((l) => (s.scale[l].auto ? 'auto' : [s.scale[l].min, s.scale[l].max]))]);
      if (next === key) return;
      key = next;
      void refreshSlice();
      void refreshVolume();
      void refreshDeposit();
    },
    pick(ray) {
      const plane = slices.pick(ray), hit = depositMg && spots ? deposit.pick(ray) : null;
      if (!hit || !depositMg || !spots || (plane && plane.distance < hit.distance)) return plane;
      return { cell: spots.cell[hit.index], distance: hit.distance, deposit: depositMg[hit.index] };
    },
  };
}
