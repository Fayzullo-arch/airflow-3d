import physics from '../../../config/physics.json';
import { Q } from '../lbmProbe';
import { DSURF_STRIDE, SURF_STRIDE, cellsOf, heatHeld, startT, type CoreParams, type CoreStats, type DustSetup, type SimSetup } from '../core/reference';
import { wallPass } from '../walls/gpu';
import { fillWgsl } from '../carry/fill';
import { DUST_WGSL, carryWgsl } from './dust';
import { STATS_WGSL, TEMP_WGSL, flowWgsl } from './shaders';

const { tBad, uBad } = physics.run;
const SURF_CAPACITY = 4096 * SURF_STRIDE * 4, DSURF_CAPACITY = 4096 * DSURF_STRIDE * 4, UNIFORM_BYTES = 112;
const STATS_BYTES = 80, PARTS = 64, PROBES = 16, TOTAL_BYTES = STATS_BYTES + PROBES * 4;
export type FieldName = 'h' | 't' | 'macro' | 'dust' | 'acc';
export interface SolverExtra { bytes: number; encode(encoder: GPUCommandEncoder, steps: number): void; changed?(): void; fill?(encoder: GPUCommandEncoder, list: GPUBuffer, groups: number): void; destroy(): void }
const word = new Float32Array(1), bits = new Uint32Array(word.buffer);
export function toHalf(value: number): number {
  word[0] = value;
  const x = bits[0], sign = (x >>> 16) & 0x8000, exp = ((x >>> 23) & 0xff) - 112, man = x & 0x7fffff;
  if (exp >= 31) return sign | 0x7c00 | (exp === 143 && man ? 0x200 : 0);
  if (exp <= 0) return exp < -10 ? sign : sign + ((((man | 0x800000) >>> (1 - exp)) + 0x1000) >>> 13);
  return sign + (exp << 10) + ((man + 0x1000) >>> 13);
}
export const fromHalf = (h: number): number => { const e = (h >>> 10) & 31, m = h & 1023; return (h & 0x8000 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15)); };

export class LbmSolver {
  static preferHalf = physics.run.halfFloat;
  static readonly attach: ((solver: LbmSolver) => SolverExtra)[] = [];
  private extra: SolverExtra[] = [];
  private flagData = new Uint32Array(0);
  readonly cells: number;
  readonly half: boolean;
  bytes: number;
  steps = 0;
  private readonly h: [GPUBuffer, GPUBuffer];
  private readonly t: [GPUBuffer, GPUBuffer];
  private readonly macro: GPUBuffer;
  private readonly flags: GPUBuffer;
  private readonly surf: GPUBuffer;
  private readonly uniform: GPUBuffer;
  private readonly small: GPUBuffer[];
  private readonly staging: GPUBuffer;
  private readonly c: [GPUBuffer, GPUBuffer];
  private readonly acc: GPUBuffer;
  private readonly dsurf: GPUBuffer;
  private readonly pipes: Record<'flow' | 'temp' | 'dust' | 'row' | 'part' | 'total', GPUComputePipeline>;
  private readonly binds: Record<'flow' | 'temp' | 'total', [GPUBindGroup, GPUBindGroup]> & { part: GPUBindGroup; row: [GPUBindGroup, GPUBindGroup][]; dust: [GPUBindGroup, GPUBindGroup][] };
  private readonly groups: [number, number, number];
  private params: CoreParams;
  private dust: DustSetup | undefined;
  private cur = 0;
  private curC = 0;
  private reading = false;
  private probeCount = 0;
  private readonly backup: GPUBuffer[];
  private saved: { cur: number; curC: number; steps: number } | null = null;
  private carryPipes: GPUComputePipeline[] | null = null;
  private fillPipe: GPUComputePipeline | null = null;
  private readonly carryUniform: GPUBuffer;

  constructor(private readonly device: GPUDevice, readonly setup: SimSetup) {
    const n = (this.cells = cellsOf(setup));
    const [nx, ny, nz] = setup.dims;
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const make = (size: number) => device.createBuffer({ size, usage });
    const hBytes = Math.ceil((Q * n * ((this.half = LbmSolver.preferHalf && device.features.has('shader-f16')) ? 2 : 4)) / 4) * 4;
    this.h = [make(hBytes), make(hBytes)];
    this.t = [make(n * 4), make(n * 4)];
    this.macro = make(n * 16);
    this.flags = make(n * 4);
    this.surf = make(Math.max(setup.surf.byteLength, SURF_CAPACITY));
    const rows = make(ny * nz * STATS_BYTES), parts = make(PARTS * STATS_BYTES), total = make(TOTAL_BYTES), probeCells = make(PROBES * 4);
    this.c = [make(n * 8), make(n * 8)];
    this.acc = make(n * 16);
    this.dsurf = make(DSURF_CAPACITY);
    this.uniform = device.createBuffer({ size: UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.carryUniform = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.staging = device.createBuffer({ size: TOTAL_BYTES, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.small = [rows, parts, total, this.uniform, this.staging, probeCells, this.carryUniform];
    this.backup = [make(hBytes), make(n * 4), make(n * 16), make(n * 8), make(n * 16)];
    this.setProbes(setup.probes ?? []);
    this.bytes = [...this.h, ...this.t, ...this.c, this.acc, this.dsurf, this.macro, this.flags, this.surf, ...this.small, ...this.backup].reduce((sum, b) => sum + b.size, 0);
    const t0 = startT(setup);
    device.queue.writeBuffer(this.t[0], 0, t0);
    device.queue.writeBuffer(this.t[1], 0, t0);
    if (setup.dust) {
      const [f0, c0] = setup.dust.params.c0, start = new Float32Array(2 * n);
      for (let i = 0; i < n; i++) { start[2 * i] = f0; start[2 * i + 1] = c0; }
      device.queue.writeBuffer(this.c[0], 0, start);
      device.queue.writeBuffer(this.c[1], 0, start);
    }
    this.setFlags(setup.flags);
    this.setSurfaces(setup.surf);
    this.params = setup.params;
    this.setDust(setup.dust);

    const pipe = (code: string, entryPoint: string) => this.pipe(code, entryPoint);
    this.pipes = {
      flow: pipe(flowWgsl(this.half), 'main'), temp: pipe(TEMP_WGSL, 'main'), dust: pipe(DUST_WGSL, 'main'),
      row: pipe(STATS_WGSL, 'rowPass'), part: pipe(STATS_WGSL, 'partPass'), total: pipe(STATS_WGSL, 'totalPass'),
    };
    const bind = (pipeline: GPUComputePipeline, buffers: Record<number, GPUBuffer>) => this.bind(pipeline, buffers);
    const both = <T>(build: (k: 0 | 1) => T): [T, T] => [build(0), build(1)];
    const u = this.uniform;
    this.binds = {
      flow: both((k) => bind(this.pipes.flow, [u, this.h[k], this.h[1 - k], this.t[k], this.macro, this.flags, this.surf])),
      temp: both((k) => bind(this.pipes.temp, [u, this.t[k], this.t[1 - k], this.macro, this.flags, this.surf])),
      dust: both((k) => both((d) => bind(this.pipes.dust, [u, this.c[d], this.c[1 - d], this.macro, this.flags, this.dsurf, this.acc, this.surf, this.t[k]]))),
      row: both((k) => both((d) => bind(this.pipes.row, { 0: u, 1: this.t[k], 2: this.macro, 3: this.flags, 4: rows, 8: this.c[d], 9: this.acc, 10: this.surf }))),
      part: bind(this.pipes.part, { 0: u, 4: rows, 5: parts }),
      total: both((k) => bind(this.pipes.total, { 1: this.t[k], 5: parts, 6: total, 7: probeCells })),
    };
    this.groups = [Math.ceil(nx / 8), Math.ceil(ny / 8), Math.ceil(nz / 4)];
    const walls = setup.walls && wallPass(device, setup, [u, ...this.t, this.macro, this.flags, this.surf], () => this.cur);
    this.extra = [...(walls ? [walls] : []), ...LbmSolver.attach.map((make) => make(this))];
    this.bytes += this.extra.reduce((sum, e) => sum + e.bytes, 0);
  }

  private pipe(code: string, entryPoint: string): GPUComputePipeline {
    return this.device.createComputePipeline({ layout: 'auto', compute: { module: this.device.createShaderModule({ code }), entryPoint } });
  }

  private bind(pipeline: GPUComputePipeline, buffers: Record<number, GPUBuffer>): GPUBindGroup {
    return this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: Object.entries(buffers).map(([binding, buffer]) => ({ binding: Number(binding), resource: { buffer } })) });
  }

  carryPass(old: LbmSolver | null, cp: ArrayBuffer): void {
    const [a, b, s] = (this.carryPipes ??= ['carryA', 'carryB', 'scaleAcc'].map((entry) => this.pipe(carryWgsl(this.half), entry)));
    this.device.queue.writeBuffer(this.carryUniform, 0, cp);
    const encoder = this.device.createCommandEncoder(), u = this.uniform, cu = this.carryUniform;
    if (old) {
      const o = old.current();
      this.pass(encoder, a, this.bind(a, { 0: u, 1: o.t, 2: o.macro, 3: old.flags, 4: this.flags, 5: this.t[this.cur], 6: this.macro, 7: this.h[this.cur], 15: cu }), ...this.groups);
      this.pass(encoder, b, this.bind(b, { 0: u, 3: old.flags, 4: this.flags, 8: o.dust, 9: o.acc, 10: this.c[this.curC], 11: this.acc, 15: cu }), ...this.groups);
      encoder.copyBufferToBuffer(this.t[this.cur], 0, this.t[1 - this.cur], 0, this.t[0].size);
      encoder.copyBufferToBuffer(this.c[this.curC], 0, this.c[1 - this.curC], 0, this.c[0].size);
    } else this.pass(encoder, s, this.bind(s, { 0: u, 11: this.acc, 15: cu }), ...this.groups);
    this.device.queue.submit([encoder.finish()]);
  }

  fill(cells: Uint32Array<ArrayBuffer>): void {
    const list = this.device.createBuffer({ size: cells.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }), encoder = this.device.createCommandEncoder(), groups = Math.ceil(cells.length / 128);
    this.device.queue.writeBuffer(list, 0, cells);
    const pipe = (this.fillPipe ??= this.pipe(fillWgsl(this.half), 'main'));
    this.pass(encoder, pipe, this.bind(pipe, { 0: this.uniform, 1: list, 2: this.t[this.cur], 3: this.t[1 - this.cur], 4: this.macro, 5: this.h[this.cur], 6: this.c[this.curC] }), groups);
    this.extra.forEach((e) => e.fill?.(encoder, list, groups));
    this.device.queue.submit([encoder.finish()]);
    list.destroy();
  }

  current(): { uniform: GPUBuffer; t: GPUBuffer; macro: GPUBuffer; flags: GPUBuffer; dust: GPUBuffer; acc: GPUBuffer; dsurf: GPUBuffer; surf: GPUBuffer } {
    return { uniform: this.uniform, t: this.t[this.cur], macro: this.macro, flags: this.flags, dust: this.c[this.curC], acc: this.acc, dsurf: this.dsurf, surf: this.surf };
  }

  get latest(): { flags: Uint32Array; dust: DustSetup | undefined } { return { flags: this.flagData, dust: this.dust }; }

  setParams(p: CoreParams): void {
    this.params = p;
    const d = this.dust?.params;
    const data = new ArrayBuffer(UNIFORM_BYTES);
    new Uint32Array(data, 0, 4).set([...this.setup.dims, this.cells]);
    new Float32Array(data, 16, 24).set([
      p.tau0, p.les, p.gBeta, p.tRef, p.alpha0, p.invPrt, p.yRef, p.zeta, tBad[0], tBad[1], uBad * uBad, p.toG ?? 0,
      ...(d ? [d.breath[0], d.breath[1], d.srcTop, d.every, d.vs[0], d.vs[1], d.vt, d.invSc, d.src[0], d.src[1], d.cRef[0], d.cRef[1]] : [1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]),
    ]);
    this.device.queue.writeBuffer(this.uniform, 0, data);
  }

  setDust(dust: DustSetup | undefined): void {
    this.dust = dust;
    if (dust) this.device.queue.writeBuffer(this.dsurf, 0, dust.dsurf.buffer, dust.dsurf.byteOffset, Math.min(dust.dsurf.byteLength, this.dsurf.size));
    this.setParams(this.params);
    this.extra.forEach((e) => e.changed?.());
  }

  setProbes(probes: number[]): void {
    const cells = new Uint32Array(PROBES);
    cells.set(probes.slice(0, PROBES));
    this.probeCount = Math.min(PROBES, probes.length);
    this.device.queue.writeBuffer(this.small[5], 0, cells);
  }

  setFlags(flags: Uint32Array): void {
    this.flagData = flags as Uint32Array<ArrayBuffer>;
    this.device.queue.writeBuffer(this.flags, 0, flags.buffer, flags.byteOffset, flags.byteLength);
  }

  setSurfaces(surf: Float32Array): void {
    this.device.queue.writeBuffer(this.surf, 0, surf.buffer, surf.byteOffset, Math.min(surf.byteLength, this.surf.size));
    if (this.dust) this.device.queue.writeBuffer(this.dsurf, 0, this.dust.dsurf.buffer, this.dust.dsurf.byteOffset, Math.min(this.dust.dsurf.byteLength, this.dsurf.size));
  }

  load(s: { h: Float32Array; t: Float32Array; macro: Float32Array; dust: Float32Array; acc: Float32Array }): void {
    const put = (b: GPUBuffer, a: Float32Array | Uint16Array) => this.device.queue.writeBuffer(b, 0, a.buffer, a.byteOffset, a.byteLength);
    put(this.h[this.cur], this.half ? Uint16Array.from(s.h, toHalf) : s.h);
    this.t.forEach((b) => put(b, s.t));
    put(this.macro, s.macro);
    this.c.forEach((b) => put(b, s.dust));
    put(this.acc, s.acc);
  }

  checkpoint(): void {
    this.copy([this.h[this.cur], this.t[this.cur], this.macro, this.c[this.curC], this.acc], this.backup);
    this.saved = { cur: this.cur, curC: this.curC, steps: this.steps };
  }

  restore(): boolean {
    if (!this.saved) return false;
    ({ cur: this.cur, curC: this.curC, steps: this.steps } = this.saved);
    this.copy(this.backup, [this.h[this.cur], this.t[this.cur], this.macro, this.c[this.curC], this.acc]);
    return true;
  }

  private copy(from: GPUBuffer[], to: GPUBuffer[]): void {
    const encoder = this.device.createCommandEncoder();
    from.forEach((src, k) => encoder.copyBufferToBuffer(src, 0, to[k], 0, src.size));
    this.device.queue.submit([encoder.finish()]);
  }

  poison(): void {
    const i = this.setup.flags.findIndex((f) => (f & 7) === 0);
    this.device.queue.writeBuffer(this.t[this.cur], i * 4, new Float32Array([NaN]));
  }

  private pass(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1, z = 1): void {
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(x, y, z);
    pass.end();
  }

  encodeSteps(encoder: GPUCommandEncoder, count: number): void {
    for (let k = 0; k < count; k++) {
      this.pass(encoder, this.pipes.flow, this.binds.flow[this.cur], ...this.groups);
      this.pass(encoder, this.pipes.temp, this.binds.temp[this.cur], ...this.groups);
      this.cur = 1 - this.cur;
      this.steps++;
      this.extra.forEach((e) => e.encode(encoder, this.steps));
      if (this.dust && this.steps % this.dust.params.every === 0) {
        this.pass(encoder, this.pipes.dust, this.binds.dust[this.cur][this.curC], ...this.groups);
        this.curC = 1 - this.curC;
      }
    }
  }

  async submitSteps(count: number): Promise<number> {
    const encoder = this.device.createCommandEncoder();
    this.encodeSteps(encoder, count);
    const t0 = performance.now();
    this.device.queue.submit([encoder.finish()]);
    await this.device.queue.onSubmittedWorkDone();
    return performance.now() - t0;
  }

  async readStats(): Promise<CoreStats | null> {
    if (this.reading) return null;
    this.reading = true;
    const [, ny, nz] = this.setup.dims;
    const encoder = this.device.createCommandEncoder();
    this.pass(encoder, this.pipes.row, this.binds.row[this.cur][this.curC], Math.ceil(ny / 8), Math.ceil(nz / 8));
    this.pass(encoder, this.pipes.part, this.binds.part, 1);
    this.pass(encoder, this.pipes.total, this.binds.total[this.cur], 1);
    encoder.copyBufferToBuffer(this.small[2], 0, this.staging, 0, TOTAL_BYTES);
    this.device.queue.submit([encoder.finish()]);
    try {
      await this.staging.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(this.staging.getMappedRange().slice(0));
      const [count, sum, minT, maxT, ek, maxU2, bad, portIn] = data;
      this.staging.unmap();
      const probes = [...data.slice(STATS_BYTES / 4, STATS_BYTES / 4 + this.probeCount)];
      const dust = { sum: [data[8], data[9]] as [number, number], breathF: data[10], breathN: data[11], dep: data[12], pur: data[13], port: data[14], src: data[15] };
      const fluid = count - bad;
      if (this.dust && bad === 0 && fluid > 0) {
        this.dust.params.cRef = [dust.sum[0] / fluid, dust.sum[1] / fluid];
        this.setParams(this.params);
      }
      return { count, meanT: sum / Math.max(1, count - bad), minT, maxT, ek, maxU: Math.sqrt(maxU2), bad, portIn, probes, dust, heat: heatHeld([data[16], data[17], data[18], data[19]]) };
    } catch {
      return null;
    } finally {
      this.reading = false;
    }
  }

  async readField(name: FieldName): Promise<Float32Array> {
    const src = { h: this.h[this.cur], t: this.t[this.cur], macro: this.macro, dust: this.c[this.curC], acc: this.acc }[name];
    const staging = this.device.createBuffer({ size: src.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(src, 0, staging, 0, src.size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const raw = staging.getMappedRange().slice(0), out = name === 'h' && this.half ? Float32Array.from(new Uint16Array(raw, 0, Q * this.cells), fromHalf) : new Float32Array(raw);
    staging.destroy();
    return out;
  }

  destroy(): void {
    this.extra.forEach((e) => e.destroy());
    [...this.h, ...this.t, ...this.c, this.acc, this.dsurf, this.macro, this.flags, this.surf, ...this.small, ...this.backup].forEach((buffer) => buffer.destroy());
  }
}
