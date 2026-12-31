import editor from '../../config/editor.json';
import { isShared } from '../annex/plan';
import physics from '../../config/physics.json';
import type { Environment, Opening, Project, Vec3 } from '../contracts';
import { openWidth, wallPoint } from '../geometry/openings';
import { shapeToPoints, wallsOf, type Wall } from '../geometry/shape';
import { shadeOf } from '../tree/crown';
import { CELL, type VoxelGrid } from '../voxel/voxelizer';

const cfg = physics.solar, RAD = Math.PI / 180, SHELL = new Set<number>([CELL.WALL, CELL.GLASS, CELL.PORT, CELL.DOOR, CELL.GAP, CELL.VENT]); // wall layer: the ray passes these cells at its start
export type FullEnv = Required<Environment>;
export const fullEnv = (env: Environment): FullEnv => ({ ...(editor.env as FullEnv), ...env });

// dir: unit vector from the room to the sun (Y up); azimuth clockwise from north; the back wall (z = 0) faces northDeg
export interface Sun { elevationDeg: number; azimuthDeg: number; dir: Vec3; dniWm2: number }
// face: direction from the fluid cell to the solid cell, 0..5 = -x, +x, -y, +y, -z, +z; x, y, z = the point hit by the ray
export interface SunHit { cell: number; face: number; x: number; y: number; z: number }
export interface SunCast { hits: SunHit[]; watts: number }

// Sun position (Duffie, Beckman, Solar Engineering of Thermal Processes): declination 23.45 sin(2 pi (284 + n) / 365), hour angle 15 (hour - 12)
export function sunOf(e: Environment): Sun {
  const env = fullEnv(e), day = (env.month - 0.5) * (365 / 12), lat = env.latitudeDeg * RAD, hourAngle = 15 * (env.hour - 12) * RAD;
  const decl = cfg.tiltDeg * Math.sin((2 * Math.PI * (284 + day)) / 365) * RAD;
  const sinH = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle), h = Math.asin(sinH);
  const a = Math.acos(Math.min(1, Math.max(-1, (Math.sin(decl) - sinH * Math.sin(lat)) / Math.max(1e-9, Math.cos(h) * Math.cos(lat)))));
  const azimuth = hourAngle > 0 ? 2 * Math.PI - a : a, rel = azimuth - env.northDeg * RAD;
  const dni = sinH > 0 ? cfg.constWm2 * cfg.clear ** ((1 / sinH) ** cfg.airMassExp) * (1 - env.cloud / 100) : 0;
  return { elevationDeg: h / RAD, azimuthDeg: azimuth / RAD, dir: [Math.cos(h) * Math.sin(rel), Math.sin(h), -Math.cos(h) * Math.cos(rel)], dniWm2: dni };
}

// On a horizontal surface (W/m2): diffuse light in a clear sky = 10 % of direct light (PVEducation), with clouds total x (1 - 0.75 N^3.4) (Kasten, Czeplak, 1980)
export function skyLight(e: Environment, sun = sunOf(e)): { dhiWm2: number; ghiWm2: number } {
  const n = fullEnv(e).cloud / 100, up = sun.dir[1], clear = n < 1 ? sun.dniWm2 / (1 - n) : sunOf({ ...e, cloud: 0 }).dniWm2, [cut, exp] = cfg.cloudCut;
  if (up <= 0) return { dhiWm2: 0, ghiWm2: 0 };
  const dhiWm2 = Math.max(cfg.diffuse * sun.dniWm2, clear * (up + cfg.diffuse) * (1 - cut * n ** exp) - sun.dniWm2 * up);
  return { dhiWm2, ghiWm2: sun.dniWm2 * up + dhiWm2 };
}

export const facing = (wall: Wall, dir: Vec3): number => -(dir[0] * wall.n[0] + dir[2] * wall.n[1]); // cos(outer normal of the wall, direction)

// Share that passes the opening: open part 1, glass g, curtain curtain
export function glassGain(project: Project, o: Opening): number {
  const open = openWidth(o) / o.width, glass = o.kind === 'window' ? cfg.g[o.glazing] : 0;
  return (open + (1 - open) * glass) * (project.objects.some((c) => c.kind === 'curtain' && c.attachTo === o.id) ? cfg.curtain : 1);
}

// Direct light through a window: power = DNI cos(incidence angle) A g (open part 1, with a curtain x curtain) x share that passes the tree crown; the rays go to the first solid cell inside the room
export function castSun(grid: VoxelGrid, project: Project, sun: Sun, spacing: number): SunCast {
  const out: SunCast = { hits: [], watts: 0 };
  if (!(sun.dniWm2 > 0)) return out;
  const { nx, ny, nz, dx, origin } = grid.meta, walls = wallsOf(shapeToPoints(project.room.shape)), dims = [nx, ny, nz], strides = [1, nx, nx * ny];
  const light: Vec3 = [-sun.dir[0], -sun.dir[1], -sun.dir[2]], step = dx / cfg.stepsPerCell, limit = Math.ceil(((nx + ny + nz) * dx) / step);
  const index = (p: Vec3, a: number) => Math.floor((p[a] - origin[a]) / dx);
  const shade = shadeOf(project), cellOf = (p: Vec3) => (p.some((_, a) => index(p, a) < 0 || index(p, a) >= dims[a]) ? -1 : index(p, 0) + nx * (index(p, 1) + ny * index(p, 2)));
  project.openings.forEach((o) => {
    const wall = walls[o.wall], cos = wall ? facing(wall, sun.dir) : 0, open = openWidth(o) / o.width, glass = o.kind === 'window' ? cfg.g[o.glazing] : 0;
    if (!wall || cos <= 0 || open + (1 - open) * glass <= 0 || isShared(project, o.wall)) return;
    const cols = Math.max(1, Math.round(o.width / spacing)), rows = Math.max(1, Math.round(o.height / spacing)), lit: { hit: SunHit; part: number; order: number }[] = [];
    let passed = 0, rays = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const along = (c + 0.5) / cols;
      if (glass <= 0 && along > open) continue;
      const [x, z] = wallPoint(wall, o.offset + along * o.width, cfg.startM), start: Vec3 = [x, o.sill + ((r + 0.5) * o.height) / rows, z], part = shade ? shade(start, sun.dir) : 1;
      let last = -1;
      passed += part;
      rays++;
      for (let n = 0; n < limit; n++) {
        const p: Vec3 = [start[0] + light[0] * step * n, start[1] + light[1] * step * n, start[2] + light[2] * step * n], cell = cellOf(p);
        if (cell < 0) break;
        if (grid.types[cell] === CELL.FLUID) { last = cell; continue; }
        if (last < 0 && n * step <= cfg.shellCells * dx && SHELL.has(grid.types[cell])) continue;
        if (last < 0) break;
        const from: Vec3 = [last % nx, Math.floor(last / nx) % ny, Math.floor(last / (nx * ny))];
        const axes = [0, 1, 2].filter((a) => index(p, a) !== from[a]).sort((a, b) => Math.abs(light[b]) - Math.abs(light[a]));
        for (const a of axes) {
          const sign = light[a] > 0 ? 1 : -1, solid = last + sign * strides[a];
          if (grid.types[solid] === CELL.FLUID) continue;
          const plane = origin[a] + (from[a] + (sign > 0 ? 1 : 0)) * dx, t = (plane - start[a]) / light[a];
          lit.push({ part, order: ((r * cols + c) * 0.618034) % 1, hit: { cell: solid, face: 2 * a + (sign > 0 ? 1 : 0), x: start[0] + light[0] * t, y: start[1] + light[1] * t, z: start[2] + light[2] * t } });
          break;
        }
        break;
      }
    }
    out.watts += sun.dniWm2 * cos * o.width * o.height * glassGain(project, o) * (rays ? passed / rays : 1);
    const kept = lit.filter((q) => q.order < q.part); // patches in the shade: thinned out according to the share of light
    out.hits.push(...(kept.length || !lit.length ? kept : [lit.reduce((a, b) => (b.part > a.part ? b : a))]).map((q) => q.hit));
  });
  return out;
}
