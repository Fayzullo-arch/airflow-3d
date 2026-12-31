import type { LbmSolver } from '../lbm/solver';
import { DEPO_WGSL } from '../lbm/dust';
import { HEAD, SLICE_WGSL } from '../lbm/shaders';

export interface SliceData { axis: 0 | 1 | 2; index: number; w: number; h: number; data: Float32Array }
export interface CellData { t: number; u: [number, number, number]; pm25: number }
export interface VolumeData { dims: [number, number, number]; factor: number; data: Float32Array }
export interface Reader {
  slice(axis: 0 | 1 | 2, index: number): Promise<SliceData | null>;
  cell(i: number): Promise<CellData | null>;
  volume(maxCells: number): Promise<VolumeData | null>;
  deposit(cells: Uint32Array): Promise<Float32Array | null>;
  destroy(): void;
}
const STRIDE = 32;

// out: har katakka 7 f32 = cho'kkan jami (mkg/m3 * katak), keyin -x, +x, -y, +y, -z, +z yuzlarga ulushi (DUST dagi v_d * c bo'yicha)
const DEPOSIT_WGSL = `${HEAD}
${DEPO_WGSL}
@group(0) @binding(1) var<storage, read> acc: array<vec4f>;
@group(0) @binding(2) var<storage, read> flags: array<u32>;
@group(0) @binding(3) var<storage, read> dsurf: array<DSurf>;
@group(0) @binding(4) var<storage, read> csrc: array<vec2f>;
@group(0) @binding(5) var<storage, read> cells: array<u32>;
@group(0) @binding(6) var<storage, read_write> out: array<f32>;
@group(0) @binding(7) var<storage, read> mac: array<vec4f>;
@group(0) @binding(8) var<storage, read> tsrc: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= arrayLength(&cells)) { return; }
  let i = cells[g.x];
  let q = vec3i(i32(i % p.dims.x), i32((i / p.dims.x) % p.dims.y), i32(i / (p.dims.x * p.dims.y)));
  let ci = csrc[i] + vec2f(1e-6);
  var w = array<f32, 6>(0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  var sum = 0.0;
  for (var f = 0; f < 6; f++) {
    var e = vec3i(0);
    e[f / 2] = select(-1, 1, f % 2 == 1);
    let fj = flags[cell(q + e)];
    if ((fj & 7u) == 2u) {
      let held = dsurf[fj >> 8u].k.zw;
      w[f] = max(0.0, -mac[i][u32(f) / 2u] * select(-1.0, 1.0, f % 2 == 1) * p.d.w) * (held.x + held.y);
      sum += w[f];
    }
    if ((fj & 7u) != 1u) { continue; }
    w[f] = dot(depoV(dsurf[fj >> 8u], length(mac[i].xyz), -e.y, tsrc[i], tsrc[cell(q + e)]), ci);
    sum += w[f];
  }
  let total = acc[i].x;
  out[7u * g.x] = total;
  for (var f = 0; f < 6; f++) { out[7u * g.x + 1u + u32(f)] = select(0.0, total * w[f] / sum, sum > 0.0); }
}`;

// Hajm: vp = siyrak to'r o'lchami (cx, cy, cz) va koeffitsient f; har siyrak katak = f^3 katakdagi suyuq kataklar o'rtachasi
const VOLUME_WGSL = `${HEAD}
struct Cell { a: vec4f, u: vec4f } // a = T (C), PM2.5 (mkg/m3), 0, qattiq (1); u = tezlik (lattice)
@group(0) @binding(1) var<storage, read> tsrc: array<f32>;
@group(0) @binding(2) var<storage, read> mac: array<vec4f>;
@group(0) @binding(3) var<storage, read> flags: array<u32>;
@group(0) @binding(4) var<storage, read> dustC: array<vec2f>;
@group(0) @binding(5) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(6) var<uniform> vp: vec4u;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vp.xyz)) { return; }
  var sum = vec2f(0.0);
  var u = vec3f(0.0);
  var n = 0.0;
  for (var dz = 0u; dz < vp.w; dz++) { for (var dy = 0u; dy < vp.w; dy++) { for (var dx = 0u; dx < vp.w; dx++) {
    let pos = g * vp.w + vec3u(dx, dy, dz);
    if (any(pos >= p.dims.xyz)) { continue; }
    let i = pos.x + p.dims.x * (pos.y + p.dims.y * pos.z);
    if ((flags[i] & 7u) != 0u) { continue; }
    sum += vec2f(tsrc[i], dustC[i].x);
    u += mac[i].xyz;
    n += 1.0;
  } } }
  let o = g.x + vp.x * (g.y + vp.y * g.z);
  if (n > 0.0) { cells[o] = Cell(vec4f(sum / n, 0.0, 0.0), vec4f(u / n, 0.0)); } else { cells[o] = Cell(vec4f(0.0, 0.0, 0.0, 1.0), vec4f(0.0)); }
}`;

export function createReader(device: GPUDevice, solver: LbmSolver): Reader {
  const [nx, ny, nz] = solver.setup.dims;
  const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, read = GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST;
  const pipeline = (code: string) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
  const uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const cellStage = device.createBuffer({ size: 32, usage: read });
  const made: GPUBuffer[] = [uniform, cellStage];
  const channel = (code: string) => ({ pipe: pipeline(code), cells: null as GPUBuffer | null, stage: null as GPUBuffer | null, busy: false });
  const slices = channel(SLICE_WGSL), volumes = channel(VOLUME_WGSL);
  let cellBusy = false, dead = false;
  const deposits: { pipe: GPUComputePipeline; busy: boolean; list?: Uint32Array; index?: GPUBuffer; out?: GPUBuffer; stage?: GPUBuffer } = { pipe: pipeline(DEPOSIT_WGSL), busy: false };

  async function extract(ch: ReturnType<typeof channel>, params: number[], groups: [number, number, number], bytes: number): Promise<Float32Array | null> {
    if (ch.busy || dead) return null;
    ch.busy = true;
    if (!ch.cells || ch.cells.size < bytes) {
      ch.cells = device.createBuffer({ size: bytes, usage: storage });
      ch.stage = device.createBuffer({ size: bytes, usage: read });
      made.push(ch.cells, ch.stage);
    }
    const cur = solver.current(), stage = ch.stage as GPUBuffer;
    device.queue.writeBuffer(uniform, 0, new Uint32Array(params));
    const buffers = [cur.uniform, cur.t, cur.macro, cur.flags, cur.dust, ch.cells, uniform];
    const group = device.createBindGroup({ layout: ch.pipe.getBindGroupLayout(0), entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(ch.pipe);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(...groups);
    pass.end();
    encoder.copyBufferToBuffer(ch.cells, 0, stage, 0, bytes);
    device.queue.submit([encoder.finish()]);
    try {
      await stage.mapAsync(GPUMapMode.READ, 0, bytes);
      const data = new Float32Array(stage.getMappedRange(0, bytes).slice(0));
      stage.unmap();
      return data;
    } catch {
      return null;
    } finally {
      ch.busy = false;
    }
  }

  return {
    async slice(axis, index) {
      const [w, h] = axis === 0 ? [nz, ny] : axis === 1 ? [nx, nz] : [nx, ny];
      const data = await extract(slices, [axis, index, w, h], [Math.ceil(w / 8), Math.ceil(h / 8), 1], w * h * STRIDE);
      return data && { axis, index, w, h, data };
    },
    async volume(maxCells) {
      const factor = Math.max(1, Math.ceil(Math.cbrt((nx * ny * nz) / maxCells) - 1e-9));
      const dims = [nx, ny, nz].map((n) => Math.ceil(n / factor)) as [number, number, number];
      const data = await extract(volumes, [...dims, factor], dims.map((n) => Math.ceil(n / 4)) as [number, number, number], dims[0] * dims[1] * dims[2] * STRIDE);
      return data && { dims, factor, data };
    },
    async deposit(list) {
      if (deposits.busy || dead || list.length === 0) return null;
      deposits.busy = true;
      const bytes = list.length * 4 * 7;
      if (deposits.list !== list) {
        deposits.list = list;
        deposits.index?.destroy(); deposits.out?.destroy(); deposits.stage?.destroy();
        deposits.index = device.createBuffer({ size: list.length * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        deposits.out = device.createBuffer({ size: bytes, usage: storage });
        deposits.stage = device.createBuffer({ size: bytes, usage: read });
        device.queue.writeBuffer(deposits.index, 0, list.buffer, list.byteOffset, list.length * 4);
      }
      const { index, out, stage } = deposits as Required<typeof deposits>, cur = solver.current();
      const group = device.createBindGroup({
        layout: deposits.pipe.getBindGroupLayout(0),
        entries: [cur.uniform, cur.acc, cur.flags, cur.dsurf, cur.dust, index, out, cur.macro, cur.t].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(deposits.pipe);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(list.length / 64));
      pass.end();
      encoder.copyBufferToBuffer(out, 0, stage, 0, bytes);
      device.queue.submit([encoder.finish()]);
      try {
        await stage.mapAsync(GPUMapMode.READ);
        const data = new Float32Array(stage.getMappedRange().slice(0));
        stage.unmap();
        return data;
      } catch {
        return null;
      } finally {
        deposits.busy = false;
      }
    },
    async cell(i) {
      if (cellBusy || dead) return null;
      cellBusy = true;
      const cur = solver.current(), encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(cur.t, i * 4, cellStage, 0, 4);
      encoder.copyBufferToBuffer(cur.macro, i * 16, cellStage, 8, 12);
      encoder.copyBufferToBuffer(cur.dust, i * 8, cellStage, 24, 4);
      device.queue.submit([encoder.finish()]);
      try {
        await cellStage.mapAsync(GPUMapMode.READ);
        const v = new Float32Array(cellStage.getMappedRange().slice(0));
        cellStage.unmap();
        return { t: v[0], u: [v[2], v[3], v[4]], pm25: v[6] };
      } catch {
        return null;
      } finally {
        cellBusy = false;
      }
    },
    destroy() {
      dead = true;
      made.forEach((buffer) => buffer.destroy());
      [deposits.index, deposits.out, deposits.stage].forEach((buffer) => buffer?.destroy());
    },
  };
}
