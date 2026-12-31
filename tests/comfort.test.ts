import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { accumulate, comfortRef, draftRate } from '../src/solver/comfort/ref';
import { createStore } from '../src/project/store';

const lim = physics.comfort;

describe('comfort (ISO 7730)', () => {
  it('DR: ~18 % at 20 C, 0.15 m/s, Tu 40 %; 0 in slow or warm air', () => {
    const v = 0.15, sd = 0.4 * v;
    expect(draftRate(v, v * v + sd * sd, 20)).toBeCloseTo(14 * 0.1 ** 0.62 * (0.37 * v * 40 + 3.14), 6);
    expect(draftRate(v, v * v + sd * sd, 20)).toBeCloseTo(18.0, 0);
    expect(draftRate(0.04, 0.002, 18)).toBe(0);
    expect(draftRate(0.3, 0.1, 35)).toBe(0);
    expect(draftRate(5, 30, 0)).toBe(100);
  });

  it('average: a plain mean at first, then 30 s exponential; fluctuation goes into the SD', () => {
    let c = [0, 0, 0, 0];
    c = accumulate(c, 0.2, 18, 0.032);
    expect(c.slice(0, 3)).toEqual([0.2, 0.2 * 0.2, 18]);
    c = accumulate(c, 0.4, 20, 0.032);
    expect(c[0]).toBeCloseTo(0.3, 9);
    expect(Math.sqrt(c[1] - c[0] * c[0])).toBeCloseTo(0.1, 9);
    for (let k = 0; k < 20000; k++) c = accumulate(c, 0.1, 21, 0.032);
    expect(c[0]).toBeCloseTo(0.1, 6);
    expect(c[2]).toBeCloseTo(21, 5);
  });

  it('zones: draft volume, head to ankle difference, cold floor', () => {
    const dims: [number, number, number] = [2, 6, 1], n = 12, flags = new Uint32Array(n), cs = new Float32Array(4 * n);
    const set = (x: number, y: number, v: number, sd: number, t: number) => cs.set([v, v * v + sd * sd, t, 30], 4 * (x + 2 * y));
    for (let x = 0; x < 2; x++) { flags[x] = 1; for (let y = 1; y < 6; y++) set(x, y, 0.02, 0, 21); }
    set(0, 2, 0.3, 0.12, 17);
    set(0, 0, 0, 0, 16);
    set(1, 0, 0, 0, 21);
    set(0, 4, 0.02, 0, 21.5);
    set(1, 2, 0.02, 0, 22);
    set(1, 4, 0.02, 0, 22.5);
    const r = comfortRef(flags, cs, { dims, ankle: 2, head: 4, top: 5, floor: 1 });
    expect(r.draftPct).toBeCloseTo(100 / 8, 6);
    expect(r.draftMaxPct).toBeGreaterThan(lim.draftMaxPct);
    expect(r.stratPct).toBe(50);
    expect(r.stratMaxC).toBeCloseTo(4.5, 5);
    expect(r.floorPct).toBe(50);
    expect(r.floorMinC).toBe(16);
    expect(r.averagedS).toBe(30);
  });

  it('button: setDisplay comfort turns it on and off', () => {
    const store = createStore(), s = () => store.bridge.getState();
    expect(s().display.comfort).toBe(false);
    store.bridge.actions.setDisplay({ comfort: true });
    expect(s().display.comfort).toBe(true);
    store.bridge.actions.setDisplay({ comfort: false });
    expect(s().display.comfort).toBe(false);
  });
});
