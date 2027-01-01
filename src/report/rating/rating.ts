import physics from '../../../config/physics.json';
import { isShared, outside } from '../../annex/plan';
import type { Project, RoomRating } from '../../contracts';
import { roomWalls } from '../../geometry/shape';
import { openingU } from '../../leaks/cracks';
import type { Field, RoomNow } from '../calc/scan';

const cfg = physics.rating, airq = physics.airq, mat = physics.materials, S = 8;
export interface DustNow { settledMgH: number; meanMgM3: number; breathPm25: number } // settling on all surfaces, room mean PM10, PM2.5 at breathing height
export interface Basis { field: Field; room: RoomNow; project: Project; dust: DustNow }

// Heat loss coefficient W/K of the outer walls, windows, doors and fresh air, in this room and in a well-insulated one of the same size (PHYSICS.md 13)
export function lossOf(project: Project, achNow: number, needAch: number, volumeM3: number): { now: number; norm: number } {
  const { room } = project, openings = outside(project), wallU = 1 / (mat.rsi + room.wallThickness / mat.lambda[room.wallMaterial] + mat.rse), air = (physics.air.rhoCp / 3600) * volumeM3;
  const wallM2 = roomWalls(room).filter((w) => !isShared(project, w.index)).reduce((sum, w) => sum + w.run * room.height, 0) - openings.reduce((sum, o) => sum + o.width * o.height, 0);
  const of = (wall: number, u: (o: (typeof openings)[number]) => number, ach: number) => wallM2 * wall + openings.reduce((sum, o) => sum + o.width * o.height * u(o), 0) + air * ach;
  return { now: of(wallU, openingU, Math.max(achNow, needAch)), norm: of(cfg.normU.wall, (o) => cfg.normU[o.kind], needAch) };
}

// Two parts of the occupied space (0.1-1.8 m): where the temperature is not worse than the room mean by more than the band (the heat or the cool air gets there), and where the air moves
export function spaceShares(f: Field, outdoorC: number): { reach: number; moving: number } {
  const [nx, ny] = f.dims, n = f.scan.length / S;
  let sum = 0, all = 0, people = 0, reach = 0, moving = 0;
  for (let i = 0; i < n; i++) if (f.scan[S * i + 3] >= 0.5) { sum += f.scan[S * i + 2]; all++; }
  const mean = sum / Math.max(1, all), sign = mean >= outdoorC ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const y = f.origin[1] + ((Math.floor(i / nx) % ny) + 0.5) * f.cell;
    if (!(f.scan[S * i + 3] >= 0.5) || y < airq.bottomM || y > airq.topM) continue;
    people++;
    if (sign * (f.scan[S * i + 2] - mean) >= -cfg.bandK) reach++;
    if (f.scan[S * i] >= physics.comfort.dr.vMin) moving++;
  }
  return { reach: reach / Math.max(1, people), moving: moving / Math.max(1, people) };
}

export function rateRoom({ field, room, project, dust }: Basis): RoomRating {
  const limit = airq.levels.co2Ppm[0] - airq.outdoorPpm, needAch = Math.max(60 / airq.levels.ageMin[0], (room.peopleLh * 1000) / (room.volumeM3 * limit)); // fresh air for the age limit and for the people
  const loss = lossOf(project, room.k, needAch, room.volumeM3), { reach, moving } = spaceShares(field, project.env.outdoorTempC);
  const cleanM3h = project.objects.reduce((sum, o) => sum + (o.kind === 'purifier' ? o.flowM3h ?? 0 : 0), 0), outMgH = (room.k * room.volumeM3 + cleanM3h) * dust.meanMgM3, settled = Math.max(0, dust.settledMgH), leaves = outMgH + settled > 0 ? outMgH / (outMgH + settled) : 1;
  const pct = (main: number, second: number) => 100 * (cfg.mainShare * Math.min(1, main) + (1 - cfg.mainShare) * Math.min(1, second));
  const energy = pct(loss.norm / loss.now, reach), air = pct(room.k / needAch, moving), clean = pct(leaves, physics.stay.pmDay / Math.max(1e-6, dust.breathPm25));
  return {
    totalPct: (energy + air + clean) / 3, energy: { pct: energy, lossRatio: loss.now / loss.norm, reachPct: 100 * reach },
    air: { pct: air, ach: room.k, needAch, movingPct: 100 * moving }, dust: { pct: clean, leavesPct: 100 * leaves, pm25: dust.breathPm25 },
  };
}
