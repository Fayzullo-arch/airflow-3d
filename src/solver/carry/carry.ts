import physics from '../../../config/physics.json';
import type { Vec3 } from '../../contracts';
import { KIND, WALL_MARK, type CoreStats } from '../core/reference';
import type { LbmSolver } from '../lbm/solver';
import { CX, CY, CZ, Q, WT } from '../lbmProbe';

const REACH = physics.walls.carryReach;

// Carrying the state from the old grid to the new one: air trilinear, settled dust and wall layers from the nearest cell (GPU: lbm/dust.ts carryWgsl)
export interface FieldState { t: Float32Array; macro: Float32Array; dust: Float32Array; acc: Float32Array }
export interface GridRef { dims: [number, number, number]; dx: number; origin: Vec3; flags: Uint32Array; dt: number }

export function carryState(from: GridRef, s: FieldState, to: GridRef): FieldState & { h: Float32Array } {
  const [ax, ay, az] = from.dims, [bx, by, bz] = to.dims, n = bx * by * bz;
  const t = new Float32Array(n), macro = new Float32Array(4 * n), dust = new Float32Array(2 * n), acc = new Float32Array(4 * n), h = new Float32Array(Q * n);
  const uk = (from.dt / from.dx) * (to.dx / to.dt), area = from.dx / to.dx, mean = [0, 0, 0], before = [0, 0, 0, 0], after = [0, 0, 0, 0];
  let fluid = 0;
  for (let i = 0; i < from.flags.length; i++) {
    if (from.flags[i] !== KIND.FLUID) continue;
    fluid++; mean[0] += s.t[i]; mean[1] += s.dust[2 * i]; mean[2] += s.dust[2 * i + 1];
    for (let c = 0; c < 4; c++) before[c] += s.acc[4 * i + c];
  }
  mean.forEach((v, k) => { mean[k] = v / Math.max(1, fluid); });
  const old = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x >= ax || y >= ay || z >= az ? -1 : x + ax * (y + ay * z));
  const nearWall = (f: number[]): number => {
    const [x0, y0, z0] = f.map((v, a) => Math.min(from.dims[a] - 1, Math.max(0, Math.floor(v + 0.5))));
    let best = -1, bestD = Infinity;
    for (let z = z0 - REACH; z <= z0 + REACH; z++) for (let y = y0 - REACH; y <= y0 + REACH; y++) for (let x = x0 - REACH; x <= x0 + REACH; x++) {
      const o = old(x, y, z), d = (x - f[0]) ** 2 + (y - f[1]) ** 2 + (z - f[2]) ** 2;
      if (o >= 0 && s.macro[4 * o + 3] === WALL_MARK && d < bestD) { best = o; bestD = d; }
    }
    return best;
  };
  for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
    const c = i + bx * (j + by * k);
    t[c] = mean[0]; dust[2 * c] = mean[1]; dust[2 * c + 1] = mean[2];
    const f = [0, 1, 2].map((a) => (to.origin[a] + ([i, j, k][a] + 0.5) * to.dx - from.origin[a]) / from.dx - 0.5);
    if (to.flags[c] !== KIND.FLUID) {
      const near = (to.flags[c] & 7) === KIND.SOLID ? nearWall(f) : -1;
      if (near >= 0) { t[c] = s.t[near]; macro.set(s.macro.subarray(4 * near, 4 * near + 4), 4 * c); }
      continue;
    }
    const x0 = Math.floor(f[0]), y0 = Math.floor(f[1]), z0 = Math.floor(f[2]);
    let sw = 0, best = -1, bestW = -1, T = 0, ux = 0, uy = 0, uz = 0, cF = 0, cC = 0;
    for (let q = 0; q < 8; q++) {
      const dx = q & 1, dy = (q >> 1) & 1, dz = q >> 2, o = old(x0 + dx, y0 + dy, z0 + dz);
      if (o < 0 || from.flags[o] !== KIND.FLUID) continue;
      const w = Math.max(1e-6, (dx ? f[0] - x0 : 1 - f[0] + x0) * (dy ? f[1] - y0 : 1 - f[1] + y0) * (dz ? f[2] - z0 : 1 - f[2] + z0));
      sw += w; T += w * s.t[o]; ux += w * s.macro[4 * o]; uy += w * s.macro[4 * o + 1]; uz += w * s.macro[4 * o + 2]; cF += w * s.dust[2 * o]; cC += w * s.dust[2 * o + 1];
      if (w > bestW) { bestW = w; best = o; }
    }
    if (sw === 0) continue;
    t[c] = T / sw; dust[2 * c] = cF / sw; dust[2 * c + 1] = cC / sw;
    const u = [(ux / sw) * uk, (uy / sw) * uk, (uz / sw) * uk], u2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    macro.set([u[0], u[1], u[2], 0], 4 * c);
    for (let q = 0; q < Q; q++) {
      const cu = CX[q] * u[0] + CY[q] * u[1] + CZ[q] * u[2];
      h[q * n + c] = WT[q] * (3 * cu + 4.5 * cu * cu - 1.5 * u2);
    }
    for (let a = 0; a < 4; a++) { acc[4 * c + a] = s.acc[4 * best + a] * area; after[a] += acc[4 * c + a]; }
  }
  const scale = before.map((v, a) => (after[a] !== 0 ? (v * from.dx ** 3) / (after[a] * to.dx ** 3) : 0));
  for (let c = 0; c < n; c++) for (let a = 0; a < 4; a++) acc[4 * c + a] *= scale[a];
  return { t, macro, dust, acc, h };
}

const statsOf = async (solver: LbmSolver, alive: () => boolean): Promise<CoreStats | null> => {
  for (let k = 0; k < physics.run.adapterRetry.tries; k++) {
    if (!alive()) return null; // the job was cancelled: the solver may have been disposed
    const stats = await solver.readStats();
    if (stats) return stats;
    await new Promise((resolve) => setTimeout(resolve, physics.run.idleSleepMs));
  }
  throw new Error('stats');
};

export async function carryGpu(old: LbmSolver, next: LbmSolver, from: GridRef, to: GridRef, alive: () => boolean): Promise<boolean> {
  const before = await statsOf(old, alive);
  if (!before) return false;
  const count = Math.max(1, before.count);
  const cp = (s: number[]) => {
    const data = new ArrayBuffer(64), f = new Float32Array(data, 16, 12);
    new Uint32Array(data, 0, 4).set([...from.dims, 0]);
    f.set([0, 1, 2].map((a) => (to.origin[a] + 0.5 * to.dx - from.origin[a]) / from.dx - 0.5));
    f.set([to.dx / from.dx, before.meanT, before.dust.sum[0] / count, before.dust.sum[1] / count, (from.dt / from.dx) * (to.dx / to.dt), ...s], 3);
    return data;
  };
  if (!alive()) return false;
  next.carryPass(old, cp([from.dx / to.dx, 0, 0, 0]));
  const after = await statsOf(next, alive);
  if (!after || !alive()) return false;
  const b = before.dust, a = after.dust;
  next.carryPass(null, cp([[b.dep, a.dep], [b.pur, a.pur], [b.port, a.port], [b.src, a.src]].map(([v, w]) => (w !== 0 ? (v * from.dx ** 3) / (w * to.dx ** 3) : 0))));
  return true;
}
