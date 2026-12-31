import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { QUALITY_DX } from '../src/contracts';
import { addHeater, newProject } from '../src/project/edits';
import { cavitySetup, dhcSetup, roomParams, timeStep, verifySetup } from '../src/solver/core/cases';
import { BYTES_PER_CELL, KIND, SURF_STRIDE, cpuDustStep, cpuStats, cpuStep, cpuTempStep, cpuWallStep, createState } from '../src/solver/core/reference';
import { openingU } from '../src/leaks/cracks';
import { carryState } from '../src/solver/carry/carry';
import { buildRoom, settleSpeed, wallU } from '../src/solver/core/room';
import { wallBudget } from '../src/solver/walls/walls';
import { CY } from '../src/solver/lbmProbe';
import { AUX, CELL, voxelize } from '../src/voxel/voxelizer';

const { tBad, uBad } = physics.run;
const sum = (a: Float32Array) => a.reduce((s, v) => s + v, 0);

const POLAR = { month: 1, latitudeDeg: 85 }; // polar night: the sun does not warm the wall

describe('core (CPU reference)', () => {
  it('units match the table in PHYSICS.md', () => {
    const env = newProject().env;
    expect([timeStep(0.16), timeStep(0.08), timeStep(0.04)].map((v) => Number(v.toFixed(4)))).toEqual([0.016, 0.008, 0.004]);
    for (const dx of Object.values(QUALITY_DX)) expect(roomParams(dx, env).tau0).toBeCloseTo(Math.max(physics.lbm.tauMin, 0.5 + (3 * physics.lbm.nuBg * timeStep(dx)) / (dx * dx)), 9);
    expect(roomParams(0.08, env).gBeta * 293).toBeCloseTo(0.00785, 4);
    expect(roomParams(0.08, env).tRef).toBe(env.indoorStartC);
    expect(BYTES_PER_CELL).toBe(212);
    expect(cavitySetup().params.tau0).toBeCloseTo(0.5384, 4);
    expect(dhcSetup().params.tau0).toBeCloseTo(0.5512, 3);
  });

  it('a still closed room of even temperature stays still', () => {
    const closed = newProject();
    closed.env = { ...closed.env, ...POLAR, outdoorTempC: closed.env.indoorStartC };
    closed.room = { ...closed.room, wallThickness: 0.5 };
    const setup = buildRoom(voxelize(closed, 0.16), closed).setup;
    const state = createState(setup);
    cpuStep(setup, state, 5);
    const stats = cpuStats(setup, state, tBad, uBad);
    expect(stats.maxU).toBe(0);
    expect([stats.minT, stats.maxT, stats.bad]).toEqual([setup.t0, setup.t0, 0]);
    expect(stats.count).toBe(setup.flags.filter((f) => (f & 7) === KIND.FLUID).length);
  });

  it('box with a hot and a cold wall: mass is conserved, temperature stays in range, a flow appears', () => {
    const base = dhcSetup({ ...physics.selftest.dhc, n: 10 });
    const state = createState(base);
    cpuStep(base, state, 120);
    const stats = cpuStats(base, state, tBad, uBad);
    expect(Math.abs(sum(state.h))).toBeLessThan(1e-4);
    expect(stats.bad).toBe(0);
    expect(stats.minT).toBeGreaterThanOrEqual(-0.5);
    expect(stats.maxT).toBeLessThanOrEqual(0.5);
    expect(stats.maxU).toBeGreaterThan(1e-3);
    expect(Math.abs(stats.meanT)).toBeLessThan(1e-3);
  });

  it('stable with a moving lid and a pressure port', () => {
    const setup = verifySetup();
    const state = createState(setup);
    cpuStep(setup, state, physics.selftest.verify.steps);
    const stats = cpuStats(setup, state, tBad, uBad);
    expect(stats.bad).toBe(0);
    expect(stats.maxU).toBeGreaterThan(0.005);
    expect(stats.maxU).toBeLessThan(0.1);
    expect(stats.minT).toBeGreaterThanOrEqual(-physics.selftest.verify.dT);
    expect(stats.maxT).toBeLessThanOrEqual(physics.selftest.verify.dT);
  });

  it('room model: U values, heater flux and heat balance of one step', () => {
    const p = newProject();
    p.room = { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4, wallMaterial: 'brick', wallThickness: 0.3 };
    p.env = { ...p.env, ...POLAR, outdoorTempC: -5, indoorStartC: 20, infiltrationAch: 0.5, windSpeed: 2, cloud: 100 };
    p.openings = [{ id: 'w1', kind: 'window', wall: 0, offset: 0.8, width: 0.96, height: 0.96, sill: 0.8, openPercent: 0, glazing: 'double' }];
    p.heaters = [
      { id: 'h1', kind: 'electric', powerW: 1000, on: true, pos: [2.4, 0, 0.8], rotY: 0, size: [0.64, 0.48, 0.32], thermostatC: 21 },
      { id: 'h2', kind: 'floor', powerW: 600, on: true, pos: [0.8, 0, 2.4], rotY: 0, size: [1.6, 0.05, 1.6] },
    ];
    expect(wallU(p.room)).toBeCloseTo(1 / (0.13 + 0.3 / 0.77 + 0.04), 6);
    const model = buildRoom(voxelize(p, 0.16), p);
    expect(model.achInf).toBeGreaterThan(0.05);
    expect(model.volumeM3).toBeCloseTo((6000 - 24) * 0.16 ** 3, 6);
    expect(model.heaters.map((h) => h.faces)).toEqual([2 * (4 * 3 + 3 * 2) + 4 * 2, 100]);
    expect(model.heaters[0].probe).toBe(0);
    expect(model.setup.probes?.length).toBe(2);
    const state = createState(model.setup), before = state.t.slice(), { every = 1 } = model.setup.walls ?? {};
    for (let k = 0; k < 2; k++) cpuWallStep({ ...model.setup, walls: undefined }, state);
    const budget = wallBudget(model.setup, 0.16, state.t, state.macro), start = model.setup.walls?.start ?? new Float32Array(2);
    const walls = 4 * 20 * 15 - 36, ua = (walls * wallU(p.room) + 36 * openingU(p.openings[0])) * 0.16 * 0.16;
    const leak = (model.achInf / 3600) * model.volumeM3 * 1206, floorW = 600;
    expect(every * model.setup.dt).toBeCloseTo(physics.walls.stepS, 1);
    expect(budget.areaM2).toBeCloseTo((4 * 20 * 15 + 2 * 400 - 4 * 2) * 0.16 * 0.16, 6);
    expect(Math.abs(budget.outW / (ua * 25) - 1)).toBeLessThan(0.02);
    expect(start[1]).toBeGreaterThan(12);
    expect(start[1]).toBeLessThan(18);
    state.t.set(createState(model.setup).t);
    const loss = wallBudget(model.setup, 0.16, state.t, state.macro).airW;
    cpuTempStep(model.setup, state);
    let gain = 0;
    for (let i = 0; i < before.length; i++) if (model.setup.flags[i] === KIND.FLUID) gain += state.t[i] - before[i];
    expect(gain * model.wattsPerLattice).toBeCloseTo(1000 * (1 - physics.walls.radiantShare.electric) - loss - leak * 25, 0);
    const off = model.surfaces([false, true]), on = model.surfaces([true, true]), s = model.heaters[0].surface * SURF_STRIDE + 2, pad = model.heaters[1].surface * SURF_STRIDE + 11, wall = SURF_STRIDE + 11;
    expect((on[pad] - on[wall]) * 100 * 0.16 * 0.16).toBeCloseTo(floorW, 2);
    expect((on[wall] - off[wall]) * budget.areaM2).toBeCloseTo(1000 * physics.walls.radiantShare.electric, 2);
    expect([off[s], on[s] > 0]).toEqual([0, true]);
  });

  it('a curtain raises the port resistance, changing the opening does not change the fluid cells', () => {
    const p = newProject();
    p.openings = [{ id: 'w1', kind: 'window', wall: 0, offset: 1, width: 1.2, height: 1.4, sill: 0.9, openPercent: 100, glazing: 'double' }];
    const open = buildRoom(voxelize(p, 0.16), p);
    const port = (open.setup.flags.find((f) => (f & 7) === KIND.PORT) ?? 0) >>> 8;
    expect(open.setup.surf[port * SURF_STRIDE + 3]).toBe(0);
    const q = { ...p, objects: [{ id: 'c1', kind: 'curtain' as const, pos: [0.08, 0.8, 1.6] as [number, number, number], rotY: 90 as const, size: [1.4, 1.6, 0.05] as [number, number, number], attachTo: 'w1' }] };
    expect(buildRoom(voxelize(q, 0.16), q).setup.surf[port * SURF_STRIDE + 3]).toBe(physics.room.curtainZeta);
    const half = { ...p, openings: [{ ...p.openings[0], openPercent: 50 }] };
    const other = buildRoom(voxelize(half, 0.16), half).setup;
    expect(other.flags.every((f, i) => (f === 0) === (open.setup.flags[i] === 0))).toBe(true);
    expect(other.flags.some((f, i) => f !== open.setup.flags[i])).toBe(true);
    expect(open.warn).toBe(true);
  });

  it('dust: Stokes velocity, mass balance and positivity (CPU)', () => {
    expect(settleSpeed(0)).toBeCloseTo(3.5e-5, 6);
    expect(settleSpeed(1)).toBeCloseTo(1.11e-3, 5);
    const setup = verifySetup();
    const state = createState(setup), start = cpuStats(setup, state, tBad, uBad).dust;
    cpuStep(setup, state, 60);
    const d = cpuStats(setup, state, tBad, uBad).dust;
    const change = d.sum[0] + d.sum[1] - start.sum[0] - start.sum[1], budget = d.port + d.src - d.dep - d.pur;
    expect(Math.abs(change - budget) / Math.max(Math.abs(d.src), 1)).toBeLessThan(1e-4);
    expect([d.dep > 0, d.pur > 0, d.src > 0, d.breathN > 0]).toEqual([true, true, true, true]);
    expect(state.c.every((v) => v >= 0)).toBe(true);
  });

  it('dust: carpet, fabric, purifier and curtain faces', () => {
    const p = newProject();
    p.room = { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4, wallThickness: 0.5 };
    p.env = { ...p.env, pm25: 35, pm10: 60, indoorSource: { on: true, mgPerH: 10 } };
    p.openings = [{ id: 'w1', kind: 'window', wall: 0, offset: 0.8, width: 0.96, height: 0.96, sill: 0.8, openPercent: 100, glazing: 'double' }];
    p.objects = [
      { id: 'o1', kind: 'sofa', pos: [2.4, 0, 2.4], rotY: 0, size: [0.8, 0.8, 0.8] },
      { id: 'o2', kind: 'purifier', pos: [0.4, 0, 0.4], rotY: 0, size: [0.32, 0.64, 0.32], flowM3h: 300 },
      { id: 'o3', kind: 'carpet', pos: [1.2, 0, 1.6], rotY: 0, size: [1.6, 0.05, 0.96] },
      { id: 'o4', kind: 'curtain', pos: [0.08, 0.7, 1.28], rotY: 90, size: [1.16, 1.16, 0.05], attachTo: 'w1' },
    ];
    const grid = voxelize(p, 0.16), model = buildRoom(grid, p), dust = model.setup.dust;
    const sofaCells = grid.types.filter((type, c) => type === CELL.SOLID && (grid.aux[c] & AUX.INDEX) === 1).length;
    if (!dust) throw new Error('no dust setup');
    const { dsurf, params } = dust, ksCount = (ks: number) => model.setup.flags.filter((f) => (f & 7) === KIND.SOLID && dsurf[(f >>> 8) * 12] === ks).length;
    expect(ksCount(physics.dust.ks.carpet)).toBe(60);
    expect(sofaCells).toBeLessThan(125);
    const draped = model.setup.flags.filter((f, c) => (f & 7) === KIND.SOLID && dsurf[(f >>> 8) * 12] === physics.dust.ks.textile && (grid.types[c] === CELL.WALL || grid.types[c] === CELL.GLASS)).length;
    expect(draped).toBeGreaterThan(0);
    expect(ksCount(physics.dust.ks.textile)).toBe(sofaCells + draped);
    const port = (model.setup.flags.find((f) => (f & 7) === KIND.PORT) ?? 0) >>> 8;
    expect([dsurf[port * 12 + 4], dsurf[port * 12 + 5]]).toEqual([Math.fround(0.9 * 35), Math.fround(0.7 * 25)]);
    expect([dsurf[port * 12 + 2], dsurf[port * 12 + 3]]).toEqual([Math.fround((1 - 0.9) * 35), Math.fround((1 - 0.7) * 25)]);
    expect(params.c0).toEqual([0.8 * 35, 0.4 * 25]);
    const pur = (model.setup.flags.find((f) => (f & 7) === KIND.SOLID && dsurf[(f >>> 8) * 12 + 2] > 0) ?? 0) >>> 8;
    const faces = 4 * 2 * 2, dtd = model.setup.dt * params.every;
    expect(dsurf[pur * 12 + 2] * faces * 0.16 ** 3 / dtd * 3600).toBeCloseTo(300, 1);
    const low = Math.round(0.5 / 0.16), row = (c: number) => Math.floor(c / grid.meta.nx) % grid.meta.ny;
    const sofaLow = grid.types.filter((type, c) => type === CELL.SOLID && (grid.aux[c] & AUX.INDEX) === 1 && row(c) <= low).length;
    const cells = 400 * low - (sofaLow + 2 * 2 * 3);
    expect((params.src[0] + params.src[1]) * cells * 0.16 ** 3 / dtd * 3.6).toBeCloseTo(10, 3);
    expect(model.floorM2).toBeCloseTo(3.2 * 3.2, 6);
  });

  it('purifier: draws from 4 sides, blows clean air from the top, mass is conserved', () => {
    const p = newProject(), dx = 0.16;
    p.room = { ...p.room, shape: { kind: 'rect', w: 2.4, d: 2.4 }, height: 2.4, wallThickness: 0.5 };
    p.env = { ...p.env, outdoorTempC: p.env.indoorStartC, pm25: 35, pm10: 60, indoorSource: { on: false, mgPerH: 0 } };
    p.objects = [{ id: 'o1', kind: 'purifier', pos: [1.2, 0, 1.2], rotY: 0, size: [0.32, 0.64, 0.32], flowM3h: 300 }];
    const grid = voxelize(p, dx), model = buildRoom(grid, p), { setup } = model, { nx, ny, origin } = grid.meta;
    const at = (x: number, y: number, z: number) => Math.floor((x - origin[0]) / dx) + nx * (Math.floor((y - origin[1]) / dx) + ny * Math.floor((z - origin[2]) / dx));
    const out = 300 / 3600 / (4 * dx * dx), lat = (out * setup.dt) / dx;
    expect(setup.dt).toBeCloseTo(timeStep(dx, out), 9);
    expect(model.fans).toHaveLength(1);
    const state = createState(setup), start = cpuStats(setup, state, tBad, uBad).dust, n = setup.flags.length;
    cpuStep(setup, state, 160);
    let mass = 0;
    setup.flags.forEach((f, i) => { if (f === KIND.FLUID) for (let q = 0; q < 19; q++) mass += state.h[q * n + i]; });
    expect(Math.abs(mass) / n).toBeLessThan(1e-5);
    const above = at(1.2 - 0.01, 0.72, 1.2 - 0.01), side = at(1.2 - 0.25, 0.2, 1.2 - 0.01);
    expect(state.macro[4 * above + 1]).toBeGreaterThan(0.3 * lat);
    expect(state.macro[4 * side]).toBeGreaterThan(0);
    const d = cpuStats(setup, state, tBad, uBad).dust;
    expect(state.c[2 * above]).toBeLessThan((0.5 * d.sum[0]) / setup.flags.filter((f) => f === KIND.FLUID).length);
    const change = d.sum[0] + d.sum[1] - start.sum[0] - start.sum[1], budget = d.port + d.src - d.dep - d.pur;
    expect(d.pur).toBeGreaterThan(0);
    expect(Math.abs(change - budget) / d.pur).toBeLessThan(1e-3);
  });

  it('when the quality changes the state moves to the new grid (temperature, dust, velocity, settled dust)', () => {
    const p = newProject();
    p.room = { ...p.room, shape: { kind: 'rect', w: 2.4, d: 2.4 }, height: 2.4 };
    const a = voxelize(p, 0.16), b = voxelize(p, 0.08), sa = buildRoom(a, p).setup, sb = buildRoom(b, p).setup, n = sa.flags.length;
    const t = new Float32Array(n), macro = new Float32Array(4 * n), dust = new Float32Array(2 * n), acc = new Float32Array(4 * n);
    for (let i = 0; i < n; i++) {
      const y = Math.floor(i / a.meta.nx) % a.meta.ny;
      t[i] = 15 + y; dust[2 * i] = 30; dust[2 * i + 1] = 10; macro[4 * i + 1] = 0.02; acc[4 * i] = sa.flags[i] === KIND.FLUID ? 5 : 0;
    }
    const ref = (s: typeof sa, m: typeof a.meta) => ({ dims: s.dims, dx: m.dx, origin: m.origin, flags: s.flags, dt: s.dt });
    const out = carryState(ref(sa, a.meta), { t, macro, dust, acc }, ref(sb, b.meta)), m = sb.flags.length;
    const fluid = [...sb.flags.keys()].filter((i) => sb.flags[i] === KIND.FLUID);
    const at = (y: number) => out.t[Math.floor((1.2 - b.meta.origin[0]) / 0.08) + b.meta.nx * (Math.floor((y - b.meta.origin[1]) / 0.08) + b.meta.ny * Math.floor((1.2 - b.meta.origin[2]) / 0.08))];
    expect(at(1.0)).toBeGreaterThan(at(0.5));
    expect(Math.abs(at(1.0) - (15 + (1.0 + 0.16) / 0.16 - 0.5))).toBeLessThan(0.6);
    expect(fluid.every((i) => Math.abs(out.dust[2 * i] - 30) < 1e-4 && Math.abs(out.dust[2 * i + 1] - 10) < 1e-4)).toBe(true);
    const k = (sa.dt / 0.16) * (0.08 / sb.dt), i0 = fluid[fluid.length >> 1];
    expect(out.macro[4 * i0 + 1]).toBeCloseTo(0.02 * k, 6);
    let rho = 0, my = 0;
    for (let q = 0; q < 19; q++) { rho += out.h[q * m + i0]; my += out.h[q * m + i0] * CY[q]; }
    expect(Math.abs(rho)).toBeLessThan(1e-6);
    const sum = (arr: Float32Array, dx: number) => arr.reduce((s, v, i) => s + (i % 4 === 0 ? v : 0), 0) * dx ** 3;
    expect(sum(out.acc, 0.08) / sum(acc, 0.16)).toBeCloseTo(1, 4);
    expect(my).toBeCloseTo(out.macro[4 * i0 + 1], 6);
  });

  it('NaN counts as a bad cell', () => {
    const setup = verifySetup();
    const state = createState(setup);
    state.t[setup.flags.findIndex((f) => (f & 7) === KIND.FLUID)] = NaN;
    expect(cpuStats(setup, state, tBad, uBad).bad).toBe(1);
    cpuStep(setup, state, 3);
    expect(cpuStats(setup, state, tBad, uBad).bad).toBeGreaterThan(1);
  });

  it('baseboard: the power is shared by its own faces and the wall faces above, the total is kept, wall layers stay', () => {
    const base = addHeater(newProject(), 'radiator', 'baseboard');
    if ('error' in base) throw new Error('plintus');
    const p = base.project, model = buildRoom(voxelize(p, 0.08), p), { dims: [nx, ny], flags, surf } = model.setup;
    const first = model.heaters[0].surface, last = first + p.heaters.length;
    let watts = 0, own = 0, strip = 0;
    for (let i = 0; i < flags.length; i++) {
      if (flags[i] !== KIND.FLUID) continue;
      for (const step of [1, -1, nx, -nx, nx * ny, -nx * ny]) {
        const f = flags[i + step], o = (f >>> 8) * SURF_STRIDE;
        if ((f & 7) !== KIND.SOLID) continue;
        watts += surf[o + 11] * 0.08 * 0.08;
        if (!surf[o + 2]) continue;
        watts += surf[o + 2] * model.wattsPerLattice;
        if (f >>> 8 >= first && f >>> 8 < last) own++;
        else { strip++; expect(surf[o + 8]).toBe(surf[SURF_STRIDE + 8]); }
      }
    }
    expect(watts / p.heaters.reduce((sum, h) => sum + h.powerW, 0)).toBeCloseTo(1, 3);
    expect(surf[SURF_STRIDE + 8]).toBeGreaterThan(0);
    expect(strip).toBeGreaterThan(own);
  });


  it('heater guard: full power up to 90 C of the air next to it, half at 100 C, zero above 110 C', () => {
    const p = newProject();
    p.room = { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4 };
    p.heaters = [{ id: 'h1', kind: 'electric', powerW: 1000, on: true, pos: [1.6, 0, 1.6], rotY: 0, size: [0.64, 0.48, 0.32] }];
    const model = buildRoom(voxelize(p, 0.16), p), { maxC, bandK } = physics.room.heaterLimit;
    const gain = (airC: number, on: boolean) => {
      const setup = { ...model.setup, surf: model.surfaces([on]) }, state = createState(setup);
      state.t.fill(airC);
      cpuTempStep(setup, state);
      let sum = 0;
      for (let i = 0; i < state.t.length; i++) if (setup.flags[i] === KIND.FLUID) sum += state.t[i] - airC;
      return sum * model.wattsPerLattice;
    };
    const watts = (airC: number) => gain(airC, true) - gain(airC, false);
    const conv = 1000 * (1 - physics.walls.radiantShare.electric);
    expect(watts(20)).toBeCloseTo(conv, 0);
    expect(watts(maxC - bandK)).toBeCloseTo(conv, 0);
    expect(watts(maxC - bandK / 2)).toBeCloseTo(conv / 2, 0);
    expect(watts(maxC + 5)).toBeCloseTo(0, 3);
  });


  it('settling on walls is proportional to the air speed next to them (0.2 .. 5 times), settling on the floor does not change', () => {
    const p = newProject();
    p.room = { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4 };
    p.env = { ...p.env, ...POLAR, outdoorTempC: p.env.indoorStartC };
    const model = buildRoom(voxelize(p, 0.16), p), setup = model.setup, dust = setup.dust, [nx, ny] = setup.dims, { u0, min, max } = physics.dust.wall;
    if (!dust) throw new Error('no dust setup');
    const lat = (u0 * setup.dt) / 0.16;
    expect(dust.dsurf[12 + 7]).toBeCloseTo(1 / lat, 3);
    const settled = (speed: number) => {
      const state = createState(setup);
      for (let i = 0; i < setup.flags.length; i++) state.macro[4 * i] = speed;
      cpuDustStep(setup, state);
      let wall = 0, floor = 0;
      for (let i = 0; i < setup.flags.length; i++) if (Math.floor(i / nx) % ny === 1) floor += state.acc[4 * i]; else wall += state.acc[4 * i];
      return { wall, floor };
    };
    const still = settled(0), slow = settled(lat), fast = settled(2 * lat), storm = settled(100 * lat);
    expect(slow.wall / still.wall).toBeCloseTo(1 / min, 2);
    expect(fast.wall / slow.wall).toBeCloseTo(2, 2);
    expect(storm.wall / slow.wall).toBeCloseTo(max, 2);
    expect(still.floor).toBeGreaterThan(0);
  });

});
