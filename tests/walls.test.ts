import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { newProject } from '../src/project/edits';
import { H_RAD, KIND, SURF_STRIDE, cpuStep, createState } from '../src/solver/core/reference';
import { buildRoom, wallU } from '../src/solver/core/room';
import { slabOf, wallBudget } from '../src/solver/walls/walls';
import { voxelize } from '../src/voxel/voxelizer';

const { walls: cfg, materials: mat } = physics, H = cfg.hc.side + H_RAD, STEP = cfg.stepS;

// One-dimensional wall: the surface is cooled by 0 C air with h = H, 20 C at the start; heat given off (J/m2)
function cooled(c: number[], k: number[], dt: number, seconds: number): number {
  const t = c.map(() => 20);
  let taken = 0;
  for (let time = 0; time < seconds; time += dt) {
    const flux = H * t[0], q = t.slice(1).map((v, i) => k[i] * (v - t[i]));
    taken += flux * dt;
    t.forEach((_, i) => { t[i] += c[i] * ((q[i] ?? 0) - (i ? q[i - 1] : flux)); });
  }
  return taken;
}

describe('heat capacity of walls and furniture', () => {
  it('a three-layer wall agrees with the exact (2 mm) solution within 6 % after 10 minutes and 1 hour', () => {
    for (const [name, depth] of [['brick', 0.3], ['concrete', 0.2], ['drywall', 0.1], ['wood', 0.05]] as const) {
      const lambda = mat.lambda[name], rhoC = cfg.rhoC[name], { c, k } = slabOf({ depth, rhoC, r: depth / lambda, back: 0 }, STEP, 0);
      const n = Math.round(depth / 0.002), h = depth / n, dt = Math.min(STEP, (0.3 * rhoC * h * h) / lambda);
      const fine = (seconds: number) => cooled(new Array<number>(n).fill(dt / (rhoC * h)), [lambda / (h * 1.5), ...new Array<number>(n - 2).fill(lambda / h)], dt, seconds);
      for (const seconds of [600, 3600]) expect(Math.abs(cooled(c, k, STEP, seconds) / fine(seconds) - 1), `${name} ${seconds}`).toBeLessThan(0.06);
    }
  });

  it('in the steady state the flux equals the U value (ISO 6946: 1 / Rsi = h_c + h_r)', () => {
    const { room } = newProject(), wall = slabOf({ depth: room.wallThickness, rhoC: cfg.rhoC[room.wallMaterial], r: room.wallThickness / mat.lambda[room.wallMaterial], back: mat.rse }, STEP, -5);
    expect(1 / H).toBeCloseTo(mat.rsi, 2);
    const u = 1 / (1 / H + wall.k.reduce((sum, k) => sum + 1 / k, 0));
    expect(u / wallU(room)).toBeCloseTo(1, 1);
    expect(Math.abs(u / wallU(room) - 1)).toBeLessThan(0.02);
  });

  it('energy is conserved: heater power = air, walls and outward flow (CPU)', () => {
    const p = newProject(), dx = 0.16;
    p.room = { ...p.room, shape: { kind: 'rect', w: 2.4, d: 2.4 }, height: 2.4, wallMaterial: 'brick', wallThickness: 0.3 };
    p.env = { ...p.env, outdoorTempC: 0, indoorStartC: 20, windSpeed: 0, cloud: 100, infiltrationAch: 0 };
    p.openings = []; p.objects = [];
    p.heaters = [{ id: 'h', kind: 'electric', powerW: 1000, on: true, pos: [1.2, 0, 1.2], rotY: 0, size: [0.32, 0.48, 0.32] }];
    const model = buildRoom(voxelize(p, dx), p), setup = { ...model.setup, surf: model.surfaces([true]) }, state = createState(setup), every = setup.walls?.every ?? 1;
    const air = () => state.t.reduce((sum, t, i) => sum + (setup.flags[i] === KIND.FLUID ? t : 0), 0) * model.wattsPerLattice * setup.dt;
    cpuStep(setup, state, every);
    const a = wallBudget(setup, dx, state.t, state.macro), airA = air();
    cpuStep(setup, state, 2 * every);
    const b = wallBudget(setup, dx, state.t, state.macro), seconds = 2 * every * setup.dt, leakW = ((model.achInf * model.volumeM3) / 3600) * physics.air.rhoCp * 20;
    expect(((air() - airA + b.storedJ - a.storedJ) / seconds + 0.5 * (a.outW + b.outW) + leakW) / 1000).toBeCloseTo(1, 1);
    const share = setup.surf[SURF_STRIDE + 11] * a.areaM2;
    expect(share).toBeCloseTo(1000 * cfg.radiantShare.electric, 1);
  });
});
