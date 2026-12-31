import physics from '../../../config/physics.json';
import type { Environment } from '../../contracts';
import { DSURF_STRIDE, KIND, flagOf, packSurfaces, type CoreParams, type DustSetup, type SimSetup, type Surface } from './reference';

const { air, lbm, selftest } = physics;
const LES = 18 * Math.SQRT2 * lbm.cs * lbm.cs;
const idle = (tau0: number, extra: Partial<CoreParams> = {}): CoreParams => ({
  tau0, les: 0, gBeta: 0, tRef: 0, alpha0: (tau0 - 0.5) / 3 / air.pr, invPrt: 1 / air.prT, yRef: 0, zeta: 1 / (lbm.portCd * lbm.portCd) - 1, ...extra,
});

export const timeStep = (dx: number, uRef = lbm.uRef): number => (lbm.maU * dx) / Math.max(uRef, lbm.uRef);
export const stackSpeed = (dTK: number, heightM: number): number => lbm.stackSafety * Math.sqrt(2 * air.g * air.beta * Math.abs(dTK) * heightM);

export function roomParams(dx: number, env: Environment, yRef = 0, dt = timeStep(dx)): CoreParams {
  const tau0 = Math.max(lbm.tauMin, 0.5 + (3 * lbm.nuBg * dt) / (dx * dx));
  return idle(tau0, { les: LES, gBeta: ((air.g * dt * dt) / dx) * air.beta, tRef: env.indoorStartC, yRef });
}

function boxSetup(dims: [number, number, number], surfaces: Surface[], params: CoreParams, t0: number, pick: (x: number, y: number, z: number) => number): SimSetup {
  const [nx, ny, nz] = dims;
  const flags = new Uint32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) flags[x + nx * (y + ny * z)] = pick(x, y, z);
  return { dims, flags, surf: packSurfaces(surfaces), params, t0, dt: 1 };
}

export function cavitySetup(c = selftest.cavity): SimSetup {
  const m = c.n + 1, tau0 = 0.5 + (3 * c.uLid * c.n) / c.re;
  return boxSetup([c.n + 2, c.n + 2, c.nz], [{}, { u: [c.uLid, 0, 0] }], idle(tau0), 0, (x, y) =>
    y === m ? flagOf(KIND.SOLID, 1) : x === 0 || x === m || y === 0 ? KIND.SOLID : KIND.FLUID);
}

export function dhcSetup(c = selftest.dhc): SimSetup {
  const m = c.n + 1, nu = c.uChar * c.n * Math.sqrt(c.pr / c.ra), alpha = nu / c.pr;
  const params = { ...idle(0.5 + 3 * nu), alpha0: alpha, gBeta: (c.uChar * c.uChar) / c.n };
  return boxSetup([c.n + 2, c.n + 2, c.n + 2], [{}, { t: 0.5, g: 2 * alpha }, { t: -0.5, g: 2 * alpha }], params, 0, (x, y, z) =>
    x === 0 ? flagOf(KIND.SOLID, 1) : x === m ? flagOf(KIND.SOLID, 2) : y === 0 || y === m || z === 0 || z === m ? KIND.SOLID : KIND.FLUID);
}

export function verifySetup(c = selftest.verify): SimSetup {
  const m = c.n - 1, mid = c.n / 2, alpha = (c.tau0 - 0.5) / 3 / air.pr;
  const surfaces: Surface[] = [{ flow: -c.flow, u: [0, c.fanU, 0] }, { t: c.dT, g: 2 * alpha, q: c.q, flow: c.flow, u: [-c.fanU, 0, 0], wall: c.wall, rad: c.wall.rad }, { t: 0, g: 2 * alpha, u: [c.fanU, 0, 0] }, { u: [c.uLid, 0, 0], wall: c.wall }, { t: -c.dT, zeta: c.zeta, q: c.wind }];
  const params = idle(c.tau0, { les: LES, gBeta: c.gBeta, tRef: c.dT / 2, yRef: mid, toG: c.wall.toG });
  const probes = [mid + c.n * (mid + c.n * mid), 2 + c.n * (2 + c.n * 2)];
  const d = c.dust, dsurf = new Float32Array(surfaces.length * DSURF_STRIDE);
  dsurf.set([0, 0, 0, d.gOut, d.cSupply[0], d.cSupply[1], d.clean], 0);
  dsurf.set([d.ks, d.gInf, 0, 0, d.cIn[0], d.cIn[1], 0, d.wallK, ...d.ex], DSURF_STRIDE);
  dsurf.set([1, 0, d.gPur, 0], 2 * DSURF_STRIDE);
  dsurf.set([0, 0, 0, 0, d.cPort[0], d.cPort[1]], 4 * DSURF_STRIDE);
  const dust: DustSetup = {
    dsurf,
    params: { every: d.every, vs: [d.vs[0], d.vs[1]], vt: d.vt, invSc: 1 / physics.dust.scT, src: [d.src[0], d.src[1]], srcTop: d.srcTop, breath: [d.breath[0], d.breath[1]], c0: [d.c0[0], d.c0[1]], cRef: [d.c0[0], d.c0[1]] },
  };
  return { probes, dust, walls: { every: c.wall.every, start: new Float32Array(surfaces.length).fill(c.wall.t), mrt: c.wall.t }, ...boxSetup([c.n, c.n, c.n], surfaces, params, c.dT / 2, pick) };
  function pick(x: number, y: number, z: number): number {
    if (z === 0 && Math.abs(x - mid) < 2 && Math.abs(y - mid) < 2) return flagOf(KIND.PORT, 4);
    if (y === m) return flagOf(KIND.SOLID, 3);
    if (x === 0) return flagOf(KIND.SOLID, 1);
    if (x === m) return flagOf(KIND.SOLID, 2);
    return y === 0 || z === 0 || z === m ? KIND.SOLID : KIND.FLUID;
  }
}
