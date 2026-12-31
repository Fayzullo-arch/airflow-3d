import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import type { Project } from '../src/contracts';
import { validateProject } from '../src/geometry/objects';
import { addHeater, addObject, addOpening, newProject, updateObject, type Edit } from '../src/project/edits';
import { KIND, SURF_STRIDE, cpuStep, createState } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { ventM3h } from '../src/solver/fans/vent';
import { CELL, voxelize } from '../src/voxel/voxelizer';

const ok = (e: Edit): Project => {
  if ('error' in e) throw new Error(e.error.code);
  return e.project;
};

describe('devices with a fan', () => {
  it('a laptop goes on a table, an air conditioner on a wall facing the room', () => {
    let p = newProject();
    p = { ...p, room: { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.7 }, openings: [], objects: [], heaters: [] };
    p = ok(addObject(p, 'table'));
    p = ok(addHeater(p, 'laptop', 'laptop'));
    p = ok(addHeater(p, 'ac', 'ac'));
    const table = p.objects[0], laptop = p.heaters[0], ac = p.heaters[1];
    expect(laptop.pos[1]).toBeCloseTo(table.pos[1] + table.size[1], 6);
    expect([laptop.flowM3h, ac.flowM3h, ac.thermostatC]).toEqual([40, 600, 24]);
    expect(ac.pos[1]).toBeCloseTo(2.1, 6);
    const front = ac.rotY === 90 ? [1, 0] : ac.rotY === 180 ? [0, -1] : ac.rotY === 270 ? [-1, 0] : [0, 1];
    expect(ac.pos[0] + front[0] * 0.5 > 0 && ac.pos[0] + front[0] * 0.5 < 3.2 && ac.pos[2] + front[1] * 0.5 > 0 && ac.pos[2] + front[1] * 0.5 < 3.2).toBe(true);
  });

  it('an air conditioner blows cold air down, a PC backwards, a laptop on a table hot air back and up; mass is conserved', () => {
    const base = newProject(), dx = 0.16;
    const p: Project = {
      ...base, openings: [],
      room: { ...base.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.7, wallThickness: 0.5 },
      env: { ...base.env, outdoorTempC: 20, indoorStartC: 20, infiltrationAch: 0 },
      heaters: [
        { id: 'a', kind: 'ac', powerW: 2500, on: true, pos: [1.6, 2.1, 0.11], rotY: 0, size: [0.9, 0.3, 0.22], flowM3h: 600, thermostatC: 18 },
        { id: 'p', kind: 'pc', powerW: 350, on: true, pos: [0.6, 0, 2.4], rotY: 0, size: [0.21, 0.46, 0.45], flowM3h: 150 },
        { id: 'l', kind: 'laptop', powerW: 180, on: true, pos: [2.4, 0.75, 2.2], rotY: 0, size: [0.36, 0.03, 0.26], flowM3h: 40 },
      ],
      objects: [{ id: 't', kind: 'table', pos: [2.4, 0, 2.2], rotY: 0, size: [1.2, 0.75, 0.7] }],
    };
    const grid = voxelize(p, dx), model = buildRoom(grid, p), { setup } = model, { nx, ny, origin } = grid.meta, n = setup.flags.length;
    expect(model.fans).toHaveLength(3);
    const at = (x: number, y: number, z: number) => Math.floor((x - origin[0]) / dx) + nx * (Math.floor((y - origin[1]) / dx) + ny * Math.floor((z - origin[2]) / dx));
    const state = createState(setup);
    cpuStep(setup, state, 150);
    let mass = 0;
    setup.flags.forEach((f, i) => { if (f === KIND.FLUID) for (let q = 0; q < 19; q++) mass += state.h[q * n + i]; });
    expect(Math.abs(mass) / n).toBeLessThan(1e-5);
    const below = at(1.6, 1.85, 0.3), behind = at(0.6, 0.25, 2.07);
    expect(state.t[below]).toBeLessThan(19);
    expect(state.macro[4 * below + 1]).toBeLessThan(0);
    expect(state.t[behind]).toBeGreaterThan(20.5);
    expect(state.macro[4 * behind + 2]).toBeLessThan(0);
    const lap = [at(2.4, 0.9, 2.05), at(2.4, 0.9, 2.2), at(2.4, 1.0, 2.05)].map((c) => state.t[c]);
    expect(Math.max(...lap)).toBeGreaterThan(20.3);
  });

  it('a vent opening goes on the ceiling or a wall, a new door has a 1 cm gap', () => {
    let p = newProject();
    p = { ...p, room: { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.7 }, openings: [], objects: [], heaters: [] };
    p = ok(addObject(p, 'vent', 'vent'));
    const up = p.objects[0];
    expect([up.mount, up.ductM, up.size, up.pos[1]]).toEqual(['ceiling', 3, [0.12, 0.04, 0.12], 2.66]);
    p = ok(updateObject(p, up.id, { mount: 'wall' }));
    const side = p.objects[0];
    expect([side.mount, side.size, side.pos[1]]).toEqual(['wall', [0.12, 0.12, 0.04], 2.2]);
    expect(Math.min(side.pos[0], 3.2 - side.pos[0], side.pos[2], 3.2 - side.pos[2])).toBeCloseTo(0.02, 6);
    p = ok(addOpening(p, 'door'));
    expect([p.openings[0].gapCm, p.openings[0].gapFrom]).toEqual([1, 'room']);
    expect(validateProject(p)).toBeNull();
  });

  it('natural draft: the flow equals the formula, is smaller with a narrow gap, larger with an open window and wind, reversed in summer; mass is conserved', () => {
    const base = newProject(), dx = 0.16, v = physics.room.vent, cd = physics.lbm.portCd;
    const make = (gapCm: number, windowOpen = 0, outC = 0, wind = 0): Project => ({
      ...base, heaters: [],
      room: { ...base.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.7, wallThickness: 0.5 },
      env: { ...base.env, outdoorTempC: outC, indoorStartC: 20, infiltrationAch: 0, pm25: 50, pm10: 80, windSpeed: wind, windDirDeg: 0, northDeg: 0, cloud: 100 },
      openings: [
        { id: 'd1', kind: 'door', wall: 0, offset: 1, width: 0.9, height: 2.1, sill: 0, openPercent: 0, glazing: 'single', gapCm, gapFrom: 'outside' },
        ...(windowOpen ? [{ id: 'w1', kind: 'window' as const, wall: 2, offset: 1, width: 1, height: 1, sill: 1, openPercent: windowOpen, glazing: 'double' as const, chambers: 5 as const }] : []),
      ],
      objects: [{ id: 'v', kind: 'vent', pos: [1.6, 2.66, 1.6], rotY: 0, size: [0.12, 0.04, 0.12], ductM: 3, mount: 'ceiling', outlet: 'roof' }],
    });
    const duct = (Math.PI * 0.12 ** 2) / 4 / Math.sqrt(v.zetaEntry + v.zetaExit + v.zetaGrille + (v.lambda * 3) / 0.12);
    const formula = (inletM2: number, outC = 0, wind = 0) => {
      const x = (v.cpRoof * wind * wind) / 2 - ((physics.air.g * (20 - outC)) / (outC + physics.air.kelvin)) * (3 + 2.7);
      return (-Math.sign(x) * Math.sqrt(2 * Math.abs(x))) / Math.sqrt(1 / (cd * inletM2) ** 2 + 1 / duct ** 2);
    };
    const run = (p: Project) => {
      const grid = voxelize(p, dx), model = buildRoom(grid, p), { setup } = model, { nx } = grid.meta;
      let inflow = 0, outflow = 0, supply = -1;
      grid.types.forEach((type, i) => {
        if (type !== CELL.GAP && type !== CELL.VENT) return;
        const s = setup.flags[i] >>> 8, toFluid = type === CELL.GAP ? 1 : -nx;
        if (setup.flags[i + toFluid] !== KIND.FLUID) return;
        if (type === CELL.GAP) { inflow -= setup.surf[s * SURF_STRIDE + 7]; supply = s; } else outflow += setup.surf[s * SURF_STRIDE + 7];
      });
      const m3s = dx ** 3 / setup.dt;
      return { grid, model, setup, supply, inflow: inflow * m3s, outflow: outflow * m3s };
    };
    const one = run(make(1)), { grid, model, setup } = one, { nx, ny, origin } = grid.meta, n = setup.flags.length;
    expect(grid.meta.counts[CELL.GAP]).toBeGreaterThanOrEqual(5);
    expect(grid.meta.counts[CELL.VENT]).toBe(4);
    expect(one.outflow / formula(0.009)).toBeCloseTo(1, 3);
    expect(one.inflow / one.outflow).toBeCloseTo(1, 5);
    expect(one.outflow * 3600).toBeGreaterThan(35);
    expect(one.outflow * 3600).toBeLessThan(45);
    expect(ventM3h(make(1), 20) ?? 0).toBeCloseTo(one.outflow * 3600, 3);
    expect(model.achInf).toBeCloseTo((one.outflow * 3600) / model.volumeM3, 6);
    expect([setup.surf[one.supply * SURF_STRIDE], setup.dust?.dsurf[one.supply * 12 + 4], setup.dust?.dsurf[one.supply * 12 + 5]]).toEqual([0, 50, 30]);
    const half = run(make(0.5));
    expect(half.outflow / formula(0.0045)).toBeCloseTo(1, 3);
    expect(half.outflow).toBeLessThan(0.75 * one.outflow);
    const open = run(make(1, 50));
    const level = Math.sqrt((3 + 2.7 - 1.5) / (3 + 2.7)); // an open window raises the neutral level to its own middle (1.5 m)
    expect(open.outflow / formula(0.009 + 0.25)).toBeGreaterThan(level - 0.01);
    expect(open.outflow / formula(0.009 + 0.25)).toBeLessThan(1);
    expect(open.inflow).toBeLessThan(open.outflow);
    expect(open.outflow).toBeGreaterThan(1.1 * one.outflow);
    const windy = run(make(1, 0, 0, 6));
    expect(windy.outflow / formula(0.009, 0, 6)).toBeCloseTo(1, 3);
    expect(windy.outflow).toBeGreaterThan(1.3 * one.outflow);
    const summer = run(make(1, 0, 25));
    expect(summer.outflow).toBeLessThan(0);
    expect(summer.outflow / formula(0.009, 25)).toBeCloseTo(1, 3);
    expect(summer.inflow / summer.outflow).toBeCloseTo(1, 5);
    expect(ventM3h(make(1, 0, 25), 20) ?? 0).toBeCloseTo(summer.outflow * 3600, 3);
    const back = buildRoom(voxelize(make(1, 0, 25), dx), make(1, 0, 25)).setup, vent = back.flags[voxelize(make(1, 0, 25), dx).types.indexOf(CELL.VENT)] >>> 8;
    expect([back.surf[vent * SURF_STRIDE], back.dust?.dsurf[vent * 12 + 4]]).toEqual([25, 50]);
    const still = run(make(1, 0, 20));
    expect([still.inflow, still.outflow]).toEqual([0, 0]);
    const warm = model.surfaces([], model.fans.map(() => 30));
    expect(warm[one.supply * SURF_STRIDE + 7] / setup.surf[one.supply * SURF_STRIDE + 7]).toBeCloseTo(Math.sqrt(30 / 20), 3);
    model.surfaces([]);
    const at = (x: number, y: number, z: number) => Math.floor((x - origin[0]) / dx) + nx * (Math.floor((y - origin[1]) / dx) + ny * Math.floor((z - origin[2]) / dx));
    const state = createState(setup);
    cpuStep(setup, state, 150);
    let mass = 0;
    setup.flags.forEach((f, i) => { if (f === KIND.FLUID) for (let q = 0; q < 19; q++) mass += state.h[q * n + i]; });
    expect(Math.abs(mass) / n).toBeLessThan(1e-5);
    const gap = at(0.08, 0.08, 1.45), under = at(1.6, 2.6, 1.6);
    expect(state.macro[4 * gap]).toBeGreaterThan(0);
    expect(state.t[gap]).toBeLessThan(17);
    expect(state.macro[4 * under + 1]).toBeGreaterThan(0);
    const closed = run(make(0));
    expect(Math.abs(closed.inflow) + Math.abs(closed.outflow)).toBe(0);
  });


  it('cross-draft: wind drives a flow between opposite open windows, the speed is limited, no flow without wind', () => {
    const base = newProject(), dx = 0.16, cap = physics.room.vent.portCapMs;
    const make = (wind: number): Project => ({
      ...base, heaters: [], objects: [],
      room: { ...base.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4 },
      env: { ...base.env, outdoorTempC: 20, indoorStartC: 20, infiltrationAch: 0, windSpeed: wind, windDirDeg: 270, northDeg: 0, cloud: 100 },
      openings: [0, 2].map((wall) => ({ id: `w${wall}`, kind: 'window' as const, wall, offset: 1, width: 1.12, height: 0.96, sill: 0.8, openPercent: 100, glazing: 'double' as const })),
    });
    const run = (wind: number) => {
      const p = make(wind), grid = voxelize(p, dx), { setup } = buildRoom(grid, p), { nx, ny, origin } = grid.meta, state = createState(setup);
      cpuStep(setup, state, 200);
      const at = (x: number, y: number, z: number) => Math.floor((x - origin[0]) / dx) + nx * (Math.floor((y - origin[1]) / dx) + ny * Math.floor((z - origin[2]) / dx));
      const ms = dx / setup.dt, n = setup.flags.length;
      let mass = 0, fastest = 0;
      setup.flags.forEach((f, i) => {
        if (f !== KIND.FLUID) return;
        for (let q = 0; q < 19; q++) mass += state.h[q * n + i];
        fastest = Math.max(fastest, Math.hypot(state.macro[4 * i], state.macro[4 * i + 1], state.macro[4 * i + 2]) * ms);
      });
      return { dt: setup.dt, centre: state.macro[4 * at(1.6, 1.28, 1.6)] * ms, inlet: state.macro[4 * at(0.24, 1.28, 1.6)] * ms, outlet: state.macro[4 * at(2.96, 1.28, 1.6)] * ms, mass: Math.abs(mass) / n, fastest };
    };
    const calm = run(0), windy = run(4), dtOf = (wind: number) => buildRoom(voxelize(make(wind), dx), make(wind)).setup.dt;
    expect(Math.abs(calm.centre)).toBeLessThan(0.01);
    expect(windy.inlet).toBeGreaterThan(0.1);
    expect(windy.outlet).toBeGreaterThan(0.1);
    expect(windy.centre).toBeGreaterThan(0.01);
    expect(windy.fastest).toBeLessThan(2 * cap);
    expect(windy.mass).toBeLessThan(1e-2);
    expect(windy.dt).toBeLessThan(calm.dt);
    expect(dtOf(12)).toBeCloseTo(windy.dt, 9);
  }, 60000);

});

describe('blowing speed', () => {
  it('outflow of an air conditioner slot: the flow is conserved, the momentum has the real speed (does not depend on the quality)', () => {
    const base = newProject(), p: Project = {
      ...base, openings: [], objects: [], room: { ...base.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.7 },
      env: { ...base.env, windSpeed: 0, outdoorTempC: 20, indoorStartC: 20, infiltrationAch: 0 },
      heaters: [{ id: 'a', kind: 'ac', powerW: 2500, on: true, pos: [1.6, 2.1, 0.11], rotY: 0, size: [0.9, 0.3, 0.22], flowM3h: 600, thermostatC: 18 }],
    };
    for (const dx of [0.16, 0.08, 0.04]) {
      const { setup } = buildRoom(voxelize(p, dx), p), nx = setup.dims[0], sheet = setup.dims[1] * nx, seen = { in: 0, out: 0, speed: 0 };
      setup.flags.forEach((f, i) => {
        if ((f & 7) !== KIND.SOLID) return;
        const o = (f >>> 8) * SURF_STRIDE, [u, v, w, flow] = setup.surf.subarray(o + 4, o + 8);
        if (!flow) return;
        [1, -1, nx, -nx, sheet, -sheet].forEach((step, k) => {
          if (setup.flags[i + step] !== KIND.FLUID) return;
          const along = [u, v, w][k >> 1] * (k % 2 ? -1 : 1) * -Math.sign(flow);
          if (along * Math.sign(-flow) > physics.room.fans.faceK * Math.hypot(u, v, w) && flow < 0) { seen.out -= flow; seen.speed = (Math.hypot(u, v, w) * dx) / setup.dt; }
        });
      });
      expect(((seen.out * dx ** 3) / setup.dt) * 3600).toBeCloseTo(600, 0);
      expect(seen.speed).toBeCloseTo(600 / 3600 / physics.room.fans.outletM2.ac, 2);
    }
  });
});
