import physics from '../../config/physics.json';
import { isShared, outside } from '../annex/plan';
import type { Environment, Project, ShadeStats, Vec3 } from '../contracts';
import { wallPoint } from '../geometry/openings';
import { shapeToPoints, wallsOf, type Wall } from '../geometry/shape';
import { facing, fullEnv, glassGain, skyLight, sunOf, type Sun } from '../solar/sun';
import { ramp, weatherOf } from '../solar/weather';
import { crownOf, seasonOf, shadeOf, through, treeOf, type Crown } from './crown';

const cfg = physics.tree, K = physics.air.kelvin, SIGMA = physics.walls.sigma, HO = 1 / physics.materials.rse;
type Shade = ((p: Vec3, dir: Vec3) => number) | null;

// Share of direct light that reaches a part of the outer wall face (1 without shade)
function reaching(wall: Wall, project: Project, sun: Sun, shade: Shade, at: { from: number; to: number; y0: number; y1: number }): number {
  if (!shade) return 1;
  const [nx, ny] = cfg.samples;
  let sum = 0;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const [x, z] = wallPoint(wall, at.from + ((i + 0.5) / nx) * (at.to - at.from), -project.room.wallThickness);
    sum += shade([x, at.y0 + ((j + 0.5) / ny) * (at.y1 - at.y0), z], sun.dir);
  }
  return sum / (nx * ny);
}

// Sol-air temperature (ASHRAE): T = T_out + alpha I / h_o; on a vertical wall I = direct + half of the sky + reflected from the ground (Duffie, Beckman)
function solAir(project: Project, env: Environment, walls: Wall[], shade: Shade): { t: number; bare: number }[] {
  const sun = sunOf(env), sky = skyLight(env, sun), albedo = albedoOf(env), absorb = cfg.wallAbsorb[project.room.wallMaterial] / HO, around = 0.5 * sky.dhiWm2 + 0.5 * albedo * sky.ghiWm2;
  return walls.map((wall) => {
    if (isShared(project, wall.index)) return { t: env.outdoorTempC, bare: env.outdoorTempC }; // a neighboring room on the other side
    const beam = sun.dniWm2 * Math.max(0, facing(wall, sun.dir)), t = (part: number) => env.outdoorTempC + absorb * (beam * part + around);
    return { t: t(beam > 0 ? reaching(wall, project, sun, shade, { from: 0, to: wall.length, y0: 0, y1: project.room.height }) : 1), bare: t(1) };
  });
}

export const albedoOf = (env: Environment): number => cfg.albedo[0] + (cfg.albedo[1] - cfg.albedo[0]) * weatherOf(env).cover;

// Design temperature behind the wall: daily mean + the share of the current deviation that passes the wall thickness exp(-d / delta), delta = sqrt(lambda P / (pi rho c)), P = 24 hours
export function wallOutside(project: Project): number[] {
  const env = fullEnv(project.env), walls = wallsOf(shapeToPoints(project.room.shape)), shade = shadeOf(project), { wallMaterial: m, wallThickness: d } = project.room;
  const depth = Math.sqrt((physics.materials.lambda[m] * 86400) / (Math.PI * physics.walls.rhoC[m])), pass = Math.exp(-d / depth), now = solAir(project, env, walls, shade);
  const day = Array.from({ length: 24 }, (_, h) => solAir(project, { ...env, hour: h + 0.5 }, walls, shade));
  return walls.map((_, i) => { const mean = day.reduce((sum, list) => sum + list[i].t, 0) / day.length; return mean + pass * (now[i].t - mean); });
}

// Coolness of the air in the shade from sunlight absorbed by the crown and leaf evaporation, K (measured by Rahman et al., 2017, as the upper limit)
export function airDrop(env: Environment, crown: Crown, sun = sunOf(env)): number {
  if (sun.dniWm2 <= 0) return 0;
  const { ghiWm2 } = skyLight(env, sun), kept = 1 - through(crown, crown.center.map((v, k) => v - sun.dir[k] * 50) as Vec3, sun.dir);
  return cfg.airDropC * crown.leaf * kept * Math.min(1, ghiWm2 / cfg.airDropWm2) * ramp(cfg.growC[0], cfg.growC[1], env.outdoorTempC);
}

// Share of the air under the crown: 1 inside the crown's shade, 0 one crown radius away
export const under = ({ center: c, radii: r }: Crown, x: number, z: number): number => Math.min(1, Math.max(0, 2 - Math.hypot((x - c[0]) / r[0], (z - c[2]) / r[2])));

export function openingsOutside(project: Project): number[] {
  const env = fullEnv(project.env), tree = treeOf(project), crown = tree && crownOf(tree, env.month), drop = crown ? airDrop(env, crown) : 0, walls = wallsOf(shapeToPoints(project.room.shape));
  return project.openings.map((o) => {
    if (!crown || !walls[o.wall]) return env.outdoorTempC;
    const [x, z] = wallPoint(walls[o.wall], o.offset + o.width / 2, -project.room.wallThickness);
    return env.outdoorTempC - drop * under(crown, x, z);
  });
}

// Visible share of the sky from point p (half-sphere weighted by the cosine)
function skyView(crown: Crown, p: Vec3): number {
  const [rings, turns] = cfg.skySamples;
  let sum = 0;
  for (let i = 0; i < rings; i++) for (let j = 0; j < turns; j++) {
    const s = Math.sqrt((i + 0.5) / rings), a = ((j + 0.5) / turns) * 2 * Math.PI;
    sum += through(crown, p, [s * Math.cos(a), Math.sqrt(1 - s * s), s * Math.sin(a)]);
  }
  return sum / (rings * turns);
}

// Ground surface, radiation temperature and operative (felt) temperature in the open and in the shade; PHYSICS.md section 10
export function shadeStats(project: Project): ShadeStats | null {
  const tree = treeOf(project), env = fullEnv(project.env), sun = sunOf(env);
  if (!tree || sun.elevationDeg < cfg.minSunDeg || sun.dniWm2 <= 0) return null;
  const crown = crownOf(tree, env.month), sky = skyLight(env, sun), albedo = albedoOf(env), { ground: g, person: h } = cfg, sinH = sun.dir[1], tA = env.outdoorTempC, drop = airDrop(env, crown, sun);
  const at = (y: number): Vec3 => crown.center.map((v, k) => v - sun.dir[k] * ((crown.center[1] - y) / sinH)) as Vec3;
  const clear = cfg.skyT * (tA + K) ** 1.5, skyE = (view: number, air: number) => { const e = (clear / (air + K)) ** 4, all = e + cfg.skyCloud * (env.cloud / 100) * (1 - e); return SIGMA * (air + K) ** 4 * (view * all + 1 - view); };
  const evapo = g.evapo[seasonOf(env.month)] * ramp(cfg.growC[0], cfg.growC[1], tA), snow = weatherOf(env).cover > 0.5;
  const surface = (tau: number, view: number, air: number): number => {
    const net = (1 - albedo) * (sun.dniWm2 * sinH * tau + sky.dhiWm2 * view) + g.emissivity * (skyE(view, air) - SIGMA * (air + K) ** 4), t = air + (net * (1 - g.soilShare - (net > 0 ? evapo : 0))) / (g.h[0] + g.h[1] * env.windSpeed + 4 * g.emissivity * SIGMA * (air + K) ** 3);
    return snow ? Math.min(0, t) : t;
  };
  const base = tree.pos[1], tau = through(crown, at(base), sun.dir), low = at(base), head = at(base + h.heightM), viewLow = skyView(crown, low), viewHead = skyView(crown, head), airShade = tA - drop, sunny = surface(1, 1, tA), shady = surface(tau, viewLow, airShade);
  const reach = Math.sqrt(crown.radii[0] * crown.radii[2]), near = 1 - 1 / Math.sqrt(1 + (reach / h.heightM) ** 2), body = h.fp[0] * Math.cos(((sun.elevationDeg * (1 - sun.elevationDeg ** 2 / h.fp[1])) * Math.PI) / 180);
  const radiant = (beam: number, view: number, air: number, floor: [number, number, number][]): number => {
    const long = 0.5 * skyE(view, air) + 0.5 * floor.reduce((sum, [share, t]) => sum + share * g.emissivity * SIGMA * (t + K) ** 4, 0), short = 0.5 * sky.dhiWm2 * view + 0.5 * albedo * floor.reduce((sum, [share, , light]) => sum + share * light, 0) + body * sun.dniWm2 * beam;
    return ((long + (h.absorb / h.emissivity) * short) / SIGMA) ** 0.25 - K;
  };
  const wind = Math.max(h.minMs, env.windSpeed), hc = h.hc * wind ** h.hcExp, feels = (air: number, mrt: number) => (hc * air + h.hr * mrt) / (hc + h.hr);
  const bright = sky.ghiWm2, dim = sun.dniWm2 * sinH * tau + sky.dhiWm2 * viewLow, mrt = radiant(1, 1, tA, [[1, sunny, bright]]), mrtShade = radiant(through(crown, head, sun.dir), viewHead, airShade, [[near, shady, dim], [1 - near, sunny, bright]]);
  const walls = wallsOf(shapeToPoints(project.room.shape)), shade = shadeOf(project), windowW = outside(project).reduce((sum, o) => {
    const wall = walls[o.wall], cos = wall ? facing(wall, sun.dir) : 0;
    return cos > 0 ? sum + sun.dniWm2 * cos * o.width * o.height * glassGain(project, o) * (1 - reaching(wall, project, sun, shade, { from: o.offset, to: o.offset + o.width, y0: o.sill, y1: o.sill + o.height })) : sum;
  }, 0);
  const wallC = Math.max(0, ...solAir(project, env, walls, shade).map((w) => w.bare - w.t));
  return { airC: tA, shadeAirC: airShade, groundC: sunny, shadeGroundC: shady, feelsC: feels(tA, mrt), shadeFeelsC: feels(airShade, mrtShade), blockedPct: 100 * (1 - tau), windowW, wallC, at: [low[0], low[2]] };
}
