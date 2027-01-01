import physics from '../../../config/physics.json';
import type { ComfortStats } from '../../contracts';
import { LbmSolver, type SolverExtra } from '../lbm/solver';
import type { ComfortLevels } from './ref';
import { ACC_WGSL, SCAN_WGSL, STATS_WGSL, VOLUME_WGSL } from './wgsl';

const cfg = physics.comfort, STRIDE = 32, MAX_U32 = 0xffffffff;
export interface ComfortGrid { dx: number; originY: number }
export interface ComfortVolume { dims: [number, number, number]; factor: number; data: Float32Array }
export interface Comfort {
  setGrid(grid: ComfortGrid): void;
  reset(): void;
  stats(): Promise<ComfortStats | null>;
  volume(maxCells: number, scan?: boolean): Promise<ComfortVolume | null>; // scan: means and surface temperatures instead of the zones
  fields(): Promise<{ flags: Uint32Array; cs: Float32Array; stats: ComfortStats; levels: ComfortLevels } | null>;
}

const toFloat = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0];

export function createComfort(device: GPUDevice): Comfort {
  const pipe = (code: string) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
  const pipes = { acc: pipe(ACC_WGSL), stats: pipe(STATS_WGSL), volume: pipe(VOLUME_WGSL), scan: pipe(SCAN_WGSL) };
  const read = GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST;
  let levels: ComfortLevels | null = null, grid: ComfortGrid | null = null, live: { solver: LbmSolver; cs: GPUBuffer; k: GPUBuffer } | null = null;
  let statBusy = false, volBusy = false, vol: { cells: GPUBuffer; stage: GPUBuffer; vp: GPUBuffer } | null = null;
  const out = device.createBuffer({ size: 40, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const outStage = device.createBuffer({ size: 40, usage: read });

  const writeK = () => {
    if (!live || !grid) return;
    const { solver, k } = live, [nx, ny, nz] = solver.setup.dims, g = grid;
    const j = (m: number) => Math.min(ny - 1, Math.max(0, Math.floor((m - g.originY) / g.dx)));
    const data = new ArrayBuffer(80);
    levels = { dims: [nx, ny, nz], ankle: j(cfg.ankleM), head: j(cfg.headM), top: j(cfg.topM), floor: j(g.dx * 0.5) };
    new Uint32Array(data, 0, 8).set([nx, ny, nz, solver.cells, levels.ankle, levels.head, levels.top, levels.floor]);
    new Float32Array(data, 32, 12).set([
      g.dx / solver.setup.dt, cfg.every * solver.setup.dt, cfg.tauS, 0,
      cfg.dr.tMaxC, cfg.dr.vMin, cfg.dr.exp, cfg.dr.a,
      cfg.dr.b, cfg.draftMaxPct, cfg.dtHeadC, cfg.floorMinC,
    ]);
    device.queue.writeBuffer(k, 0, data);
  };
  const bind = (pipeline: GPUComputePipeline, buffers: GPUBuffer[]) =>
    device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) });
  const run = (encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, buffers: GPUBuffer[], groups: [number, number, number]) => {
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind(pipeline, buffers));
    pass.dispatchWorkgroups(...groups);
    pass.end();
  };
  const statsOf = (v: Uint32Array): ComfortStats => {
    const pct = (a: number, b: number) => (b > 0 ? (100 * a) / b : 0);
    return {
      draftPct: pct(v[1], v[0]), draftMaxPct: toFloat(v[6]), stratPct: pct(v[3], v[2]), stratMaxC: toFloat(v[7]),
      floorPct: pct(v[5], v[4]), floorMinC: v[4] > 0 ? toFloat(v[8]) - 300 : 0, averagedS: Math.min(cfg.tauS, toFloat(v[9])),
    };
  };

  LbmSolver.attach.push((solver): SolverExtra => {
    const make = (size: number, usage: number) => device.createBuffer({ size, usage });
    const own = { solver, cs: make(solver.cells * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST), k: make(80, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST) };
    live = own;
    writeK();
    const [nx, ny, nz] = solver.setup.dims, groups: [number, number, number] = [Math.ceil(nx / 8), Math.ceil(ny / 8), Math.ceil(nz / 4)];
    return {
      bytes: own.cs.size + own.k.size,
      encode(encoder, steps) {
        if (steps % cfg.every !== 0) return;
        const cur = solver.current();
        run(encoder, pipes.acc, [own.k, cur.flags, own.cs, cur.macro, cur.t], groups);
      },
      destroy() {
        own.cs.destroy();
        own.k.destroy();
        if (live === own) live = null;
      },
    };
  });

  async function stats(): Promise<{ values: Uint32Array; solver: LbmSolver } | null> {
    if (statBusy || !live || !grid) return null;
    statBusy = true;
    const { solver, cs, k } = live, [nx, , nz] = solver.setup.dims;
    const init = new Uint32Array(10);
    init[8] = MAX_U32;
    device.queue.writeBuffer(out, 0, init);
    const encoder = device.createCommandEncoder();
    run(encoder, pipes.stats, [k, solver.current().flags, cs, out], [Math.ceil(nx / 8), Math.ceil(nz / 8), 1]);
    encoder.copyBufferToBuffer(out, 0, outStage, 0, 40);
    device.queue.submit([encoder.finish()]);
    try {
      await outStage.mapAsync(GPUMapMode.READ);
      const values = new Uint32Array(outStage.getMappedRange().slice(0));
      outStage.unmap();
      return { values, solver };
    } catch {
      return null;
    } finally {
      statBusy = false;
    }
  }

  return {
    setGrid(next) {
      grid = next;
      writeK();
    },
    reset() {
      if (!live) return;
      const encoder = device.createCommandEncoder();
      encoder.clearBuffer(live.cs);
      device.queue.submit([encoder.finish()]);
    },
    async stats() {
      const r = await stats();
      return r && statsOf(r.values);
    },
    async volume(maxCells, scan = false) {
      if (volBusy || !live || !grid) return null;
      volBusy = true;
      const { solver, cs, k } = live, [nx, ny, nz] = solver.setup.dims;
      const factor = Math.max(1, Math.ceil(Math.cbrt((nx * ny * nz) / maxCells) - 1e-9));
      const dims = [nx, ny, nz].map((n) => Math.ceil(n / factor)) as [number, number, number], bytes = dims[0] * dims[1] * dims[2] * STRIDE;
      if (!vol || vol.cells.size < bytes) {
        vol?.cells.destroy(); vol?.stage.destroy();
        vol = { cells: device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), stage: device.createBuffer({ size: bytes, usage: read }), vp: vol?.vp ?? device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }) };
      }
      const { cells, stage, vp } = vol;
      device.queue.writeBuffer(vp, 0, new Uint32Array([...dims, factor]));
      const encoder = device.createCommandEncoder();
      const cur = solver.current();
      run(encoder, scan ? pipes.scan : pipes.volume, [k, cur.flags, cs, cells, vp, ...(scan ? [cur.t] : [])], dims.map((n) => Math.ceil(n / 4)) as [number, number, number]);
      encoder.copyBufferToBuffer(cells, 0, stage, 0, bytes);
      device.queue.submit([encoder.finish()]);
      try {
        await stage.mapAsync(GPUMapMode.READ, 0, bytes);
        const data = new Float32Array(stage.getMappedRange(0, bytes).slice(0));
        stage.unmap();
        return { dims, factor, data };
      } catch {
        return null;
      } finally {
        volBusy = false;
      }
    },
    async fields() {
      if (!live) return null;
      const { solver, cs } = live, r = await stats();
      const stage = device.createBuffer({ size: cs.size, usage: read }), encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(cs, 0, stage, 0, cs.size);
      device.queue.submit([encoder.finish()]);
      await stage.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(stage.getMappedRange().slice(0));
      stage.destroy();
      return r && levels && { flags: solver.setup.flags, cs: data, stats: statsOf(r.values), levels };
    },
  };
}
