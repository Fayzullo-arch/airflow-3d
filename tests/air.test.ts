import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { createExchange, mixedAge, type Means } from '../src/air/forecast';
import { peaksOf, worstLevels } from '../src/air/cells';
import { newProject } from '../src/project/edits';
import { aheadRef, cpuAirStep, emitPpm, grade, levelOf, loopFaces, LEVEL1, LEVEL2, o2Pct } from '../src/solver/air/ref';
import { cpuStep, createState, KIND } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { voxelize } from '../src/voxel/voxelizer';

const cfg = physics.airq, every = physics.dust.every;
const sealed = () => { const p = newProject(); return { ...p, room: { ...p.room, shape: { kind: 'rect' as const, w: 2.4, d: 2.4 }, wallThickness: 0.5 }, env: { ...p.env, infiltrationAch: 0, windSpeed: 0 }, openings: [], heaters: [], objects: [] }; };

describe('CO2 and age of air', () => {
  it('limits: 1 - stuffy, 2 - harmful; the worst of three signs; oxygen is the inverse of CO2', () => {
    expect(grade([LEVEL1[0], 0, 0])).toBeCloseTo(1, 9);
    expect(grade([0, LEVEL2[1], 0])).toBeCloseTo(2, 9);
    expect(grade([LEVEL1[0] / 2, 0, (LEVEL1[2] + LEVEL2[2]) / 2])).toBeCloseTo(1.5, 9);
    expect([0.99, 1, 1.99, 2].map(levelOf)).toEqual([0, 1, 1, 2]);
    expect(o2Pct(0)).toBe(cfg.outdoorO2Pct);
    expect(o2Pct(8500)).toBeCloseTo(cfg.outdoorO2Pct - 1, 9);
    expect(emitPpm(20, 10, 0.001, 3600)).toBeCloseTo(2e6, 3); // 20 l of CO2 in 10 l of air
  });

  it('closed room: CO2 grows only from breathing, the age by 1 s per second; transport does not change the sum', () => {
    const built = buildRoom(voxelize(sealed(), 0.16), sealed()), { setup } = built, s = createState(setup), n = setup.flags.length;
    for (let k = 0; k < 60; k++) cpuStep(setup, s);
    const fluid = [...setup.flags.keys()].filter((i) => (setup.flags[i] & 7) === KIND.FLUID), list: [number, number][] = fluid.slice(200, 208).map((i) => [i, 5]);
    let c = new Float32Array(2 * n);
    fluid.forEach((i) => { c[2 * i] = 500 + (i % 7) * 40; });
    const sum = (q: 0 | 1) => fluid.reduce((t, i) => t + c[2 * i + q], 0), was = sum(0), steps = 20;
    let mean: [number, number] = [was / fluid.length, 0];
    for (let k = 0; k < steps; k++) { c = cpuAirStep(setup, c, { macro: s.macro, sup: new Float32Array(8192), mean, list }) as Float32Array<ArrayBuffer>; mean = [sum(0) / fluid.length, sum(1) / fluid.length]; }
    expect(sum(0) - was).toBeGreaterThan(0);
    expect(Math.abs((sum(0) - was) / (steps * 8 * 5) - 1)).toBeLessThan(1e-3);
    expect(Math.abs(mean[1] / (steps * every * setup.dt) - 1)).toBeLessThan(1e-3);
    expect(Math.min(...fluid.map((i) => c[2 * i]))).toBeGreaterThan(499);
  });

  it('acceleration: the mean equals the solution of the mixed room equation, a stale spot clears more slowly', () => {
    const q = { extraS: 7200, kCo2: 0.5 / 3600, kAge: 0.5 / 3600, gain: 700 / 3600 };
    let co2 = 300, age = 1000;
    for (let k = 0; k < 7200; k++) { co2 += q.gain - q.kCo2 * co2; age += 1 - q.kAge * age; }
    const to = aheadRef([300, 1000], [300, 1000], q);
    expect(to[0] / co2).toBeCloseTo(1, 3);
    expect(to[1] / age).toBeCloseTo(1, 3);
    const still = aheadRef([300, 2000], [300, 1000], q);
    expect(still[0]).toBeGreaterThan(to[0]);
    expect(still[1] / to[1]).toBeCloseTo(2, 6);
    expect(aheadRef([800, 1000], [400, 1000], { ...q, gain: 0 })[0] / (800 * Math.exp(-1))).toBeCloseTo(1, 6);
    expect(aheadRef([0, 0], [0, 0], { ...q, extraS: 1e9, gain: 1e6 })[0]).toBe(cfg.maxPpm);
    expect(mixedAge(3600, 0.0001)).toBeCloseTo(3600, -1);
    expect(mixedAge(1e9, 0.5)).toBeCloseTo(7200, 0);
  });

  it('the exchange is found from the calculation: in a box with 0.6 1/h k reaches this value and stays within limits', () => {
    const ex = createExchange(), k = 0.6 / 3600, gain = 0.2, dt = 1;
    let m: Means = { co2: 0, age: 0 }, was: Means | null = null;
    expect(ex.now(0.4).kAge * 3600).toBeCloseTo(0.4, 9);
    for (let t = 0; t < 900; t += dt) { ex.smooth(m, was, was ? dt : 0, 0.4, gain); was = m; m = { co2: m.co2 + (gain - k * m.co2) * dt, age: m.age + (1 - k * m.age) * dt }; }
    expect(ex.now(0.4).kAge / k).toBeCloseTo(1, 2);
    expect(ex.now(0.4).kCo2 / k).toBeCloseTo(1, 2);
    for (let t = 0; t < 900; t++) ex.smooth({ co2: 0, age: 100 }, { co2: 5000, age: 9000 }, 1, 0.4, gain);
    expect(ex.now(0.4).kAge * 3600).toBeCloseTo(cfg.ahead.band[1] * 0.4, 6);
    ex.reset();
    expect(ex.now(0.4).kAge * 3600).toBeCloseTo(0.4, 9);
  });

  it('device that returns air: suction faces by device', () => {
    const dims: [number, number, number] = [4, 3, 3], flags = new Uint32Array(36), at = (x: number) => x + 4 * (1 + 3);
    flags[at(1)] = KIND.SOLID | (21 << 8);
    flags[at(2)] = KIND.SOLID | (40 << 8);
    const r = loopFaces(dims, flags, [{ base: 20, parts: 11 }, { base: 31, parts: 11 }]);
    expect([...r.loops]).toEqual([0, 5, 20, 11, 5, 5, 31, 11]);
    expect(r.faces[1]).toBe(21);
    expect(r.count).toBe(2);
  });

  it('fog: even if the whole room is harmful only the worst 10 % is colored, clean air is not', () => {
    const n = 1000, fog = (grades: (i: number) => number) => { const data = new Float32Array(n * 8); for (let i = 0; i < n; i++) data.set([grades(i), 0, 0, i % 5 === 4 ? 1 : 0], 8 * i); return { data }; };
    const share = (v: { data: Float32Array }, level: number) => { let all = 0, over = 0; for (let i = 0; i < n; i++) if (v.data[8 * i + 3] === 0 && v.data[8 * i] >= 0) { all++; if (v.data[8 * i] > level) over++; } return over / all; };
    const bad = fog((i) => 2.5 + i / 1e4), [low, high] = worstLevels(bad, 0.1);
    expect(low).toBe(high);
    expect(share(bad, high)).toBeGreaterThan(0.08);
    expect(share(bad, high)).toBeLessThanOrEqual(0.1);
    expect(worstLevels(fog((i) => i / n), 0.1)).toEqual([1, 2]);
    const mixed = fog((i) => (i % 2 ? -1000 : 1.2 + i / 1e4)), [dim, harmful] = worstLevels(mixed, 0.1); // cells outside the breathing height (-1000) are not counted
    expect(share(mixed, dim)).toBeLessThanOrEqual(0.1);
    expect(dim).toBeGreaterThan(1.28);
    expect(harmful).toBe(2);
  });

  it('worst places: those above the limit, otherwise the single most stale spot', () => {
    const cells = 8, data = new Float32Array(cells * 8), v = { dims: [2, 2, 2] as [number, number, number], factor: 4, data }, meta = { origin: [0, 0, 0], dx: 0.5 } as never;
    for (let i = 0; i < cells; i++) data.set([0.1, 100, 600 + i, 0, 10], 8 * i);
    expect(peaksOf(v, meta)).toEqual([{ sign: 1, value: 607, at: [3, 3, 3] }]);
    data[8 * 2 + 1] = LEVEL2[0];
    data[8 * 2] = 2;
    expect(peaksOf(v, meta)).toEqual([{ sign: 0, value: Math.fround(LEVEL2[0]), at: [1, 3, 1] }]);
  });
});
