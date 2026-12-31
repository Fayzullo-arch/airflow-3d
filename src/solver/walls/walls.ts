import physics from '../../../config/physics.json';
import type { Opening, Project } from '../../contracts';
import { openingU } from '../../leaks/cracks';
import { H_RAD, KIND, SURF_STRIDE, type SimSetup, type Surface } from '../core/reference';

const { materials: mat, walls: cfg } = physics;
export type Wall = NonNullable<Surface['wall']>;
// depth (m), rhoC (J/(m3 K)), r = thickness / lambda (m2 K / W), back = resistance of the outer surface; 0 - the back does not conduct heat
export interface Slab { depth: number; rhoC: number; r: number; back: number }

export function slabOf(s: Slab, stepS: number, tOut: number): Wall {
  const lambda = s.depth / s.r, skin = Math.sqrt((lambda / s.rhoC) * cfg.layerS); // depth the heat reaches in layerS seconds
  const d1 = Math.min(skin, cfg.layerShare[0] * s.depth), d2 = Math.min(cfg.layerRatio * skin, cfg.layerShare[1] * s.depth), d3 = s.depth - d1 - d2;
  const c = [d1, d2, d3].map((d) => stepS / (s.rhoC * d)), cap = (k: number, i: number) => Math.min(k, cfg.maxCourant / Math.max(c[i], c[i + 1]));
  return { c, k: [cap(lambda / (d1 + d2 / 2), 0), cap((2 * lambda) / (d2 + d3), 1), s.back > 0 ? 1 / (d3 / 2 / lambda + s.back) : 0], tOut };
}

export interface Slabs { wall: Wall; ground: Wall; panel: Wall; textile: Wall; shared: Wall; deck: Wall; opening(o: Opening, inside?: boolean): Wall } // shared, deck, inside: there is a room on the other side too (wall of a neighboring room, slab between storeys, inner door)
export function slabsOf({ room, env }: Project, stepS: number): Slabs {
  const { rhoC } = cfg, tOut = env.outdoorTempC, make = (depth: number, heat: number, r: number, back = 0) => slabOf({ depth, rhoC: heat, r, back }, stepS, tOut);
  return {
    wall: make(room.wallThickness, rhoC[room.wallMaterial], room.wallThickness / mat.lambda[room.wallMaterial], mat.rse),
    ground: make(cfg.slabM, rhoC.concrete, cfg.slabM / mat.lambda.concrete),
    panel: make(cfg.panelM, rhoC.wood, cfg.panelM / mat.lambda.wood),
    textile: make(cfg.textileM, rhoC.textile, cfg.textileM / cfg.textileLambda),
    shared: make(room.wallThickness, rhoC[room.wallMaterial], room.wallThickness / mat.lambda[room.wallMaterial], mat.rsi),
    deck: make(physics.zone.deckM, rhoC.concrete, physics.zone.deckM / mat.lambda.concrete, mat.rsi),
    opening(o, inside = false) {
      const r = Math.max(1 / openingU(o) - mat.rsi - mat.rse, physics.walls.paneM);
      const back = inside ? mat.rsi : mat.rse;
      return o.kind === 'door' ? make(o.depthM ?? cfg.doorM, rhoC.wood, r, back) : make(cfg.paneM, rhoC.glass, r, back);
    },
  };
}

const through = ({ k }: Wall): number => (k[2] > 0 ? 1 / (1 / k[0] + 1 / k[1] + 1 / k[2]) : 0);

// Initial state: the room has been kept at tIn for a long time (steady, the radiation temperature is tIn too, as in ISO 6946): (h_c + h_r)(tIn - T_s) = K (T_s - T_out)
export function startWalls(list: Surface[], faces: number[], tIn: number): { start: Float32Array; mrt: number } {
  const start = new Float32Array(list.length).fill(tIn), area = list.map((s, i) => (s.wall ? faces[i] ?? 0 : 0)), all = area.reduce((a, b) => a + b, 0), h = cfg.hc.side + H_RAD;
  list.forEach((s, i) => { if (s.wall) start[i] = (h * tIn + through(s.wall) * s.wall.tOut) / (h + through(s.wall)); });
  return { start, mrt: all ? area.reduce((sum, a, i) => sum + a * start[i], 0) / all : tIn };
}

// Energy balance: airW - from the air to surfaces, outW - to the outside (W); storedJ - stored in walls and furniture
export function wallBudget(setup: SimSetup, dx: number, t: Float32Array, macro: Float32Array): { airW: number; outW: number; storedJ: number; areaM2: number } {
  const { dims: [nx, ny, nz], flags, surf, walls, dt } = setup, steps = [1, -1, nx, -nx, nx * ny, -nx * ny], stepS = (walls?.every ?? 1) * dt, out = { airW: 0, outW: 0, storedJ: 0, areaM2: 0 };
  for (let i = 0; i < flags.length; i++) {
    const o = (flags[i] >>> 8) * SURF_STRIDE, ts = t[i];
    if ((flags[i] & 7) !== KIND.SOLID || !(surf[o + 8] > 0)) continue;
    steps.forEach((step, k) => {
      const j = i + step;
      if (j < 0 || j >= nx * ny * nz || flags[j] !== KIND.FLUID) return;
      const area = dx * dx, d = t[j] - ts, h = k === 2 ? (d < 0 ? cfg.hc.up : cfg.hc.down) : k === 3 ? (d > 0 ? cfg.hc.up : cfg.hc.down) : cfg.hc.side;
      out.areaM2 += area; out.airW += h * d * area; out.outW += surf[o + 14] * (macro[4 * i + 1] - surf[o + 15]) * area;
      out.storedJ += area * stepS * (ts / surf[o + 8] + macro[4 * i] / surf[o + 9] + macro[4 * i + 1] / surf[o + 10]);
    });
  }
  return out;
}
