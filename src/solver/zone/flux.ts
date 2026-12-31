import physics from '../../../config/physics.json';
import { KIND, type SimSetup } from '../core/reference';
import { LINK } from './ports';
import { LbmSolver, type SolverExtra } from '../lbm/solver';
import { HEAD } from '../lbm/shaders';

export const SLOTS = 4, OUTSIDE = 3, FIELDS = 8; // ulanishlar 0..2 (ports.ts ZONE), 3 = tashqariga ochiq portlar
const every = physics.dust.every, GROUP = 64;
export interface SlotFlux { faces: number; inn: number; out: number; t: number; fine: number; coarse: number } // yig'ilgan qadamlar o'rtachasi, sum u_lat; t, fine, coarse = chiqqan havoniki (sarf bilan tortilgan)

// Yuzlar: suyuq katak, o'q, ishora, ulanish; tartib ulanish bo'yicha
export function linkFaces({ dims: [nx, ny] }: Pick<SimSetup, 'dims'>, flags: Uint32Array, base: number): { faces: Uint32Array; spans: number[] } {
  const steps = [1, nx, nx * ny], per: number[][] = Array.from({ length: SLOTS }, () => []);
  for (let i = 0; i < flags.length; i++) {
    if ((flags[i] & 7) !== KIND.PORT) continue;
    const slot = flags[i] & LINK ? (flags[i] >>> 8) - base : OUTSIDE;
    if (slot < 0 || slot >= SLOTS) continue;
    steps.forEach((s, a) => [1, -1].forEach((sign) => { const c = i - sign * s; if (flags[c] === KIND.FLUID) per[slot].push(c, a, sign > 0 ? 1 : 0, slot); }));
  }
  const spans: number[] = [];
  per.reduce((at, list) => { spans.push(at, list.length / 4); return at + list.length / 4; }, 0);
  return { faces: Uint32Array.from(per.flat()), spans };
}

const FACES = `@group(0) @binding(1) var<storage, read> faces: array<vec4u>; // katak, o'q, ishora (1 = +), ulanish
struct Sum { a: vec4f, b: vec4f } // a = sum kirish, sum chiqish, sum chiqish x T, sum chiqish x F; b.x = sum chiqish x C`;
const ADD_WGSL = `${HEAD}
${FACES}
@group(0) @binding(2) var<storage, read> mac: array<vec4f>;
@group(0) @binding(3) var<storage, read> tsrc: array<f32>;
@group(0) @binding(4) var<storage, read> dustC: array<vec2f>;
@group(0) @binding(5) var<storage, read_write> sums: array<Sum>;
@group(0) @binding(6) var<storage, read> flags: array<u32>;
@compute @workgroup_size(${GROUP})
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= arrayLength(&faces) || p.dims.w == 0u) { return; }
  let f = faces[g.x];
  // Portdan chiqqan sarf uzluksizlikdan: katakning qolgan besh yuzidan kirgani (yuz tezligi = ikki katak o'rtachasi). Katak markazidagi tezlikning o'zi 10 % gacha xato beradi
  let me = mac[f.x];
  let step = vec3u(1u, p.dims.x, p.dims.x * p.dims.y);
  var un = 0.0;
  for (var a = 0u; a < 3u; a++) {
    let up = f.x + step[a];
    let down = f.x - step[a];
    if (flags[up] == 0u) { un -= 0.5 * (me[a] + mac[up][a]); }
    if (flags[down] == 0u) { un += 0.5 * (me[a] + mac[down][a]); }
  }
  let o = max(0.0, un);
  sums[g.x].a += vec4f(max(0.0, -un), o, o * tsrc[f.x], o * dustC[f.x].x);
  sums[g.x].b.x += o * dustC[f.x].y;
}`;
const SUM_WGSL = `struct Sum { a: vec4f, b: vec4f }
@group(0) @binding(0) var<storage, read> sums: array<Sum>;
@group(0) @binding(1) var<storage, read> spans: array<vec2u>;
@group(0) @binding(2) var<storage, read_write> total: array<Sum>;
@compute @workgroup_size(1)
fn main(@builtin(global_invocation_id) g: vec3u) {
  var s = Sum(vec4f(0.0), vec4f(0.0));
  for (var k = 0u; k < spans[g.x].y; k++) { let v = sums[spans[g.x].x + k]; s.a += v.a; s.b += v.b; }
  total[g.x] = s;
}`;

export interface Flux { read(): Promise<SlotFlux[] | null> }
interface Live { solver: LbmSolver; count: number; spans: number[]; faces: GPUBuffer; sums: GPUBuffer; list: GPUBuffer; samples: number; groups: Map<GPUBuffer, Map<GPUBuffer, GPUBindGroup>> }

export function createFlux(device: GPUDevice): Flux {
  const pipe = (code: string) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } }), add = pipe(ADD_WGSL), sum = pipe(SUM_WGSL);
  const DATA = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST, make = (size: number, usage = DATA) => device.createBuffer({ size: Math.max(32, size), usage });
  const total = make(SLOTS * FIELDS * 4), stage = make(SLOTS * FIELDS * 4, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  const bind = (pipeline: GPUComputePipeline, buffers: Record<number, GPUBuffer>) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: Object.entries(buffers).map(([binding, buffer]) => ({ binding: Number(binding), resource: { buffer } })) });
  let live: Live | null = null, busy = false;
  const load = (l: Live) => {
    const { flags, dust } = l.solver.latest, made = dust?.zone === undefined ? { faces: new Uint32Array(0), spans: new Array<number>(2 * SLOTS).fill(0) } : linkFaces(l.solver.setup, flags, dust.zone);
    [l.faces, l.sums, l.list].forEach((b) => b?.destroy());
    Object.assign(l, { count: made.faces.length / 4, spans: made.spans, faces: make(made.faces.byteLength), sums: make(made.faces.length * 8), list: make(4 * 2 * SLOTS), samples: 0, groups: new Map() });
    if (l.count) device.queue.writeBuffer(l.faces, 0, made.faces as Uint32Array<ArrayBuffer>);
    device.queue.writeBuffer(l.list, 0, Uint32Array.from(made.spans));
  };
  const groupOf = (l: Live): GPUBindGroup => {
    const q = l.solver.current(), own = l.groups.get(q.t) ?? new Map<GPUBuffer, GPUBindGroup>(), held = own.get(q.dust) ?? bind(add, { 0: q.uniform, 1: l.faces, 2: q.macro, 3: q.t, 4: q.dust, 5: l.sums, 6: q.flags });
    own.set(q.dust, held);
    l.groups.set(q.t, own);
    return held;
  };
  LbmSolver.attach.push((solver): SolverExtra => {
    const own = { solver } as Live;
    load(own);
    live = own;
    return {
      bytes: own.faces.size + own.sums.size + own.list.size,
      encode(encoder, steps) {
        if (!own.count || steps % every) return;
        const pass = encoder.beginComputePass();
        pass.setPipeline(add);
        pass.setBindGroup(0, groupOf(own));
        pass.dispatchWorkgroups(Math.ceil(own.count / GROUP));
        pass.end();
        own.samples++;
      },
      changed() { load(own); },
      destroy() { [own.faces, own.sums, own.list].forEach((b) => b.destroy()); if (live === own) live = null; },
    };
  });
  return {
    async read() {
      const l = live;
      if (busy || !l?.count || !l.samples) return null;
      busy = true;
      const { samples, spans } = l, encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(sum);
      pass.setBindGroup(0, bind(sum, { 0: l.sums, 1: l.list, 2: total }));
      pass.dispatchWorkgroups(SLOTS);
      pass.end();
      encoder.clearBuffer(l.sums);
      encoder.copyBufferToBuffer(total, 0, stage, 0, total.size);
      device.queue.submit([encoder.finish()]);
      l.samples = 0;
      try {
        await stage.mapAsync(GPUMapMode.READ);
        const v = new Float32Array(stage.getMappedRange().slice(0));
        stage.unmap();
        return Array.from({ length: SLOTS }, (_, k): SlotFlux => { const [inn, out, t, fine, coarse] = v.slice(k * FIELDS, k * FIELDS + 5), per = (x: number) => (out > 0 ? x / out : 0); return { faces: spans[2 * k + 1], inn: inn / samples, out: out / samples, t: per(t), fine: per(fine), coarse: per(coarse) }; });
      } catch {
        return null;
      } finally {
        busy = false;
      }
    },
  };
}
