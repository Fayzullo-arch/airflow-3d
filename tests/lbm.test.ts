import { describe, expect, it } from 'vitest';
import { CX, CY, CZ, OPP, Q, WT, cpuStep, initEquilibrium, totalMass, type Grid } from '../src/solver/lbmProbe';

const grid: Grid = [16, 16, 16];

describe('D3Q19', () => {
  it('the weights and opposite directions are correct', () => {
    expect(WT.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    for (let q = 0; q < Q; q++) {
      expect(CX[OPP[q]]).toBe(-CX[q] + 0);
      expect(CY[OPP[q]]).toBe(-CY[q] + 0);
      expect(CZ[OPP[q]]).toBe(-CZ[q] + 0);
    }
  });
  it('mass is conserved and the lid sets the flow in motion', () => {
    let a = initEquilibrium(grid), b: Float32Array = new Float32Array(a.length);
    const mass0 = totalMass(a);
    for (let step = 0; step < 50; step++) {
      cpuStep(grid, a, b, 1 / 0.6, 0.05);
      [a, b] = [b, a];
    }
    expect(Math.abs(totalMass(a) - mass0) / mass0).toBeLessThan(1e-5);
    const n = 16 ** 3;
    const at = (x: number, y: number, z: number) => x + 16 * (y + 16 * z);
    const ux = (i: number) => {
      let m = 0;
      for (let q = 0; q < Q; q++) m += a[q * n + i] * CX[q];
      return m;
    };
    expect(ux(at(8, 15, 8))).toBeGreaterThan(0.005);
    expect(Math.abs(ux(at(8, 2, 8)))).toBeLessThan(ux(at(8, 15, 8)));
    expect(a.every(Number.isFinite)).toBe(true);
  });
});

describe('16-bit storage', () => {
  it('f32 <-> f16: relative error <= 2^-11, zero, sign and very small numbers', async () => {
    const { fromHalf, toHalf } = await import('../src/solver/lbm/solver');
    for (const v of [0.5, -0.5, 1e-3, -2.7e-3, 0.0123, 1, 3.14159, 6e-5]) expect(Math.abs(fromHalf(toHalf(v)) - v)).toBeLessThanOrEqual(Math.abs(v) * 2 ** -11);
    expect(fromHalf(toHalf(0))).toBe(0);
    expect(Math.abs(fromHalf(toHalf(1e-6)) - 1e-6)).toBeLessThan(3e-8);
    expect(fromHalf(toHalf(1e-9))).toBe(0);
    expect(fromHalf(toHalf(70000))).toBe(Infinity);
  });
});
