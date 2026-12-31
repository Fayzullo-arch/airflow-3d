import type { SimSetup } from '../core/reference';
import { H_RAD, WALL_MARK } from '../core/reference';
import { HEAD } from '../lbm/shaders';
import type { SolverExtra } from '../lbm/solver';

// Wall step (CPU reference: core/reference.ts cpuWallStep). rows = (temperature x faces, faces) in each (y, z) row; mrt = mean surface temperature (C)
const WALL_WGSL = `${HEAD}
const H_RAD = ${H_RAD.toPrecision(9)};
const MARK = ${WALL_MARK.toFixed(1)};
const AX = array<vec3i, 3>(vec3i(1, 0, 0), vec3i(0, 1, 0), vec3i(0, 0, 1));
@group(0) @binding(1) var<storage, read_write> t: array<f32>; // current temperature, C
@group(0) @binding(2) var<storage, read_write> tOther: array<f32>;
@group(0) @binding(3) var<storage, read_write> mac: array<vec4f>; // in a solid cell T2, T3 (C), 0, mark
@group(0) @binding(4) var<storage, read> flags: array<u32>;
@group(0) @binding(5) var<storage, read> surf: array<Surf>;
@group(0) @binding(6) var<storage, read_write> rows: array<vec2f>;
@group(0) @binding(7) var<storage, read_write> mrt: array<f32>;
@compute @workgroup_size(8, 8)
fn nodes(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= p.dims.y || g.y >= p.dims.z) { return; }
  var row = vec2f(0.0);
  for (var x = 0u; x < p.dims.x; x++) {
    let i = x + p.dims.x * (g.x + p.dims.y * g.y);
    let wa = surf[flags[i] >> 8u].wa;
    if ((flags[i] & 7u) != 1u || wa.x <= 0.0) { continue; }
    let ts = t[i];
    var m = 0.0;
    var q = 0.0;
    for (var a = 0u; a < 3u; a++) {
      for (var s = -1; s < 2; s += 2) {
        let e = AX[a] * s;
        let j = cell(vec3i(vec3u(x, g.x, g.y)) + e);
        if ((flags[j] & 7u) != 0u) { continue; }
        let d = t[j] - ts;
        q += hconv(e.y, d) * d;
        m += 1.0;
      }
    }
    if (m == 0.0) { continue; }
    let wb = surf[flags[i] >> 8u].wb;
    var deep = mac[i].xy;
    if (mac[i].w != MARK) {
      var flux = 0.0;
      if (wb.z > 0.0) { flux = (ts - wb.w) / (1.0 / wb.x + 1.0 / wb.y + 1.0 / wb.z); }
      deep = vec2f(ts - flux / wb.x, ts - flux / wb.x - flux / wb.y);
    }
    let k1 = wb.x * (deep.x - ts);
    let k2 = wb.y * (deep.y - deep.x);
    let next = ts + wa.x * (q / m + H_RAD * (mrt[0] - ts) + wa.w + k1);
    t[i] = next;
    tOther[i] = next;
    mac[i] = vec4f(deep.x + wa.y * (k2 - k1), deep.y + wa.z * (wb.z * (wb.w - deep.y) - k2), 0.0, MARK);
    row += vec2f(next * m, m);
  }
  rows[g.x + p.dims.y * g.y] = row;
}
@compute @workgroup_size(1)
fn mean() {
  var sum = vec2f(0.0);
  for (var k = 0u; k < p.dims.y * p.dims.z; k++) { sum += rows[k]; }
  let next = sum.x / max(sum.y, 1.0);
  if (sum.y > 0.0 && abs(next) < p.c.y) { mrt[0] = next; }
}`;

export function wallPass(device: GPUDevice, setup: SimSetup, [uniform, t0, t1, macro, flags, surf]: GPUBuffer[], current: () => 0 | 1 | number): SolverExtra {
  const [, ny, nz] = setup.dims, { every, mrt: start } = setup.walls ?? { every: 1, mrt: setup.t0 }, usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
  const rows = device.createBuffer({ size: ny * nz * 8, usage }), mrt = device.createBuffer({ size: 4, usage }), module = device.createShaderModule({ code: WALL_WGSL });
  const pipe = (entryPoint: string) => device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint } }), nodes = pipe('nodes'), mean = pipe('mean');
  const bind = (pipeline: GPUComputePipeline, buffers: [number, GPUBuffer][]) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: buffers.map(([binding, buffer]) => ({ binding, resource: { buffer } })) });
  const step = [[t0, t1], [t1, t0]].map(([a, b]) => bind(nodes, [[0, uniform], [1, a], [2, b], [3, macro], [4, flags], [5, surf], [6, rows], [7, mrt]])), total = bind(mean, [[0, uniform], [6, rows], [7, mrt]]);
  device.queue.writeBuffer(mrt, 0, new Float32Array([start]));
  return {
    bytes: rows.size + mrt.size,
    encode(encoder, steps) {
      if (steps % every !== 0) return;
      const pass = encoder.beginComputePass();
      pass.setPipeline(nodes);
      pass.setBindGroup(0, step[current()]);
      pass.dispatchWorkgroups(Math.ceil(ny / 8), Math.ceil(nz / 8));
      pass.setPipeline(mean);
      pass.setBindGroup(0, total);
      pass.dispatchWorkgroups(1);
      pass.end();
    },
    destroy() { rows.destroy(); mrt.destroy(); },
  };
}
