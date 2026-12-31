import editor from '../../../config/editor.json';
import physics from '../../../config/physics.json';
import { QUALITY_DX, type Opening, type PersonPose, type Project, type Quality, type SceneObject, type Vec3 } from '../../contracts';
import { poseSize } from '../../people/body';
import { voxelize } from '../../voxel/voxelizer';
import { cavitySetup, dhcSetup, verifySetup } from '../core/cases';
import { cpuStep, createState, type SimSetup } from '../core/reference';
import { carryGpu, carryState } from '../carry/carry';
import { fillList, fillState } from '../carry/fill';
import { buildRoom } from '../core/room';
import { wallBudget } from '../walls/walls';
import { LbmSolver } from '../lbm/solver';

const cfg = physics.selftest;
type Result = Record<string, unknown> & { ok: boolean };
const maxDiff = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const relErr = (value: number, ref: number) => Math.abs(value - ref) / Math.abs(ref);

async function settle(solver: LbmSolver, c: { maxSteps: number; checkSteps: number; eps: number }, probe: () => Promise<number>): Promise<number> {
  let prev = Infinity, value = 0;
  while (solver.steps < c.maxSteps) {
    for (let done = 0; done < c.checkSteps; done += 250) await solver.submitSteps(250);
    value = await probe();
    if (Math.abs(value - prev) < c.eps * Math.abs(value)) break;
    prev = value;
  }
  return value;
}

async function verify(device: GPUDevice): Promise<Result> {
  const setup = verifySetup(), state = createState(setup), solver = new LbmSolver(device, setup);
  cpuStep(setup, state, cfg.verify.steps);
  await solver.submitSteps(cfg.verify.steps);
  const dH = maxDiff(await solver.readField('h'), state.h), dT = maxDiff(await solver.readField('t'), state.t);
  const dC = maxDiff(await solver.readField('dust'), state.c), dAcc = maxDiff(await solver.readField('acc'), state.acc);
  solver.destroy();
  const tol = solver.half ? cfg.verify.half : cfg.verify, tolAcc = 'tolAcc' in tol ? tol.tolAcc : tol.tolC, ok = dH <= tol.tolH && dT <= tol.tolT && dC <= tol.tolC && dAcc <= tolAcc;
  return { ok, half: solver.half, maxDiffH: dH, maxDiffT: dT, maxDiffC: dC, maxDiffAcc: dAcc, tolH: tol.tolH, tolT: tol.tolT, tolC: tol.tolC, tolAcc };
}

async function cavity(device: GPUDevice): Promise<Result> {
  const c = cfg.cavity, setup = cavitySetup(), solver = new LbmSolver(device, setup);
  const nx = setup.dims[0], mid = c.n / 2;
  const u = (m: Float32Array, x: number, y: number, k: number) => m[4 * (x + nx * y) + k] / c.uLid;
  const profile = async () => {
    const m = await solver.readField('macro');
    let uMin = 0, vMax = 0, vMin = 0;
    for (let s = 1; s <= c.n; s++) {
      uMin = Math.min(uMin, 0.5 * (u(m, mid, s, 0) + u(m, mid + 1, s, 0)));
      const v = 0.5 * (u(m, s, mid, 1) + u(m, s, mid + 1, 1));
      vMax = Math.max(vMax, v); vMin = Math.min(vMin, v);
    }
    return { uMin, vMax, vMin };
  };
  await settle(solver, c, async () => (await profile()).uMin);
  const got = await profile(), steps = solver.steps;
  solver.destroy();
  const errors = { uMin: relErr(got.uMin, c.ghia.uMin), vMax: relErr(got.vMax, c.ghia.vMax), vMin: relErr(got.vMin, c.ghia.vMin) };
  return { ok: Math.max(errors.uMin, errors.vMax, errors.vMin) <= c.tolerance, steps, ...got, errors, tolerance: c.tolerance };
}

async function dhc(device: GPUDevice): Promise<Result> {
  const c = cfg.dhc, setup = dhcSetup(), solver = new LbmSolver(device, setup);
  const nx = setup.dims[0];
  const nusselt = async () => {
    const t = await solver.readField('t');
    let sum = 0;
    for (let z = 1; z <= c.n; z++) for (let y = 1; y <= c.n; y++) {
      const i = nx * (y + nx * z);
      sum += ((8 * 0.5 - 9 * t[i + 1] + t[i + 2]) / 3) * c.n;
    }
    return sum / (c.n * c.n);
  };
  const nu = await settle(solver, c, nusselt), steps = solver.steps;
  const stats = await solver.readStats();
  solver.destroy();
  const error = relErr(nu, c.nuRef);
  return { ok: error <= c.tolerance, steps, nu, nuRef: c.nuRef, error, tolerance: c.tolerance, maxU: stats?.maxU };
}

async function nan(device: GPUDevice): Promise<Result> {
  const solver = new LbmSolver(device, verifySetup());
  await solver.submitSteps(2);
  const before = (await solver.readStats())?.bad;
  solver.poison();
  await solver.submitSteps(2);
  const after = (await solver.readStats())?.bad;
  solver.destroy();
  return { ok: before === 0 && (after ?? 0) > 0, badBefore: before, badAfter: after };
}

async function bench(device: GPUDevice, quality: Quality): Promise<Result> {
  const [w, height, d] = quality === 'ultra' ? cfg.bench.ultraRoom : cfg.bench.room;
  const project: Project = {
    version: 2, openings: [], objects: [], heaters: [], env: { ...editor.env, cloud: 100, windSpeed: editor.env.windSpeed },
    room: { shape: { kind: 'rect', w, d }, height, wallMaterial: 'brick', wallThickness: 0.3 },
  };
  const setup: SimSetup = buildRoom(voxelize(project, QUALITY_DX[quality]), project).setup;
  const solver = new LbmSolver(device, setup);
  let k = 1, steps = 0, maxMs = 0;
  for (let i = 0; i < 4; i++) await solver.submitSteps(1);
  const start = performance.now();
  while (performance.now() - start < cfg.bench.seconds * 1000) {
    const ms = await solver.submitSteps(k);
    steps += k; maxMs = Math.max(maxMs, ms);
    k = Math.max(1, Math.min(physics.run.maxStepsPerSubmit, Math.round((k * physics.run.submitTargetMs) / Math.max(ms, 0.05))));
  }
  const stepsPerS = steps / ((performance.now() - start) / 1000);
  const out = { ok: true, cells: solver.cells, vramMB: Math.round(solver.bytes / 1048576), stepsPerS: Math.round(stepsPerS), realtime: stepsPerS * setup.dt, maxSubmitMs: maxMs };
  solver.destroy();
  return out;
}

async function carry(device: GPUDevice): Promise<Result> {
  const c = cfg.carry, project: Project = {
    version: 2, openings: [DUST_WINDOW(30)], objects: [],
    room: { shape: { kind: 'rect', w: 4, d: 5 }, height: 2.7, wallMaterial: 'brick', wallThickness: 0.3 },
    heaters: [{ id: 'h', kind: 'radiator', powerW: cfg.dust.heaterW, on: true, pos: [3.95, 0.1, 2.5], rotY: 90, size: [1, 0.5, 0.1] }],
    env: { ...editor.env, cloud: 100, outdoorTempC: cfg.dust.outC, indoorSource: { on: true, mgPerH: cfg.dust.sourceMgH } },
  };
  const grids = (['low', 'medium'] as const).map((q) => voxelize(project, QUALITY_DX[q])), [a, b] = grids.map((g) => buildRoom(g, project).setup);
  const ref = (s: SimSetup, k: number) => ({ dims: s.dims, dx: grids[k].meta.dx, origin: grids[k].meta.origin, flags: s.flags, dt: s.dt });
  const old = new LbmSolver(device, a), next = new LbmSolver(device, b);
  await old.submitSteps(c.steps);
  const [t, macro, dust, acc] = await Promise.all((['t', 'macro', 'dust', 'acc'] as const).map((f) => old.readField(f)));
  const cpu = carryState(ref(a, 0), { t, macro, dust, acc }, ref(b, 1));
  await carryGpu(old, next, ref(a, 0), ref(b, 1), () => true);
  const diff = async (f: 't' | 'macro' | 'dust' | 'acc' | 'h', want: Float32Array) => maxDiff(await next.readField(f), want);
  const ga = await next.readField('acc'), sum = (x: Float32Array, k: number) => x.reduce((m, v, i) => (i % 4 === k ? m + v : m), 0);
  const dAcc = Math.max(...[0, 1, 2, 3].map((k) => Math.abs(sum(ga, k) - sum(cpu.acc, k)) / Math.max(1e-9, Math.abs(sum(cpu.acc, k)))));
  const out = { dAcc, dT: await diff('t', cpu.t), dU: await diff('macro', cpu.macro), dC: await diff('dust', cpu.dust), dH: await diff('h', cpu.h) };
  old.destroy(); next.destroy();
  return { ok: out.dT <= c.tolT && out.dU <= c.tolU && out.dC <= c.tolC && out.dAcc <= c.tolAcc && out.dH <= c.tolH, half: next.half, ...out };
}

// A person moved: changed cells are filled equally on GPU and CPU, the settled dust does not change, the next steps are stable
async function fill(device: GPUDevice): Promise<Result> {
  const c = cfg.carry, at = (pos: Vec3, pose: PersonPose): Project => ({
    version: 2, openings: [DUST_WINDOW(30)], objects: [{ id: 'o', kind: 'person', pose, pos, rotY: 0, size: poseSize(pose) }],
    room: { shape: { kind: 'rect', w: 4, d: 5 }, height: 2.7, wallMaterial: 'brick', wallThickness: 0.3 },
    heaters: [{ id: 'h', kind: 'radiator', powerW: cfg.dust.heaterW, on: true, pos: [3.95, 0.1, 2.5], rotY: 90, size: [1, 0.5, 0.1] }],
    env: { ...editor.env, cloud: 100, outdoorTempC: cfg.dust.outC, indoorSource: { on: true, mgPerH: cfg.dust.sourceMgH } },
  });
  const [a, b] = [at([2, 0, 2.5], 'stand'), at([2.2, 0, 2.9], 'sit')].map((p) => buildRoom(voxelize(p, QUALITY_DX.medium), p).setup), solver = new LbmSolver(device, a);
  await solver.submitSteps(c.steps);
  const before = await solver.readStats(), [h, t, macro, dust] = await Promise.all((['h', 't', 'macro', 'dust'] as const).map((f) => solver.readField(f))), list = fillList(a.dims, a.flags, b.flags);
  fillState({ h, t, macro, dust }, list);
  solver.setFlags(b.flags); solver.setSurfaces(b.surf); solver.setDust(b.dust);
  solver.fill(list);
  const diff = async (f: 't' | 'macro' | 'dust' | 'h', want: Float32Array) => maxDiff(await solver.readField(f), want);
  const out = { cells: list.length / 2, dT: await diff('t', t), dU: await diff('macro', macro), dC: await diff('dust', dust), dH: await diff('h', h) }, now = await solver.readStats();
  const dDep = Math.abs((now?.dust.dep ?? 0) - (before?.dust.dep ?? 1)) / Math.max(1e-9, before?.dust.dep ?? 0);
  await solver.submitSteps(c.steps);
  const later = await solver.readStats(), sameDt = a.dt === b.dt;
  solver.destroy();
  return { ok: list.length > 0 && sameDt && later?.bad === 0 && later.maxU <= 2 * (before?.maxU ?? 0) && dDep <= c.tolAcc && out.dT <= c.tolT && out.dU <= c.tolU && out.dC <= c.tolC && out.dH <= c.tolH, sameDt, dDep, maxU: [before?.maxU, later?.maxU], ...out };
}

async function balance(device: GPUDevice): Promise<Result> {
  const c = cfg.balance;
  const project: Project = {
    version: 2, openings: [], objects: [],
    room: { shape: { kind: 'rect', w: c.room[0], d: c.room[2] }, height: c.room[1], wallMaterial: 'brick', wallThickness: 0.3 },
    heaters: [{ id: 'h', kind: 'electric', powerW: c.powerW, on: true, pos: [c.room[0] / 2, 0, c.room[2] / 2], rotY: 0, size: [0.64, 0.48, 0.32] }],
    env: { ...editor.env, cloud: 100, outdoorTempC: c.outC, indoorStartC: c.startC },
  };
  const model = buildRoom(voxelize(project, QUALITY_DX.low), project), solver = new LbmSolver(device, model.setup), { dt } = model.setup, airJ = model.wattsPerLattice * dt;
  const state = async () => ({ ...wallBudget(model.setup, QUALITY_DX.low, await solver.readField('t'), await solver.readField('macro')), stats: await solver.readStats(), at: solver.steps * dt });
  // Power = change of the energy stored in air and walls + flow to the outside (walls, gaps)
  for (let k = 0; k < 2; k++) await solver.submitSteps(model.setup.walls?.every ?? 1);
  const first = await state();
  let last = first, outJ = 0;
  while (last.at - first.at < c.seconds) {
    for (let k = 0; k < c.checkSteps; k += 250) await solver.submitSteps(250);
    const next = await state(), leakW = (m: number) => ((model.achInf * model.volumeM3) / 3600) * physics.air.rhoCp * (m - c.outC);
    outJ += 0.5 * (last.outW + next.outW + leakW(last.stats?.meanT ?? 0) + leakW(next.stats?.meanT ?? 0)) * (next.at - last.at);
    last = next;
  }
  solver.destroy();
  const span = last.at - first.at, airW = (((last.stats?.meanT ?? 0) - (first.stats?.meanT ?? 0)) * (first.stats?.count ?? 0) * airJ) / span, wallW = (last.storedJ - first.storedJ) / span, outW = outJ / span;
  const error = relErr(airW + wallW + outW, c.powerW);
  return { ok: error <= c.tolerance, simS: span, powerW: c.powerW, airW, wallW, outW, error, tolerance: c.tolerance, meanT: last.stats?.meanT, maxT: last.stats?.maxT, maxU: last.stats?.maxU };
}

type Tweak = Partial<Pick<Project, 'openings' | 'objects'>> & { source?: boolean };
const DUST_WINDOW = (openPercent: number): Opening => ({ id: 'w', kind: 'window', wall: 0, offset: 1.9, width: 1.2, height: 1.4, sill: 0.9, openPercent, glazing: 'double' });
const DUST_OBJECTS: Record<'carpet' | 'purifier' | 'curtain', SceneObject> = {
  carpet: { id: 'c', kind: 'carpet', pos: [2, 0, 2.5], rotY: 0, size: [3, 0.05, 4] },
  purifier: { id: 'p', kind: 'purifier', pos: [3.5, 0, 4.5], rotY: 0, size: [0.32, 0.64, 0.32], flowM3h: cfg.dust.purifierM3h },
  curtain: { id: 'k', kind: 'curtain', pos: [0.08, 0.8, 2.5], rotY: 90, size: [1.4, 1.6, 0.05], attachTo: 'w' },
};

async function dustRun(device: GPUDevice, tweak: Tweak, seconds: number) {
  const c = cfg.dust;
  const project: Project = {
    version: 2, openings: tweak.openings ?? [], objects: tweak.objects ?? [],
    room: { shape: { kind: 'rect', w: 4, d: 5 }, height: 2.7, wallMaterial: 'brick', wallThickness: 0.3 },
    heaters: [{ id: 'h', kind: 'radiator', powerW: c.heaterW, on: true, pos: [3.95, 0.1, 2.5], rotY: 90, size: [1, 0.5, 0.1] }],
    env: { ...editor.env, cloud: 100, outdoorTempC: c.outC, pm25: c.pm[0], pm10: c.pm[1], indoorSource: { on: tweak.source ?? false, mgPerH: c.sourceMgH } },
  };
  const model = buildRoom(voxelize(project, QUALITY_DX.low), project), solver = new LbmSolver(device, model.setup);
  const steps = Math.round(seconds / model.setup.dt), first = await solver.readStats();
  for (let done = 0; done < steps; done += 500) {
    await solver.submitSteps(Math.min(500, steps - done));
    if ((done / 500) % 10 === 9) await solver.readStats();
  }
  const s = await solver.readStats(), field = await solver.readField('dust');
  solver.destroy();
  if (!s || !first) throw new Error('statistics could not be read');
  const range = [Infinity, -Infinity, Infinity, -Infinity];
  model.setup.flags.forEach((f, i) => {
    if (f !== 0) return;
    range[0] = Math.min(range[0], field[2 * i]); range[1] = Math.max(range[1], field[2 * i]);
    range[2] = Math.min(range[2], field[2 * i + 1]); range[3] = Math.max(range[3], field[2 * i + 1]);
  });
  const d = s.dust, mass = (x: typeof d) => x.sum[0] + x.sum[1];
  const budget = d.port + d.src - d.dep - d.pur, scale = Math.max(mass(first.dust), Math.abs(d.port) + d.src);
  return {
    pm25: d.sum[0] / s.count, pm10: mass(d) / s.count, breath: d.breathF / Math.max(1, d.breathN), bad: s.bad,
    balanceError: Math.abs(mass(d) - mass(first.dust) - budget) / scale,
    rate25PerH: (-Math.log(d.sum[0] / first.dust.sum[0]) / seconds) * 3600,
    settleMgM2h: ((d.dep * model.cellM3) / 1000 / (seconds / 3600)) / model.floorM2,
    budgetMg: [d.port, d.src, d.dep, d.pur].map((v) => Number(((v * model.cellM3) / 1000).toPrecision(4))),
    flowM3s: s.portIn * model.flowPerLattice, meanT: s.meanT, range: range.map((v) => Number(v.toPrecision(4))),
  };
}

async function dust(device: GPUDevice): Promise<Result> {
  const c = cfg.dust, t = c.seconds;
  const mixed = await dustRun(device, { openings: [DUST_WINDOW(30)], objects: [DUST_OBJECTS.carpet, DUST_OBJECTS.purifier], source: true }, t.short);
  const closed = await dustRun(device, { openings: [DUST_WINDOW(0)] }, t.short);
  const open30 = await dustRun(device, { openings: [DUST_WINDOW(30)] }, t.short);
  const curtain = await dustRun(device, { openings: [DUST_WINDOW(30)], objects: [DUST_OBJECTS.curtain] }, t.short);
  const bare = await dustRun(device, {}, t.long);
  const carpet = await dustRun(device, { objects: [DUST_OBJECTS.carpet] }, t.long);
  const source = await dustRun(device, { source: true }, t.short);
  const purifier = await dustRun(device, { objects: [DUST_OBJECTS.purifier] }, t.long);
  const round = (v: number) => Number(v.toPrecision(4));
  const checks = {
    balance: mixed.balanceError <= c.tolerance, windowAddsDust: open30.pm25 > closed.pm25, curtainReduces: curtain.pm25 < open30.pm25,
    carpetReduces: carpet.pm10 < bare.pm10, sourceRaisesBreath: source.breath > closed.breath, purifierFaster: purifier.rate25PerH > bare.rate25PerH,
  };
  return {
    ok: Object.values(checks).every(Boolean) && mixed.bad === 0, checks, balanceError: round(mixed.balanceError), tolerance: c.tolerance,
    pm25: { closed: round(closed.pm25), open30: round(open30.pm25), open30Curtain: round(curtain.pm25) },
    open30Detail: { portSrcDepPurMg: open30.budgetMg, flowM3s: round(open30.flowM3s), meanT: round(open30.meanT), pm10: round(open30.pm10), rangeFC: open30.range },
    closedDetail: { portSrcDepPurMg: closed.budgetMg, pm10: round(closed.pm10), rangeFC: closed.range },
    pm10AfterLong: { bare: round(bare.pm10), carpet: round(carpet.pm10) }, settleMgM2h: { bare: round(bare.settleMgM2h), carpet: round(carpet.settleMgM2h) },
    breathPm25: { noSource: round(closed.breath), source: round(source.breath) },
    decayPm25PerH: { bare: round(bare.rate25PerH), purifier: round(purifier.rate25PerH), idealPurifier: round(c.purifierM3h / 54) },
  };
}

const TESTS: Record<string, (device: GPUDevice) => Promise<Result>> = {
  verify, nan, cavity, dhc, balance, dust, carry, fill,
  benchLow: (d) => bench(d, 'low'), benchMedium: (d) => bench(d, 'medium'), benchHigh: (d) => bench(d, 'high'), benchUltra: (d) => bench(d, 'ultra'),
};

export async function runSelftest(device: GPUDevice, root: HTMLElement, mode: string, vendor: string): Promise<void> {
  const names = mode === '1' ? Object.keys(TESTS) : mode.split(',').filter((name) => name in TESTS);
  const out: Record<string, unknown> = { vendor, done: false };
  const pre = document.createElement('pre');
  pre.id = 'selftest';
  root.append(pre);
  const show = () => { pre.textContent = JSON.stringify(out, null, 2); Object.assign(window, { selftest: out }); };
  for (const name of names) {
    show();
    const t0 = performance.now();
    try {
      out[name] = { ...(await TESTS[name](device)), seconds: Number(((performance.now() - t0) / 1000).toFixed(1)) };
    } catch (error) {
      out[name] = { ok: false, error: String(error) };
    }
  }
  out.ok = names.every((name) => (out[name] as Result).ok);
  out.done = true;
  show();
}
