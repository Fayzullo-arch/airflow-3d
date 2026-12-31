import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { LIMITS, type Project, type Vec3 } from '../src/contracts';
import { addObject, newProject, placeOpening } from '../src/project/edits';
import { createStore } from '../src/project/store';
import { castSun, sunOf } from '../src/solar/sun';
import { buildRoom } from '../src/solver/core/room';
import { airDrop, openingsOutside, shadeStats, wallOutside } from '../src/tree/climate';
import { crownOf, seasonOf, through, treeOf } from '../src/tree/crown';
import { newTree } from '../src/tree/place';
import { CELL, voxelize } from '../src/voxel/voxelizer';

const HOT = { outdoorTempC: 38, month: 7, hour: 13, cloud: 0, windSpeed: 1, latitudeDeg: 41, northDeg: 0 };
function yard(env: Partial<Project['env']> = {}, tree = true): Project {
  const base = newProject();
  const placed = placeOpening({ ...base, env: { ...base.env, ...HOT } }, 'window', 1, 2) as { project: Project };
  const project = tree ? (addObject(placed.project, 'tree', 'tree') as { project: Project }).project : placed.project;
  return { ...project, env: { ...project.env, ...env } };
}
const oak = (p: Project) => { const o = treeOf(p); if (!o) throw new Error('no tree'); return o; };

describe('tree: shade and coolness', () => {
  it('Beer - Lambert: a ray through the middle of the crown, a ray at its edge, and the seasons', () => {
    const crown = crownOf({ pos: [0, 0, 0], rotY: 0, size: [2.92, 4.53, 4.29] }, 7), down: Vec3 = [0, 1, 0], under: Vec3 = [crown.center[0], 0, crown.center[2]];
    expect(through(crown, under, down)).toBeCloseTo(Math.exp(-crown.extinction * 2 * crown.radii[1]), 9);
    expect(through(crown, [crown.center[0] + 2 * crown.radii[0], 0, crown.center[2]], down)).toBe(1);
    expect(through(crown, [crown.center[0], 9, crown.center[2]], down)).toBe(1);
    const tau = [1, 4, 7, 10].map((month) => through(crownOf({ pos: [0, 0, 0], rotY: 0, size: [2.92, 4.53, 4.29] }, month), under, down));
    expect(tau[2]).toBeLessThan(0.1);
    expect(tau[0]).toBeGreaterThan(0.4);
    expect(tau[1]).toBeGreaterThan(tau[2]);
    expect(tau[3]).toBeGreaterThan(tau[1]);
    expect([12, 1, 3, 6, 9, 11].map(seasonOf)).toEqual([0, 0, 1, 2, 3, 3]);
  });

  it('one tree, outside the house; it cannot be dragged into the house; its height is limited; undo and save', () => {
    const store = createStore(), { actions } = store.bridge, now = () => store.bridge.getState().project;
    actions.addObject('tree');
    actions.addObject('tree');
    expect(now().objects.filter((o) => o.kind === 'tree')).toHaveLength(1);
    const id = oak(now()).id;
    expect(store.bridge.getState().selection).toEqual({ type: 'object', id });
    for (const pos of [[2, 0, 2.5], [0.2, 0, 0.2], [3.9, 0, 4.8]] as Vec3[]) {
      actions.updateObject(id, { pos });
      const crown = crownOf(oak(now()), 7), [x, , z] = crown.center, [a, , c] = crown.radii, room = now().room.shape as { w: number; d: number };
      expect(x + a < 0 || x - a > room.w || z + c < 0 || z - c > room.d).toBe(true);
    }
    actions.updateObject(id, { size: [1, 99, 1] });
    expect(oak(now()).size[1]).toBe(LIMITS.treeM[1]);
    actions.undo();
    expect(oak(now()).size[1]).toBeCloseTo(physics.tree.model.heightM, 2);
    expect(voxelize(yard(), 0.16).types).toEqual(voxelize(yard({}, false), 0.16).types);
  });

  it('a new tree goes in front of the sunny window and reduces the sun coming through it', () => {
    const open = yard({}, false), shaded = yard(), grid = voxelize(open, 0.08), sun = sunOf(open.env);
    expect(newTree(open, 'x').pos[2]).toBeGreaterThan(5);
    const [bright, dark] = [open, shaded].map((p) => castSun(grid, p, sun, 0.04).watts);
    expect(bright).toBeGreaterThan(100);
    expect(dark / bright).toBeLessThan(0.7); // July noon, sun at 70°: the shade falls under the tree, the window is partly covered
    const autumn = { ...shaded.env, month: 9 }, mild = sunOf(autumn); // low sun: the crown covers the window more fully
    expect(castSun(grid, { ...shaded, env: autumn }, mild, 0.04).watts / castSun(grid, { ...open, env: autumn }, mild, 0.04).watts).toBeLessThan(dark / bright);
    const winter = { ...shaded, env: { ...shaded.env, month: 1 } }, bare = { ...open, env: winter.env }, low = sunOf(winter.env);
    expect(castSun(grid, winter, low, 0.04).watts / castSun(grid, bare, low, 0.04).watts).toBeGreaterThan(0.4);
  });

  it('a wall warms up in the sun, less in the shade; cooler air enters through an open window', () => {
    const open = wallOutside(yard({}, false)), shaded = wallOutside(yard());
    expect(Math.min(...open)).toBeGreaterThan(HOT.outdoorTempC);
    expect(shaded[1]).toBeLessThan(open[1]);
    expect(shaded[3]).toBeCloseTo(open[3], 6);
    expect(wallOutside(yard({ month: 1, latitudeDeg: 85 }, false)).map((t) => t - HOT.outdoorTempC)).toEqual([0, 0, 0, 0]);
    const port = openingsOutside(yard())[0], drop = airDrop(yard().env as never, crownOf(oak(yard()), 7));
    expect(drop).toBeGreaterThan(0.5);
    expect(drop).toBeLessThanOrEqual(physics.tree.airDropC);
    expect(port).toBeLessThan(HOT.outdoorTempC);
    expect(port).toBeGreaterThanOrEqual(HOT.outdoorTempC - drop - 1e-9);
    expect(airDrop({ ...yard().env, outdoorTempC: 0 } as never, crownOf(oak(yard()), 1))).toBe(0);
  });

  it('room model: a port gets the air temperature in the shade, each wall its own outer temperature', () => {
    const ajar = (p: Project): Project => ({ ...p, openings: p.openings.map((o) => ({ ...o, openPercent: 100 })) }), dx = 0.16;
    const [open, shaded] = [yard({}, false), yard()].map((p) => { const q = ajar(p), grid = voxelize(q, dx); return { model: buildRoom(grid, q), grid }; });
    const port = open.grid.types.indexOf(CELL.PORT), surface = open.model.setup.flags[port] >>> 8, stride = open.model.setup.surf.length / (open.model.setup.dust?.dsurf.length ?? 1) * 12;
    expect(port).toBeGreaterThan(0);
    const row = (m: typeof open) => Array.from(m.model.setup.surf.slice(surface * stride, (surface + 1) * stride));
    expect(row(shaded).some((v, k) => v < row(open)[k] - 0.1)).toBe(true);
    expect(shaded.model.solarW).toBeLessThan(0.75 * open.model.solarW);
  });

  it('shade figures: in summer the ground is over 10 °C cooler in the shade, it feels 4 - 12 °C cooler; a small difference in winter; none at night', () => {
    const summer = shadeStats(yard()), winter = shadeStats(yard({ month: 1, outdoorTempC: 0 }));
    if (!summer || !winter) throw new Error('no figures');
    expect(summer.groundC - summer.shadeGroundC).toBeGreaterThan(10);
    expect(summer.feelsC - summer.shadeFeelsC).toBeGreaterThan(4);
    expect(summer.feelsC - summer.shadeFeelsC).toBeLessThan(12);
    expect(summer.airC - summer.shadeAirC).toBeLessThan(1);
    expect(summer.blockedPct).toBeGreaterThan(90);
    expect(summer.windowW).toBeGreaterThan(50);
    expect(winter.feelsC - winter.shadeFeelsC).toBeLessThan(summer.feelsC - summer.shadeFeelsC);
    expect(winter.airC).toBe(winter.shadeAirC);
    expect(shadeStats(yard({ hour: 23 }))).toBeNull();
    expect(shadeStats(yard({}, false))).toBeNull();
  });
});
