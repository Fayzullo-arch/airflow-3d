import physics from '../../../config/physics.json';
import { LIMITS, type Vec3 } from '../../contracts';
import { cellBytes, cellsOf } from '../core/reference';
import { LbmSolver, type SolverExtra } from '../lbm/solver';
import { LEVEL1, LEVEL2, aheadRef, cpuAirStep, emitPpm, loopFaces, type Ahead } from './ref';
import { AHEAD_WGSL, BREATH_WGSL, CARRY_WGSL, EMIT_WGSL, FILL_WGSL, FOG_WGSL, LOOP_WGSL, MOVE_WGSL, ROW_WGSL, TOTAL_WGSL } from './wgsl';

const cfg = physics.airq, every = physics.dust.every, STRIDE = 32, SUP = 4096 * 8, PEOPLE = LIMITS.people, STAGE = 80 + PEOPLE * 16;
export interface AirGrid { dims: [number, number, number]; dx: number; origin: Vec3; sources: { cells: number[]; co2Lh: number }[]; heads: number[][] }
export interface AirMeans { co2: number; age: number; cells: number }
export interface AirRead { before: AirMeans; after: AirMeans; band: number; over: number[]; max: number[]; people: { co2: number; age: number; pm25: number; cells: number }[] } // over: cells with CO2, age, dust, level 2; max: CO2 excess, age, PM2.5, level
export interface Supply { surface: number; co2: number; age: number }
export interface AirVolume { dims: [number, number, number]; factor: number; data: Float32Array }
export interface Air {
  setGrid(grid: AirGrid): void;
  enable(on: boolean, ageS: number): 'kept' | 'made' | 'memory'; // made: the field was just created, memory: not enough memory
  reset(): void;
  setSupply(list: Supply[]): void; // faces where air from a neighboring room enters
  stats(ahead: Ahead | null): Promise<AirRead | null>;
  volume(maxCells: number): Promise<AirVolume | null>;
  check(ahead: Ahead): Promise<{ co2: number; age: number; ahead: number; mean: AirMeans; cpu: AirMeans } | null>;
}
interface Live {
  solver: LbmSolver; grid: AirGrid | null; k: GPUBuffer; tot: GPUBuffer; rows: GPUBuffer; sup: GPUBuffer; lists: GPUBuffer[]; counts: { sources: number; loops: number };
  f: [GPUBuffer, GPUBuffer] | null; cur: 0 | 1; groups: GPUBindGroup[][] | null; list: [number, number][];
}
type Pipe = 'move' | 'emit' | 'loop' | 'row' | 'total' | 'ahead' | 'breath' | 'fog' | 'carry' | 'fill';

export function createAir(device: GPUDevice): Air {
  const pipe = (code: string) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
  const pipes: Record<Pipe, GPUComputePipeline> = { move: pipe(MOVE_WGSL), emit: pipe(EMIT_WGSL), loop: pipe(LOOP_WGSL), row: pipe(ROW_WGSL), total: pipe(TOTAL_WGSL), ahead: pipe(AHEAD_WGSL), breath: pipe(BREATH_WGSL), fog: pipe(FOG_WGSL), carry: pipe(CARRY_WGSL), fill: pipe(FILL_WGSL) };
  const DATA = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST, UNI = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, READ = GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST;
  const make = (size: number, usage = DATA) => device.createBuffer({ size: Math.max(16, size), usage });
  const filled = (data: Uint32Array) => { const b = make(data.byteLength); if (data.length) device.queue.writeBuffer(b, 0, data as Uint32Array<ArrayBuffer>); return b; };
  let live: Live | null = null, grid: AirGrid | null = null, on = false, statBusy = false, volBusy = false, vol: { cells: GPUBuffer; stage: GPUBuffer; vp: GPUBuffer } | null = null;
  const people = make(PEOPLE * 16), stage = make(STAGE, READ);

  const bind = (name: Pipe, buffers: Record<number, GPUBuffer>) => device.createBindGroup({ layout: pipes[name].getBindGroupLayout(0), entries: Object.entries(buffers).map(([binding, buffer]) => ({ binding: Number(binding), resource: { buffer } })) });
  const run = (encoder: GPUCommandEncoder, jobs: [Pipe, GPUBindGroup, number, number?, number?][]) => {
    const pass = encoder.beginComputePass();
    for (const [name, group, x, y = 1, z = 1] of jobs) { pass.setPipeline(pipes[name]); pass.setBindGroup(0, group); pass.dispatchWorkgroups(x, y, z); }
    pass.end();
  };
  const submit = (encode: (encoder: GPUCommandEncoder) => void) => { const encoder = device.createCommandEncoder(); encode(encoder); device.queue.submit([encoder.finish()]); };
  const blocks = (l: Live): [number, number, number] => { const [nx, ny, nz] = l.solver.setup.dims; return [Math.ceil(nx / 8), Math.ceil(ny / 8), Math.ceil(nz / 4)]; };
  const same = (a: number[], b: number[]) => a.every((v, q) => v === b[q]);

  let supply: Supply[] = [];
  const writeSupply = (l: Live, list: Supply[]) => list.forEach((s) => device.queue.writeBuffer(l.sup, s.surface * 8, new Float32Array([s.co2, s.age])));
  const writeK = (l: Live, q: Ahead | null = null) => {
    if (!l.grid) return;
    const { setup, cells } = l.solver, { dx, origin } = l.grid, ny = setup.dims[1], row = (m: number) => Math.min(ny - 1, Math.max(0, Math.floor((m - origin[1]) / dx))), data = new ArrayBuffer(96);
    new Uint32Array(data, 0, 8).set([...setup.dims, cells, row(cfg.bottomM), row(cfg.topM), l.counts.sources, 0]);
    new Float32Array(data, 32, 16).set([setup.dt * every, ((setup.params.tau0 - 0.5) / 3) * (every / cfg.scT), every / cfg.scT, every, ...LEVEL1, cfg.maxPpm, ...LEVEL2, 0, q?.extraS ?? 0, q?.kCo2 ?? 0, q?.kAge ?? 0, q?.gain ?? 0]);
    device.queue.writeBuffer(l.k, 0, data);
  };
  // lists: 0 sources, 1 suction faces, 2 devices, 3 breathing cells, 4 people
  const writeLists = (l: Live) => {
    const g = l.grid, { flags, dust } = l.solver.latest, loop = loopFaces(l.solver.setup.dims, flags, dust?.loops ?? []);
    l.list = (g?.sources ?? []).flatMap((s) => s.cells.map((c): [number, number] => [c, emitPpm(s.co2Lh, s.cells.length, (g as AirGrid).dx ** 3, l.solver.setup.dt * every)]));
    const packed = new Uint32Array(2 * l.list.length), ppm = new Float32Array(packed.buffer), spans: number[] = [];
    l.list.forEach(([cell, v], q) => { packed[2 * q] = cell; ppm[2 * q + 1] = v; });
    (g?.heads ?? []).reduce((at, h) => { spans.push(at, h.length); return at + h.length; }, 0);
    l.lists.forEach((b) => b.destroy());
    l.lists = [packed, loop.faces, loop.loops, Uint32Array.from((g?.heads ?? []).flat()), Uint32Array.from(spans)].map(filled);
    l.counts = { sources: l.list.length, loops: loop.count };
    l.groups = null;
    writeK(l);
  };
  const groupsOf = (l: Live, f: [GPUBuffer, GPUBuffer]) => (l.groups ??= [0, 1].map((c) => {
    const q = l.solver.current();
    return [
      bind('loop', { 1: f[c], 2: l.lists[1], 3: l.lists[2], 4: q.dsurf, 5: q.surf, 6: l.sup, 7: l.tot }),
      bind('move', { 0: l.k, 1: f[c], 2: f[1 - c], 3: q.macro, 4: q.flags, 5: q.dsurf, 6: q.surf, 7: l.sup, 8: l.tot }),
      bind('emit', { 0: l.k, 1: f[1 - c], 2: l.lists[0] }),
    ];
  }));
  const step = (encoder: GPUCommandEncoder, l: Live, f: [GPUBuffer, GPUBuffer]) => {
    const [loop, move, emit] = groupsOf(l, f)[l.cur], n = l.counts;
    run(encoder, [...(n.loops ? [['loop', loop, n.loops] as [Pipe, GPUBindGroup, number]] : []), ['move', move, ...blocks(l)], ...(n.sources ? [['emit', emit, Math.ceil(n.sources / 64)] as [Pipe, GPUBindGroup, number]] : [])]);
    l.cur = l.cur ? 0 : 1;
  };
  const sums = (encoder: GPUCommandEncoder, l: Live, f: [GPUBuffer, GPUBuffer]) => {
    const [, ny, nz] = l.solver.setup.dims, q = l.solver.current();
    run(encoder, [['row', bind('row', { 0: l.k, 1: q.flags, 2: f[l.cur], 3: q.dust, 4: l.rows, 5: l.tot }), Math.ceil(ny / 8), Math.ceil(nz / 8)], ['total', bind('total', { 0: l.k, 1: l.rows, 2: l.tot }), 1]]);
  };

  const allocate = (l: Live, ageS: number): boolean => {
    const n = l.solver.cells;
    if (n * (cellBytes(l.solver.half) + 16) > LIMITS.vramBudgetMB * 1048576) return false;
    const f = (l.f = [make(n * 8), make(n * 8)]);
    l.cur = 0;
    l.groups = null;
    submit((encoder) => {
      f.forEach((b) => encoder.clearBuffer(b));
      encoder.clearBuffer(l.tot);
      if (ageS > 0) { writeK(l, { extraS: ageS, kCo2: 0, kAge: 0, gain: 0 }); sums(encoder, l, f); run(encoder, [['ahead', bind('ahead', { 0: l.k, 1: l.solver.current().flags, 2: f[0], 3: l.tot }), ...blocks(l)]]); }
      sums(encoder, l, f);
    });
    writeK(l);
    return true;
  };
  const release = (l: Live) => { l.f?.forEach((b) => b.destroy()); l.f = null; l.groups = null; };
  const carry = (from: Live, to: Live) => {
    if (!from.f || !to.f || !from.grid || !to.grid) return;
    const cp = make(32, UNI), a = from.grid, b = to.grid, data = new ArrayBuffer(32), src = from.f[from.cur], dst = to.f;
    new Uint32Array(data, 0, 4).set([...a.dims, 0]);
    new Float32Array(data, 16, 4).set([...[0, 1, 2].map((q) => (b.origin[q] + 0.5 * b.dx - a.origin[q]) / a.dx - 0.5), b.dx / a.dx]);
    device.queue.writeBuffer(cp, 0, data);
    submit((encoder) => { run(encoder, [['carry', bind('carry', { 0: to.k, 1: from.solver.current().flags, 2: src, 3: from.tot, 4: dst[to.cur], 5: cp }), ...blocks(to)]]); sums(encoder, to, dst); });
  };

  LbmSolver.attach.push((solver): SolverExtra => {
    const [, ny, nz] = solver.setup.dims, old = live, own: Live = {
      solver, grid: grid && same(grid.dims, solver.setup.dims) ? grid : null, k: make(96, UNI), tot: make(64), rows: make(ny * nz * 48), sup: make(SUP), lists: [], counts: { sources: 0, loops: 0 }, f: null, cur: 0, groups: null, list: [],
    };
    live = own;
    writeLists(own);
    if (on && allocate(own, 0) && old) carry(old, own);
    return {
      bytes: own.k.size + own.tot.size + own.rows.size + own.sup.size,
      encode(encoder, steps) { if (own.f && steps % every === 0) step(encoder, own, own.f); },
      fill(encoder, list, groups) { if (own.f) run(encoder, [['fill', bind('fill', { 0: list, 1: own.f[own.cur] }), groups]]); },
      changed() { writeSupply(own, supply.map((s) => ({ ...s, co2: 0, age: 0 }))); supply = []; writeLists(own); }, // face numbers may have shifted
      destroy() {
        release(own);
        [own.k, own.tot, own.rows, own.sup, ...own.lists].forEach((b) => b.destroy());
        if (live === own) live = null;
      },
    };
  });

  const meansOf = (v: Float32Array, at: number): AirMeans => ({ co2: v[at], age: v[at + 1], cells: v[at + 2] });
  const copyOut = async (source: GPUBuffer): Promise<Float32Array> => {
    const out = device.createBuffer({ size: source.size, usage: READ });
    submit((encoder) => encoder.copyBufferToBuffer(source, 0, out, 0, source.size));
    await out.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(out.getMappedRange().slice(0));
    out.destroy();
    return data;
  };

  return {
    setGrid(next) {
      grid = next;
      if (live && same(next.dims, live.solver.setup.dims)) { live.grid = next; writeLists(live); }
    },
    enable(next, ageS) {
      on = next;
      if (!live || live.f || !on) { if (live && !on) release(live); return 'kept'; }
      return allocate(live, ageS) ? 'made' : 'memory';
    },
    setSupply(list) {
      const kept = new Set(list.map((s) => s.surface));
      if (live) writeSupply(live, [...supply.filter((s) => !kept.has(s.surface)).map((s) => ({ ...s, co2: 0, age: 0 })), ...list]);
      supply = list;
    },
    reset() { if (live?.f) { release(live); allocate(live, 0); } },
    async stats(q) {
      if (statBusy || !live?.f || !live.grid) return null;
      statBusy = true;
      const l = live, f = live.f, heads = live.grid.heads.length;
      writeK(l, q);
      submit((encoder) => {
        sums(encoder, l, f);
        encoder.copyBufferToBuffer(l.tot, 48, stage, 0, 16);
        if (q) { run(encoder, [['ahead', bind('ahead', { 0: l.k, 1: l.solver.current().flags, 2: f[l.cur], 3: l.tot }), ...blocks(l)]]); sums(encoder, l, f); }
        encoder.copyBufferToBuffer(l.tot, 0, stage, 16, 64);
        if (heads) { run(encoder, [['breath', bind('breath', { 1: l.lists[3], 2: l.lists[4], 3: f[l.cur], 4: l.solver.current().dust, 5: people }), heads]]); encoder.copyBufferToBuffer(people, 0, stage, 80, heads * 16); }
      });
      try {
        await stage.mapAsync(GPUMapMode.READ);
        const v = new Float32Array(stage.getMappedRange().slice(0));
        stage.unmap();
        return {
          before: meansOf(v, 0), after: meansOf(v, 16), band: v[7], over: [...v.slice(8, 12)], max: [...v.slice(12, 16)],
          people: Array.from({ length: heads }, (_, p) => ({ co2: v[20 + 4 * p], age: v[21 + 4 * p], pm25: v[22 + 4 * p], cells: v[23 + 4 * p] })),
        };
      } catch {
        return null;
      } finally {
        statBusy = false;
      }
    },
    async volume(maxCells) {
      if (volBusy || !live?.f) return null;
      volBusy = true;
      const l = live, field = live.f[live.cur], [nx, ny, nz] = l.solver.setup.dims, factor = Math.max(1, Math.ceil(Math.cbrt((nx * ny * nz) / maxCells) - 1e-9)), q = l.solver.current();
      const dims = [nx, ny, nz].map((n) => Math.ceil(n / factor)) as [number, number, number], bytes = dims[0] * dims[1] * dims[2] * STRIDE;
      if (!vol || vol.cells.size < bytes) {
        vol?.cells.destroy(); vol?.stage.destroy();
        vol = { cells: make(bytes), stage: make(bytes, READ), vp: vol?.vp ?? make(16, UNI) };
      }
      const { cells, stage: out, vp } = vol;
      device.queue.writeBuffer(vp, 0, new Uint32Array([...dims, factor]));
      submit((encoder) => { run(encoder, [['fog', bind('fog', { 0: l.k, 1: q.flags, 2: field, 3: q.dust, 4: cells, 5: vp }), ...(dims.map((n) => Math.ceil(n / 4)) as [number, number, number])]]); encoder.copyBufferToBuffer(cells, 0, out, 0, bytes); });
      try {
        await out.mapAsync(GPUMapMode.READ, 0, bytes);
        const data = new Float32Array(out.getMappedRange(0, bytes).slice(0));
        out.unmap();
        return { dims, factor, data };
      } catch {
        return null;
      } finally {
        volBusy = false;
      }
    },
    // GPU step against the CPU reference: the calculation must be paused; one transport step and one acceleration
    async check(q) {
      if (!live?.f || cellsOf(live.solver.setup) > 1e6) return null;
      const l = live, f = live.f, { flags, dust } = l.solver.latest;
      submit((encoder) => sums(encoder, l, f));
      const [src, macro, tot, surf] = await Promise.all([copyOut(f[l.cur]), l.solver.readField('macro'), copyOut(l.tot), copyOut(l.solver.current().surf)]);
      submit((encoder) => step(encoder, l, f));
      const [gpu, sup] = await Promise.all([copyOut(f[l.cur]), copyOut(l.sup)]);
      const cpu = cpuAirStep({ ...l.solver.setup, flags, surf, dust }, src, { macro, sup, mean: [tot[12], tot[13]], list: l.list });
      writeK(l, q);
      submit((encoder) => { sums(encoder, l, f); run(encoder, [['ahead', bind('ahead', { 0: l.k, 1: l.solver.current().flags, 2: f[l.cur], 3: l.tot }), ...blocks(l)]]); });
      const [moved, at] = await Promise.all([copyOut(f[l.cur]), copyOut(l.tot)]);
      let co2 = 0, age = 0, ahead = 0, sum = 0, sumAge = 0, n = 0;
      for (let i = 0; i < flags.length; i++) {
        if ((flags[i] & 7) !== 0) continue;
        co2 = Math.max(co2, Math.abs(gpu[2 * i] - cpu[2 * i])); age = Math.max(age, Math.abs(gpu[2 * i + 1] - cpu[2 * i + 1]));
        sum += cpu[2 * i]; sumAge += cpu[2 * i + 1]; n++;
        const e = aheadRef([gpu[2 * i], gpu[2 * i + 1]], [at[12], at[13]], q);
        ahead = Math.max(ahead, Math.abs(e[0] - moved[2 * i]) / Math.max(1, Math.abs(e[0])), Math.abs(e[1] - moved[2 * i + 1]) / Math.max(1, e[1]));
      }
      submit((encoder) => sums(encoder, l, f));
      return { co2, age, ahead, mean: meansOf(at, 12), cpu: { co2: sum / n, age: sumAge / n, cells: n } };
    },
  };
}
