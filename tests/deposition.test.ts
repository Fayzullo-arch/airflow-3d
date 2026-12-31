import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { newProject } from '../src/project/edits';
import { DSURF_STRIDE, KELVIN, KIND, THERMO, cpuDustStep, createState } from '../src/solver/core/reference';
import { buildRoom, mobility } from '../src/solver/core/room';
import { voxelize } from '../src/voxel/voxelizer';

const DX = 0.16, START = 20;

function room(outC: number) {
  const p = newProject();
  p.room = { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4, wallMaterial: 'brick', wallThickness: 0.3 };
  p.env = { ...p.env, month: 1, latitudeDeg: 85, outdoorTempC: outC, indoorStartC: START };
  p.objects = [{ id: 'o1', kind: 'sofa', pos: [1.6, 0, 1.6], rotY: 0, size: [0.8, 0.8, 0.8] }];
  const setup = buildRoom(voxelize(p, DX), p).setup, dust = setup.dust;
  if (!dust) throw new Error('chang sozlamasi yo‘q');
  const state = createState(setup);
  cpuDustStep(setup, state);
  const [nx, ny] = setup.dims, steps = [1, -1, nx, -nx, nx * ny, -nx * ny];
  const lone = (pick: (surface: number) => boolean): { cell: number; o: number } => {
    for (let i = 0; i < setup.flags.length; i++) {
      if (setup.flags[i] !== KIND.FLUID) continue;
      const solid = steps.filter((step) => (setup.flags[i + step] & 7) === KIND.SOLID);
      if (solid.length === 1 && Math.abs(solid[0]) !== nx && pick(setup.flags[i + solid[0]] >>> 8)) return { cell: i, o: (setup.flags[i + solid[0]] >>> 8) * DSURF_STRIDE };
    }
    throw new Error('yakka yuzli katak topilmadi');
  };
  const walls = dust.dsurf.length / DSURF_STRIDE - 4; // oxirgi 4 yuza: devorlar
  return { setup, dust, state, lone, isWall: (surface: number) => surface >= walls };
}

describe('sirtga cho‘kish: termoforez va elektrostatika', () => {
  it('Talbot koeffitsienti va elektr harakatchanligi (1 va 6 mkm)', () => {
    expect(THERMO[0]).toBeCloseTo(0.2917, 3);
    expect(THERMO[1]).toBeCloseTo(0.1813, 3);
    expect(mobility(0) / 2.588e-9).toBeCloseTo(1, 2);
    expect(mobility(1) / 9.31e-10).toBeCloseTo(1, 2);
  });

  it('sovuq devor changni tortadi (~1e-5 m/s), iliq devor itaradi', () => {
    const cold = room(-5), { dust, setup } = cold, wall = cold.lone(cold.isWall), p = dust.params, calm = physics.dust.wall.min;
    const ts = setup.walls?.start[wall.o / DSURF_STRIDE] ?? START, flux = dust.dsurf[wall.o + 10] * physics.walls.hc.side * (START - ts);
    expect(dust.dsurf[wall.o + 10] / (setup.params.toG ?? 0)).toBeCloseTo(1, 5);
    expect(ts).toBeLessThan(START - 2);
    const drift = (c: number) => (THERMO[c] * p.every * flux) / (START + KELVIN);
    const expected = [0, 1].reduce((sum, c) => sum + Math.max(0, dust.dsurf[wall.o] * p.vt * calm + drift(c)) * p.c0[c], 0);
    expect(cold.state.acc[4 * wall.cell] / expected).toBeCloseTo(1, 5);
    const metresPerS = (drift(0) / p.every) * (DX / setup.dt);
    expect(metresPerS).toBeGreaterThan(0.8e-5);
    expect(metresPerS).toBeLessThan(1.6e-5);
    const even = room(START), same = even.lone(even.isWall);
    expect(cold.state.acc[4 * wall.cell]).toBeGreaterThan(3 * even.state.acc[4 * same.cell]);
    const warm = room(35), hot = warm.lone(warm.isWall);
    expect(warm.state.acc[4 * hot.cell]).toBe(0);
  });

  it('mato: mayda chang zaryad bilan tortiladi (ikki qutbli: yarmi tortiladi, yarmi itariladi), yirigiga ta’sir yo‘q', () => {
    const { dust, state, lone } = room(START), p = dust.params, ks = physics.dust.ks.textile;
    const side = lone((surface) => dust.dsurf[surface * DSURF_STRIDE] === ks), v0 = ks * p.vt * physics.dust.wall.min, drift = [dust.dsurf[side.o + 8], dust.dsurf[side.o + 9]];
    expect(drift[0] / ((mobility(0) * physics.dust.electro.fieldVm.textile * p.every) / (dust.dsurf[DSURF_STRIDE + 7] * physics.dust.wall.u0))).toBeCloseTo(1, 4);
    expect(drift[0]).toBeGreaterThan(v0);
    expect(drift[1]).toBeLessThan(v0);
    const expected = 0.5 * (v0 + drift[0]) * p.c0[0] + v0 * p.c0[1];
    expect(state.acc[4 * side.cell] / expected).toBeCloseTo(1, 5);
    expect(dust.dsurf[DSURF_STRIDE + 8]).toBe(0);
  });
});
