export const Q = 19;
export const CX = [0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0];
export const CY = [0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1];
export const CZ = [0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1];
export const OPP = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17];
export const WT = CX.map((_, q) => (q === 0 ? 1 / 3 : q < 7 ? 1 / 18 : 1 / 36));
export const BYTES_PER_CELL = 2 * Q * 4;

export type Grid = readonly [number, number, number];
export const cellCount = (g: Grid): number => g[0] * g[1] * g[2];

export function initEquilibrium(g: Grid, out?: Float32Array): Float32Array {
  const n = cellCount(g);
  const f = out ?? new Float32Array(Q * n);
  for (let q = 0; q < Q; q++) f.fill(WT[q], q * n, (q + 1) * n);
  return f;
}

export function totalMass(f: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < f.length; i++) sum += f[i];
  return sum;
}

export function cpuStep(g: Grid, src: Float32Array, dst: Float32Array, omega: number, lidU: number): void {
  const [nx, ny, nz] = g;
  const n = nx * ny * nz;
  const f = new Float64Array(Q);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z);
    let rho = 0, mx = 0, my = 0, mz = 0;
    for (let q = 0; q < Q; q++) {
      const sx = x - CX[q], sy = y - CY[q], sz = z - CZ[q];
      let v: number;
      if (sx < 0 || sy < 0 || sz < 0 || sx >= nx || sy >= ny || sz >= nz) {
        v = src[OPP[q] * n + i];
        if (sy >= ny) v += 6 * WT[q] * CX[q] * lidU;
      } else {
        v = src[q * n + sx + nx * (sy + ny * sz)];
      }
      f[q] = v; rho += v; mx += v * CX[q]; my += v * CY[q]; mz += v * CZ[q];
    }
    const ux = mx / rho, uy = my / rho, uz = mz / rho;
    const usq = ux * ux + uy * uy + uz * uz;
    for (let q = 0; q < Q; q++) {
      const cu = CX[q] * ux + CY[q] * uy + CZ[q] * uz;
      const feq = WT[q] * rho * (1 + 3 * cu + 4.5 * cu * cu - 1.5 * usq);
      dst[q * n + i] = f[q] + omega * (feq - f[q]);
    }
  }
}

const wgslConsts = `
struct P { dims: vec4u, prm: vec4f }
const C = array<vec3i, 19>(${CX.map((cx, q) => `vec3i(${cx}, ${CY[q]}, ${CZ[q]})`).join(', ')});
const W = array<f32, 19>(${WT.map((w) => w.toPrecision(9)).join(', ')});
const OPP = array<u32, 19>(${OPP.map((o) => `${o}u`).join(', ')});
@group(0) @binding(0) var<uniform> p: P; // dims = nx, ny, nz, n; prm = omega, lidU, sliceZ, 0
@group(0) @binding(1) var<storage, read> src: array<f32>; // SoA: f[q * n + x + nx * (y + ny * z)]
@group(0) @binding(2) var<storage, read_write> dst: array<f32>;
`;

export const STEP_WGSL = `${wgslConsts}
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= p.dims.xyz)) { return; }
  let n = p.dims.w;
  let d = vec3i(p.dims.xyz);
  let i = g.x + p.dims.x * (g.y + p.dims.y * g.z);
  var f: array<f32, 19>;
  var rho = 0.0;
  var m = vec3f(0.0);
  for (var q = 0u; q < 19u; q++) {
    let c = C[q];
    let s = vec3i(g) - c;
    var v: f32;
    if (any(s < vec3i(0)) || any(s >= d)) {
      v = src[OPP[q] * n + i];
      if (s.y >= d.y) { v += 6.0 * W[q] * f32(c.x) * p.prm.y; }
    } else {
      v = src[q * n + u32(s.x) + p.dims.x * (u32(s.y) + p.dims.y * u32(s.z))];
    }
    f[q] = v;
    rho += v;
    m += v * vec3f(c);
  }
  let u = m / rho;
  let usq = dot(u, u);
  for (var q = 0u; q < 19u; q++) {
    let cu = dot(vec3f(C[q]), u);
    let feq = W[q] * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * usq);
    dst[q * n + i] = f[q] + p.prm.x * (feq - f[q]);
  }
}`;

export const SLICE_WGSL = `${wgslConsts}
@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= p.dims.x || g.y >= p.dims.y) { return; }
  let n = p.dims.w;
  let i = g.x + p.dims.x * (g.y + p.dims.y * u32(p.prm.z));
  var rho = 0.0;
  var m = vec3f(0.0);
  for (var q = 0u; q < 19u; q++) {
    let v = src[q * n + i];
    rho += v;
    m += v * vec3f(C[q]);
  }
  dst[g.x + p.dims.x * g.y] = length(m / rho) / p.prm.y; // velocity / lidU, dimensionless
}`;

export class LbmProbe {
  readonly cells: number;
  readonly bytes: number;
  readonly slice: GPUBuffer;
  steps = 0;
  private readonly f: [GPUBuffer, GPUBuffer];
  private readonly uniform: GPUBuffer;
  private readonly stepPipe: GPUComputePipeline;
  private readonly slicePipe: GPUComputePipeline;
  private readonly stepBind: [GPUBindGroup, GPUBindGroup];
  private readonly sliceBind: [GPUBindGroup, GPUBindGroup];
  private cur = 0;

  constructor(private readonly device: GPUDevice, readonly grid: Grid, omega: number, lidU: number) {
    const n = (this.cells = cellCount(grid));
    const size = Q * n * 4;
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
    const a = device.createBuffer({ size, usage, mappedAtCreation: true });
    initEquilibrium(grid, new Float32Array(a.getMappedRange()));
    a.unmap();
    this.f = [a, device.createBuffer({ size, usage })];
    this.slice = device.createBuffer({ size: grid[0] * grid[1] * 4, usage });
    this.uniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const data = new ArrayBuffer(32);
    new Uint32Array(data, 0, 4).set([grid[0], grid[1], grid[2], n]);
    new Float32Array(data, 16, 4).set([omega, lidU, Math.floor(grid[2] / 2), 0]);
    device.queue.writeBuffer(this.uniform, 0, data);
    this.bytes = 2 * size + this.slice.size + this.uniform.size;
    const pipe = (code: string) =>
      device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
    this.stepPipe = pipe(STEP_WGSL);
    this.slicePipe = pipe(SLICE_WGSL);
    const bind = (pipeline: GPUComputePipeline, src: GPUBuffer, dst: GPUBuffer) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [this.uniform, src, dst].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    this.stepBind = [bind(this.stepPipe, this.f[0], this.f[1]), bind(this.stepPipe, this.f[1], this.f[0])];
    this.sliceBind = [bind(this.slicePipe, this.f[0], this.slice), bind(this.slicePipe, this.f[1], this.slice)];
  }

  encodeSteps(encoder: GPUCommandEncoder, count: number): void {
    const [nx, ny, nz] = this.grid;
    for (let k = 0; k < count; k++) {
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.stepPipe);
      pass.setBindGroup(0, this.stepBind[this.cur]);
      pass.dispatchWorkgroups(Math.ceil(nx / 8), Math.ceil(ny / 8), Math.ceil(nz / 4));
      pass.end();
      this.cur = 1 - this.cur;
    }
    this.steps += count;
  }

  encodeSlice(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.slicePipe);
    pass.setBindGroup(0, this.sliceBind[this.cur]);
    pass.dispatchWorkgroups(Math.ceil(this.grid[0] / 8), Math.ceil(this.grid[1] / 8), 1);
    pass.end();
  }

  async submitSteps(count: number): Promise<number> {
    const encoder = this.device.createCommandEncoder();
    this.encodeSteps(encoder, count);
    const t0 = performance.now();
    this.device.queue.submit([encoder.finish()]);
    await this.device.queue.onSubmittedWorkDone();
    return performance.now() - t0;
  }

  async read(): Promise<Float32Array> {
    const src = this.f[this.cur];
    const staging = this.device.createBuffer({ size: src.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(src, 0, staging, 0, src.size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(staging.getMappedRange().slice(0));
    staging.destroy();
    return out;
  }

  destroy(): void {
    [...this.f, this.slice, this.uniform].forEach((buffer) => buffer.destroy());
  }
}

export interface BenchResult {
  stepsPerS: number;
  stepsPerSubmit: number;
  submitMsAvg: number;
  submitMsMax: number;
  stepsPerSFirst: number;
  stepsPerSLast: number;
}

export async function benchmark(probe: LbmProbe, targetMs: number, seconds: number, windowS = 5): Promise<BenchResult> {
  for (let i = 0; i < 3; i++) await probe.submitSteps(1);
  const one = Math.min(await probe.submitSteps(1), await probe.submitSteps(1), await probe.submitSteps(1));
  let k = Math.max(1, Math.min(2048, Math.floor(targetMs / Math.max(one, 0.01))));
  const log: { t: number; steps: number; ms: number }[] = [];
  const start = performance.now();
  let steps = 0, max = 0, sum = 0;
  while (performance.now() - start < seconds * 1000) {
    const ms = await probe.submitSteps(k);
    steps += k; sum += ms; max = Math.max(max, ms);
    log.push({ t: (performance.now() - start) / 1000, steps: k, ms });
    k = Math.max(1, Math.min(2048, Math.round((k * targetMs) / Math.max(ms, 0.01))));
  }
  const total = (performance.now() - start) / 1000;
  const rate = (from: number, to: number) => {
    const part = log.filter((e) => e.t > from && e.t <= to);
    const ms = part.reduce((acc, e) => acc + e.ms, 0);
    return ms > 0 ? (part.reduce((acc, e) => acc + e.steps, 0) / ms) * 1000 : 0;
  };
  const w = Math.min(windowS, total / 2);
  return {
    stepsPerS: steps / total,
    stepsPerSubmit: Math.round(steps / log.length),
    submitMsAvg: sum / log.length,
    submitMsMax: max,
    stepsPerSFirst: rate(0, w),
    stepsPerSLast: rate(total - w, total),
  };
}
