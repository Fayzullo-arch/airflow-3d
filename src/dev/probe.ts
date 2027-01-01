import physics from '../../config/physics.json';
import type { Notice } from '../contracts';
import { createSliceView } from './sliceProbe';
import { describeAdapter, initGpu, requestAdapter, watchDeviceLost } from '../solver/gpu';
import { BYTES_PER_CELL, LbmProbe, benchmark, cellCount, cpuStep, initEquilibrium, type Grid } from '../solver/lbmProbe';
import { fileApiSupport, openText, saveText } from '../project/io';

export interface ProbeHost { root: HTMLElement; notify(notice: Notice): void; mode: string | null }
type Result = Record<string, unknown>;
type BatteryNavigator = { getBattery?: () => Promise<{ charging: boolean; level: number }> };

const cfg = physics.probe;
const omega = 1 / cfg.tau;
const grids = cfg.grids as unknown as Record<'verify' | 'low' | 'medium' | 'high', Grid>;
const round = (value: number, digits = 1) => Number(value.toFixed(digits));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function watchJank() {
  let lastTimer = performance.now(), lastFrame = lastTimer;
  let timerLagMaxMs = 0, frameGapMaxMs = 0, longFrames = 0, frames = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    timerLagMaxMs = Math.max(timerLagMaxMs, now - lastTimer - 20);
    lastTimer = now;
  }, 20);
  let raf = requestAnimationFrame(function tick(now) {
    const gap = now - lastFrame;
    frameGapMaxMs = Math.max(frameGapMaxMs, gap);
    if (gap > 100) longFrames++;
    frames++;
    lastFrame = now;
    raf = requestAnimationFrame(tick);
  });
  return () => {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    return { timerLagMaxMs: round(timerLagMaxMs), frameGapMaxMs: round(frameGapMaxMs), longFrames, frames, hidden: document.hidden };
  };
}

async function power(): Promise<Result> {
  const battery = await (navigator as BatteryNavigator).getBattery?.();
  return battery ? { charging: battery.charging, level: battery.level } : { charging: 'unknown' };
}

async function verify(device: GPUDevice): Promise<Result> {
  const grid = grids.verify;
  const gpu = new LbmProbe(device, grid, omega, cfg.lidU);
  await gpu.submitSteps(cfg.verifySteps);
  const got = await gpu.read();
  gpu.destroy();
  let a = initEquilibrium(grid), b: Float32Array = new Float32Array(a.length);
  for (let step = 0; step < cfg.verifySteps; step++) {
    cpuStep(grid, a, b, omega, cfg.lidU);
    [a, b] = [b, a];
  }
  let maxDiff = 0;
  for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - got[i]));
  return { steps: cfg.verifySteps, maxAbsDiff: maxDiff, ok: maxDiff < cfg.verifyTolerance };
}

async function bench(device: GPUDevice, name: 'low' | 'medium' | 'high', seconds: number): Promise<Result> {
  const grid = grids[name];
  const stopJank = watchJank();
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  const probe = new LbmProbe(device, grid, omega, cfg.lidU);
  const r = await benchmark(probe, cfg.submitTargetMs, seconds);
  const validation = await device.popErrorScope();
  const oom = await device.popErrorScope();
  const bytes = probe.bytes;
  probe.destroy();
  return {
    grid: grid.join('x'),
    cells: cellCount(grid),
    stepsPerS: round(r.stepsPerS),
    stepsPerSFirst: round(r.stepsPerSFirst),
    stepsPerSLast: round(r.stepsPerSLast),
    stepsPerSubmit: r.stepsPerSubmit,
    submitMsAvg: round(r.submitMsAvg),
    submitMsMax: round(r.submitMsMax),
    mlups: round((r.stepsPerS * cellCount(grid)) / 1e6),
    bytesPerCell: BYTES_PER_CELL,
    trafficGBs: round((r.stepsPerS * cellCount(grid) * BYTES_PER_CELL) / 1e9, 2),
    vramMB: round(bytes / 2 ** 20),
    oneBufferMB: round(bytes / 2 ** 21),
    error: validation?.message ?? oom?.message ?? null,
    jank: stopJank(),
  };
}

function countColors(canvas: HTMLCanvasElement): number {
  const copy = document.createElement('canvas');
  copy.width = 32;
  copy.height = 12;
  const ctx = copy.getContext('2d');
  if (!ctx) return -1;
  ctx.drawImage(canvas, 0, 0, copy.width, copy.height);
  const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
  const seen = new Set<number>();
  for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  return seen.size;
}

async function threeShare(device: GPUDevice, canvas: HTMLCanvasElement): Promise<Result> {
  const grid = grids.medium;
  device.pushErrorScope('validation');
  const probe = new LbmProbe(device, grid, omega, cfg.lidU);
  let out: Result;
  try {
    const view = await createSliceView(canvas, device, grid[0], grid[1]);
    let frames = 0, colors = 0;
    if (view.target) {
      for (let i = 0; i < 40; i++) {
        const encoder = device.createCommandEncoder();
        probe.encodeSteps(encoder, 50);
        probe.encodeSlice(encoder);
        encoder.copyBufferToBuffer(probe.slice, 0, view.target, 0, probe.slice.size);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        view.render();
        colors = Math.max(colors, countColors(canvas));
        frames++;
        await sleep(33);
      }
    }
    out = { sharedDevice: view.sharedDevice, bufferShared: !!view.target, reason: view.reason, frames, steps: probe.steps, distinctColors: colors };
  } catch (error) {
    out = { sharedDevice: false, bufferShared: false, reason: String(error) };
  }
  const validation = await device.popErrorScope();
  out.validationError = validation?.message ?? null;
  out.ok = out.sharedDevice === true && out.bufferShared === true && !validation;
  return out;
}

async function lostTest(device: GPUDevice, notify: (notice: Notice) => void): Promise<Result> {
  let shown: Notice | null = null;
  watchDeviceLost(device, ({ params, ...notice }) => { shown = { ...notice, params: { ...params, next: '' } }; notify(shown); });
  device.destroy();
  const info = await device.lost;
  await sleep(0);
  return { reason: info.reason, notice: shown };
}

async function run(host: ProbeHost, mode: string, canvas: HTMLCanvasElement, show: (r: Result) => void): Promise<void> {
  const result: Result = { mode, userAgent: navigator.userAgent, dpr: devicePixelRatio, power: await power(), fileApi: fileApiSupport() };
  const low = await requestAdapter('low-power');
  result.lowPowerAdapter = low ? describeAdapter(low) : null;
  const gpu = await initGpu('high-performance');
  if (!gpu.ok) {
    gpu.notices.forEach(host.notify);
    result.webgpu = false;
    return show(result);
  }
  gpu.notices.forEach(host.notify);
  result.adapter = gpu.report;
  result.sameAdapterForLowPower = !!low && low.info.vendor === gpu.report.vendor && low.info.device === gpu.report.device;
  show(result);
  const { device } = gpu;
  const all = mode === 'all';
  if (all || mode === 'bench') {
    result.verify = await verify(device);
    show(result);
    for (const name of ['low', 'medium', 'high'] as const) {
      result[name] = await bench(device, name, cfg.benchSeconds);
      show(result);
    }
    result.three = await threeShare(device, canvas);
    show(result);
  }
  if (all || mode === 'stress') {
    result.stress = await bench(device, 'high', cfg.stressSeconds);
    show(result);
  }
  if (all || mode === 'stress' || mode === 'lost') result.deviceLost = await lostTest(device, host.notify);
  result.powerEnd = await power();
  show(result);
}

export function mountProbe(host: ProbeHost): void {
  const box = document.createElement('div');
  box.className = 'probe';
  const row = document.createElement('div');
  row.className = 'row';
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const pre = document.createElement('pre');
  pre.id = 'probe-result';
  const fsLog: Result = {};
  let last: Result = {};
  const show = (result: Result) => {
    last = result;
    pre.textContent = JSON.stringify({ ...result, fs: fsLog }, null, 1);
  };
  const button = (label: string, onClick: () => void) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.onclick = onClick;
    row.appendChild(el);
  };
  const go = (mode: string) => () => { location.search = `?probe=${mode}`; };
  const guard = (key: string, task: () => Promise<unknown>) => () => {
    void task().then((value) => { fsLog[key] = value; }, (error) => { fsLog[key] = `xato: ${String(error)}`; }).then(() => show(last));
  };
  button('Adapter', go('info'));
  button('Measure', go('bench'));
  button('Load 60 s', go('stress'));
  button('Full', go('all'));
  button('device.lost', go('lost'));
  button('Save test', guard('save', () => saveText('airflow-probe.json', pre.textContent ?? '')));
  button('Load test', guard('open', async () => { const r = await openText(); return { via: r.via, chars: r.text.length }; }));
  box.append(row, canvas, pre);
  host.root.appendChild(box);
  box.dataset.status = 'idle';
  if (!host.mode) return show({ fileApi: fileApiSupport() });
  box.dataset.status = 'running';
  run(host, host.mode, canvas, show).then(
    () => { box.dataset.status = 'done'; },
    (error) => { box.dataset.status = 'error'; show({ ...last, error: String(error) }); },
  );
}
