import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import type { Environment, Project } from '../src/contracts';
import { newProject } from '../src/project/edits';
import { castSun, sunOf } from '../src/solar/sun';
import { KIND, SURF_STRIDE } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { CELL, voxelize } from '../src/voxel/voxelizer';

const base = newProject().env;
const at = (patch: Partial<Environment>) => sunOf({ ...base, latitudeDeg: 41, northDeg: 0, cloud: 0, ...patch });

describe('sun', () => {
  it('position: at the latitude of Tashkent low in winter, high in summer, south at noon, below the horizon at night', () => {
    const winter = at({ month: 1, hour: 12 }), summer = at({ month: 6, hour: 12 });
    expect(winter.elevationDeg).toBeGreaterThan(26);
    expect(winter.elevationDeg).toBeLessThan(30);
    expect(summer.elevationDeg).toBeGreaterThan(70);
    expect(summer.elevationDeg).toBeLessThan(73);
    expect(winter.azimuthDeg).toBeCloseTo(180, 3);
    expect(winter.dir[2]).toBeGreaterThan(0.8);
    expect(at({ month: 6, hour: 8 }).azimuthDeg).toBeLessThan(120);
    expect(at({ month: 6, hour: 17 }).azimuthDeg).toBeGreaterThan(250);
    const night = at({ month: 6, hour: 0 });
    expect([night.elevationDeg < 0, night.dniWm2]).toEqual([true, 0]);
    expect(summer.dniWm2).toBeGreaterThan(850);
    expect(summer.dniWm2).toBeLessThan(960);
    expect(winter.dniWm2).toBeLessThan(summer.dniWm2);
    expect(at({ month: 6, hour: 12, cloud: 100 }).dniWm2).toBe(0);
    expect(at({ month: 1, hour: 12, northDeg: 90 }).dir[0]).toBeGreaterThan(0.8);
  });

  it('light through a window: power = DNI cos A g, falls on the floor, the heat goes to the surfaces; none through a north window', () => {
    const dx = 0.16, make = (wall: number, patch: Partial<Environment> = {}): Project => {
      const p = newProject();
      return {
        ...p, heaters: [], objects: [],
        room: { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4 },
        env: { ...p.env, outdoorTempC: 20, indoorStartC: 20, infiltrationAch: 0, month: 1, hour: 12, latitudeDeg: 41, northDeg: 0, cloud: 0, ...patch },
        openings: [{ id: 'w1', kind: 'window', wall, offset: 1, width: 1.2, height: 1.2, sill: 0.8, openPercent: 0, glazing: 'double' }],
      };
    };
    const south = make(1), grid = voxelize(south, dx), sun = sunOf(south.env), cast = castSun(grid, south, sun, dx / 2);
    const cos = sun.dir[2], expected = sun.dniWm2 * cos * 1.2 * 1.2 * physics.solar.g.double;
    expect(cos).toBeGreaterThan(0.8);
    expect(cast.watts / expected).toBeCloseTo(1, 6);
    expect(cast.watts).toBeGreaterThan(400);
    expect(cast.hits.length).toBeGreaterThan(100);
    expect(cast.hits.filter((h) => h.face === 2 && Math.abs(h.y) < 1e-6).length / cast.hits.length).toBeGreaterThan(0.6);
    expect(cast.hits.every((h) => grid.types[h.cell] !== CELL.FLUID && h.z > -1e-6 && h.z < 3.2 + dx)).toBe(true);
    const model = buildRoom(grid, south), { setup } = model, [nx, ny] = setup.dims;
    expect(model.solarW / expected).toBeCloseTo(1, 6);
    let watts = 0;
    for (let i = 0; i < setup.flags.length; i++) {
      if (setup.flags[i] !== KIND.FLUID) continue;
      for (const step of [1, -1, nx, -nx, nx * ny, -nx * ny]) {
        const f = setup.flags[i + step];
        if ((f & 7) === KIND.SOLID) watts += setup.surf[(f >>> 8) * SURF_STRIDE + 2] * model.wattsPerLattice + setup.surf[(f >>> 8) * SURF_STRIDE + 11] * dx * dx;
      }
    }
    expect(watts / expected).toBeCloseTo(1, 3);
    const odd: Project = { ...south, room: { ...south.room, shape: { kind: 'rect', w: 3.3, d: 3.3 } } }, oddGrid = voxelize(odd, 0.08), oddModel = buildRoom(oddGrid, odd);
    expect(castSun(oddGrid, odd, sun, 0.04).hits.length).toBeGreaterThan(400);
    expect(oddModel.solarW).toBeGreaterThan(400);
    const north = make(3);
    expect(buildRoom(voxelize(north, dx), north).solarW).toBe(0);
    const night = make(1, { hour: 23 });
    expect(buildRoom(voxelize(night, dx), night).solarW).toBe(0);
    const curtain: Project = { ...south, objects: [{ id: 'c', kind: 'curtain', pos: [1.6, 0, 3.07], rotY: 0, size: [1.4, 2.4, 0.05], attachTo: 'w1' }] };
    expect(castSun(voxelize(curtain, dx), curtain, sun, dx / 2).watts / expected).toBeCloseTo(physics.solar.curtain, 6);
  });
});
