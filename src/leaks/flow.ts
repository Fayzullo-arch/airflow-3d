import physics from '../../config/physics.json';
import type { Project } from '../contracts';
import { wallPoint } from '../geometry/openings';
import { shapeToPoints, wallsOf } from '../geometry/shape';
import type { Surface } from '../solver/core/reference';
import { AUX, CELL, type VoxelGrid } from '../voxel/voxelizer';
import { bandOf, leaksOf, type Leak } from './cracks';

const K = physics.room.fans.faceK, DIRS: [number, number, number][] = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
export interface LeakFlow { leaks: Leak[]; faces: number[]; m3s: number[] } // m3s musbat = xonaga kirish

// Qaysi devor / deraza katagi qaysi tirqishga tegishli: deraza — ramka chetidagi shisha kataklari, devor — yoriq chizig'i ostidagi kataklar
export function leakCells(grid: VoxelGrid, project: Project): Map<number, number> {
  const { nx, ny, nz, dx, origin } = grid.meta, { types, aux } = grid, { leaks, cracks } = leaksOf(project), walls = wallsOf(shapeToPoints(project.room.shape)), out = new Map<number, number>();
  if (!leaks.length) return out;
  const idOf = (kind: Leak['kind'], index: number, band: number) => leaks.findIndex((l) => l.kind === kind && l.index === index && l.band === band);
  for (let i = 0; i < types.length; i++) {
    if (types[i] !== CELL.GLASS) continue;
    const index = (aux[i] & AUX.INDEX) - 1, o = project.openings[index];
    const at = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))], size = [nx, ny, nz];
    if (!o || !DIRS.some((d) => d.every((v, a) => at[a] + v >= 0 && at[a] + v < size[a]) && types[i + d[0] + nx * (d[1] + ny * d[2])] === CELL.WALL)) continue;
    const y = origin[1] + ((Math.floor(i / nx) % ny) + 0.5) * dx, id = idOf('window', index, y > o.sill + o.height / 2 ? 1 : 0);
    if (id >= 0) out.set(i, id);
  }
  const cellOf = (x: number, y: number, z: number) => { const a = Math.floor((x - origin[0]) / dx), b = Math.floor((y - origin[1]) / dx), c = Math.floor((z - origin[2]) / dx); return a < 0 || b < 1 || c < 0 || a >= nx || b >= ny - 1 || c >= nz ? -1 : a + nx * (b + ny * c); };
  for (const crack of cracks) {
    const wall = walls[crack.wall], id = idOf('wall', crack.wall, bandOf(crack.y, project.room.height));
    crack.pts.slice(1).forEach((q, k) => {
      const p = crack.pts[k], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (dx / 2)));
      for (let m = 0; m <= n; m++) {
        const s = p[0] + ((q[0] - p[0]) * m) / n, y = p[1] + ((q[1] - p[1]) * m) / n;
        for (let inward = 1.5; inward >= -2; inward -= 0.5) {
          const [x, z] = wallPoint(wall, s, inward * dx), c = cellOf(x, y, z);
          if (c < 0 || types[c] === CELL.FLUID) continue;
          if (types[c] === CELL.WALL && !(aux[c] & (AUX.FLOOR | AUX.CEILING)) && (aux[c] & AUX.INDEX) === wall.index + 1) out.set(c, id);
          break;
        }
      }
    });
  }
  return out;
}

export function measureLeaks(grid: VoxelGrid, project: Project, flags: Uint32Array, base: number): LeakFlow {
  const { nx, ny } = grid.meta, { leaks } = leaksOf(project), faces = leaks.map(() => 0);
  for (let i = 0; i < flags.length; i++) {
    const g = (flags[i] >>> 8) - base;
    if ((flags[i] & 7) !== 1 || g < 0 || g >= leaks.length) continue;
    const n = leaks[g].n;
    for (const d of DIRS) if (flags[i + d[0] + nx * (d[1] + ny * d[2])] === 0 && n[0] * d[0] + n[2] * d[2] > K) faces[g]++;
  }
  return { leaks, faces, m3s: leaks.map(() => 0) };
}

// Devor / deraza qatlamlari (wall) ustiga tirqish oqimi qo'shiladi: u = n Q_lat / N (yuz bo'yicha o'rtacha tezlik)
export function leakSurfaces(leak: LeakFlow, dt: number, dx: number, tOut: number, wall: (l: Leak) => Surface['wall']): Surface[] {
  return leak.leaks.map((l, k) => {
    const pace = leak.faces[k] ? (leak.m3s[k] * dt) / (dx * dx * dx * leak.faces[k]) : 0, own = { t: tOut, wall: wall(l) };
    return pace === 0 ? own : { ...own, u: [l.n[0] * pace, 0, l.n[2] * pace] as [number, number, number], flow: -pace };
  });
}

