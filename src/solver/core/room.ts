import physics from '../../../config/physics.json';
import type { Project, Room } from '../../contracts';
import { isShared } from '../../annex/plan';
import { boxOf, curtainCovers, isBaseboard } from '../../geometry/objects';
import { withKitchen } from '../../kitchen/layout';
import { leaksOf } from '../../leaks/cracks';
import { leakCells, leakSurfaces, measureLeaks } from '../../leaks/flow';
import { boundsOf, shapeToPoints } from '../../geometry/shape';
import { castSun, sunOf } from '../../solar/sun';
import { AUX, CELL, type VoxelGrid } from '../../voxel/voxelizer';
import { openingsOutside, wallOutside } from '../../tree/climate';
import { windHeads } from '../fans/vent';
import { restartZones, zonesOf, type Zone } from '../../zones/zone';
import { LINK, ZONE, portSlot, slotSurface, slotsOf } from '../zone/ports';
import { FAN_PARTS, createFanGrid, fanDust, fanSurfaces, fansOf, isFanHeater, measureFans, retuneVents } from '../fans/fans';
import { roomParams, stackSpeed, timeStep } from './cases';
import { slabsOf, startWalls } from '../walls/walls';
import { mobility, settleSpeed } from '../dust/particle';
import { DSURF_STRIDE, KIND, flagOf, packSurfaces, type DustParams, type DustSetup, type SimSetup, type Surface } from './reference';

export { mobility, settleSpeed };
const { air, materials, room: cfg, dust: dcfg } = physics;
const SURF = { NONE: 0, WALL: 1, OPENINGS: 2 } as const, SOFT = new Set<string | undefined>(['sofa', 'armchair', 'bed', 'bench', 'person']);

export interface HeaterModel { surface: number; faces: number; powerW: number; on: boolean; thermostatC?: number; probe: number; cooling: boolean; fan: boolean }
export interface RoomModel {
  setup: SimSetup; heaters: HeaterModel[]; fans: number[]; volumeM3: number; achInf: number; solarW: number; // solarW: solar power that enters through windows and falls on the room surfaces
  warn: boolean; floorM2: number; cellM3: number;
  wattsPerLattice: number; // (K * cell / step) -> W
  flowPerLattice: number; // u_lat collected over a port -> m3/s
  zones: Zone[]; restart(): void; outside: boolean; refM: number; netIn(): number; gapIn(): number; supplies: { surface: number; zone: Zone }[]; // outside: there is an opening to the outside; refM: their mean height, m; netIn: net air coming in from everywhere except ports (ducts, gaps), m3/s; gapIn: air from the neighboring room under a closed door, m3/s; supplies: faces where the air of that room enters
  surfaces(active: boolean[], intakeC?: number[]): Float32Array; // fans: probe of the suction temperature (index in setup.probes, -1 none)
}

export const wallU = (room: Room): number => 1 / (materials.rsi + room.wallThickness / materials.lambda[room.wallMaterial] + materials.rse);
export const plumeSpeed = (powerW: number): number => cfg.plumeFactor * Math.cbrt((air.g * air.beta * powerW) / air.rhoCp);

export function buildRoom(grid: VoxelGrid, source: Project, dtMax = Infinity, zones = zonesOf(source)): RoomModel {
  const project = withKitchen(source);
  const { nx, ny, nz, dx, origin } = grid.meta;
  const { types, aux } = grid;
  const { env, openings, heaters, objects, room } = project;
  const heat0 = SURF.OPENINGS + 2 * openings.length, textile = heat0 + heaters.length, carpet = textile + 1, ground = carpet + 1, panel = ground + 1, fan0 = panel + 1; // ground - floor and ceiling, panel - solid furniture
  const fans = fansOf(project, zones.map((z) => z.node)), fanGrid = createFanGrid(grid, fans), strip0 = fan0 + FAN_PARTS * fans.length;
  const strips = heaters.map((h, k) => ({ k, box: boxOf(h) })).filter(({ k }) => isBaseboard(heaters[k]));
  const drape = strip0 + strips.length, curtains = objects.filter((c) => c.kind === 'curtain');
  const stripOf = (i: number): number => {
    const x = origin[0] + ((i % nx) + 0.5) * dx, y = origin[1] + ((Math.floor(i / nx) % ny) + 0.5) * dx, z = origin[2] + (Math.floor(i / (nx * ny)) + 0.5) * dx;
    const s = strips.findIndex(({ box: b }) => y < b.max[1] + cfg.baseboardPlumeM && x > b.min[0] - dx && x < b.max[0] + dx && z > b.min[2] - dx && z < b.max[2] + dx);
    return s >= 0 ? strip0 + s : curtains.some((c) => curtainCovers(c, x, y, z, cfg.curtainReachM + dx)) ? drape : SURF.WALL;
  };
  const slots = slotsOf(zones), side = slots[ZONE.LOW]?.zone, floor = slots[ZONE.STAIR]?.zone, lower = floor?.plan.annex.place === 'below', wallC = wallOutside(project), portC = openingsOutside(project);
  const sun0 = drape + 1, leak0 = sun0 + 7 + Number(lower), leaky = leakCells(grid, project), wall0 = leak0 + leaksOf(project).leaks.length, zone0 = wall0 + wallC.length, deck = zone0 + ZONE.DECK; // wall0 + i: wall i (its outside depends on sun and shade), zone0: neighboring room links
  const SUN_BASES = [SURF.NONE, SURF.WALL, textile, carpet, drape, ground, panel, ...(lower ? [deck] : [])], outer = new Map<number, [number, number, number]>(); // face -> [sum of temperature, outer cells, cells facing a neighboring room]
  const srcTop = Math.max(1, Math.round(dcfg.sourceTopM / dx));
  const flags = new Uint32Array(types.length);
  let fluid = 0, ports = 0, links = 0, ySum = 0, yMin = ny, yMax = 0, srcCells = 0, floorCells = 0;
  for (let i = 0; i < flags.length; i++) {
    const type = types[i], index = (aux[i] & AUX.INDEX) - 1;
    if (type === CELL.FLUID) {
      fluid++;
      if (Math.floor(i / nx) % ny <= srcTop) srcCells++;
      continue;
    }
    let surface: number = SURF.NONE;
    if (type === CELL.PORT) {
      const y = Math.floor(i / nx) % ny, slot = portSlot(project, zones, aux[i], origin[1] + (y + 0.5) * dx);
      if (slot >= 0) { links++; flags[i] = flagOf(KIND.PORT | LINK, zone0 + slot); continue; }
      ports++; ySum += y; yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
      flags[i] = flagOf(KIND.PORT, SURF.OPENINGS + 2 * index + 1);
      continue;
    }
    if (type === CELL.GLASS || type === CELL.DOOR) surface = leaky.has(i) ? leak0 + (leaky.get(i) as number) : SURF.OPENINGS + 2 * index;
    else if (type === CELL.HEATER || type === CELL.PURIFIER || type === CELL.VENT || type === CELL.GAP) {
      const k = fanGrid.fanOf(i);
      surface = k >= 0 ? fan0 + FAN_PARTS * k + fanGrid.part(fans[k], i) : type === CELL.HEATER ? heat0 + index : type === CELL.GAP ? SURF.OPENINGS + 2 * index : type === CELL.VENT ? SURF.WALL : SURF.NONE;
    }
    else if (type === CELL.SOLID && index >= 0 && SOFT.has(objects[index]?.kind)) surface = textile;
    else if (type === CELL.SOLID && index >= 0) surface = panel;
    else if (type === CELL.WALL && aux[i] & AUX.CEILING) surface = floor && !lower ? deck : ground;
    else if (type === CELL.WALL && aux[i] & AUX.FLOOR) {
      floorCells++;
      surface = aux[i + nx] & AUX.FLOOR_HEAT ? heat0 + (aux[i + nx] & AUX.INDEX) - 1 : aux[i + nx] & AUX.CARPET ? carpet : lower ? deck : ground;
    } else if (type === CELL.WALL && !(aux[i] & AUX.CEILING) && index >= 0) {
      surface = stripOf(i);
      if (surface === SURF.WALL) surface = leaky.has(i) ? leak0 + (leaky.get(i) as number) : wallC[index] === undefined ? surface : wall0 + index;
    }
    flags[i] = flagOf(KIND.SOLID, surface);
  }
  const cast = castSun(grid, project, sunOf(env), dx / 2);
  cast.hits.forEach(({ cell }) => {
    const own = flags[cell] >>> 8, base = SUN_BASES.indexOf(own >= wall0 && own < zone0 ? SURF.WALL : own);
    if ((flags[cell] & 7) === KIND.SOLID && base >= 0) flags[cell] = flagOf(KIND.SOLID, sun0 + base);
  });
  const faces = new Array<number>(zone0 + (zones.length ? ZONE.COUNT : 0)).fill(0);
  const isFluid = (i: number) => flags[i] === KIND.FLUID;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = x + nx * (y + ny * z), surface = flags[i] >>> 8;
    if (!surface || (flags[i] & 7) !== KIND.SOLID) continue;
    const at = (aux[i] & AUX.INDEX) - 1, wall = types[i] === CELL.WALL && !(aux[i] & (AUX.FLOOR | AUX.CEILING)) ? wallC[at] : undefined;
    if (wall !== undefined) { const sum = outer.get(surface) ?? [0, 0, 0]; outer.set(surface, side && isShared(project, at) ? [sum[0], sum[1], sum[2] + 1] : [sum[0] + wall, sum[1] + 1, sum[2]]); }
    faces[surface] += Number(x > 0 && isFluid(i - 1)) + Number(x < nx - 1 && isFluid(i + 1)) + Number(y > 0 && isFluid(i - nx))
      + Number(y < ny - 1 && isFluid(i + nx)) + Number(z > 0 && isFluid(i - nx * ny)) + Number(z < nz - 1 && isFluid(i + nx * ny));
  }

  const fanFlow = measureFans(grid, fans, flags, fan0), leak = measureLeaks(grid, project, flags, leak0), middle = (): number => {
    for (let y = Math.min(ny - 2, Math.round(cfg.thermostat.heightM / dx)); y < ny - 1; y++) { const c = Math.floor(nx / 2) + nx * (y + ny * Math.floor(nz / 2)); if (isFluid(c)) return c; }
    return -1;
  };
  retuneVents(fans, fanFlow, [], dx, leak);
  fans.forEach((f, k) => { if (f.kind === 'vent' && fanFlow.flows[k].probe < 0) fanFlow.flows[k].probe = middle(); });

  const dTK = Math.abs(env.indoorStartC - env.outdoorTempC);
  const power = heaters.reduce((sum, h) => sum + (h.on && !isFanHeater(h) && !h.id.endsWith('-body') ? h.powerW : 0), cast.watts); // the human body (<= 85 W, scattered) does not set the time step: dt does not change when a person moves
  const gust = windHeads(project).capped, draught = Math.sqrt(2 * Math.max(0, ...openings.map((o, k) => (o.openPercent > 0 ? Math.abs(gust[k]) : 0))));
  const speed = Math.max(ports ? stackSpeed(dTK, (yMax - yMin + 1) * dx) : 0, ports ? draught : 0, zones.length ? stackSpeed(physics.zone.linkDT, room.height) : 0, plumeSpeed(power), ...fanFlow.flows.map((p) => p.speed));
  const dt = Math.min(timeStep(dx, speed), dtMax);
  const toG = dt / (air.rhoCp * dx), cellJ = air.rhoCp * dx * dx * dx;
  const sunFaces = SUN_BASES.reduce((sum, _, b) => sum + faces[sun0 + b], 0), solarW = sunFaces ? cast.watts : 0;

  const center = boundsOf(shapeToPoints(room.shape));
  const cx = (center.minX + center.maxX) / 2, cz = (center.minZ + center.maxZ) / 2;
  const cellAt = (x: number, y: number, z: number): number => {
    const i = Math.floor((x - origin[0]) / dx), j = Math.min(ny - 2, Math.max(1, Math.floor((y - origin[1]) / dx))), k = Math.floor((z - origin[2]) / dx);
    return i < 0 || k < 0 || i >= nx || k >= nz ? -1 : i + nx * (j + ny * k);
  };
  const probes: number[] = [];
  const models: HeaterModel[] = heaters.map((h, k) => {
    let probe = -1;
    if (h.thermostatC !== undefined && probes.length < cfg.maxProbes) {
      const len = Math.hypot(cx - h.pos[0], cz - h.pos[2]), reach = Math.max(h.size[0], h.size[2]) / 2 + cfg.thermostat.offsetM;
      const ux = len > dx ? (cx - h.pos[0]) / len : 1, uz = len > dx ? (cz - h.pos[2]) / len : 0;
      for (let d = h.kind === 'floor' ? 0 : reach; d < reach + len + 2 && probe < 0; d += dx) {
        const cell = cellAt(h.pos[0] + ux * d, cfg.thermostat.heightM, h.pos[2] + uz * d);
        if (cell >= 0 && isFluid(cell)) probe = probes.push(cell) - 1;
      }
    }
    const strip = strips.findIndex((s) => s.k === k);
    return { surface: heat0 + k, faces: faces[heat0 + k] + (strip < 0 ? 0 : faces[strip0 + strip]), powerW: h.powerW, on: h.on, thermostatC: probe < 0 ? undefined : h.thermostatC, probe, cooling: h.kind === 'ac', fan: isFanHeater(h) };
  });
  const fanProbes = fanFlow.flows.map((f) => (f.probe >= 0 && probes.length < cfg.maxProbes ? probes.push(f.probe) - 1 : -1));

  const gaps = fans.flatMap((f, k) => (f.kind === 'vent' ? (f.supply ?? []).flatMap((q, p) => (q.zone !== undefined && zones[q.zone] ? [{ surface: fan0 + FAN_PARTS * k + p + 1, zone: zones[q.zone], fan: k, part: p }] : [])) : []));
  let refreshDust: (() => void) | null = null;
  // Air coming in from everywhere except ports (gaps, under the door, reverse draft), 1/h
  const inflowAch = () => ((fans.reduce((sum, f, k) => { const w = fanFlow.flows[k]; return sum + (f.kind === 'vent' || f.kind === 'hood' ? (w.reverse ? w.m3s : 0) + (w.supply ?? []).reduce((s, q, p) => s + (f.supply?.[p].zone === undefined ? Math.max(0, q) : 0), 0) : 0); }, 0) + leak.m3s.reduce((s, q) => s + Math.max(0, q), 0)) * 3600) / (fluid * dx * dx * dx);
  const every = Math.max(1, Math.round(physics.walls.stepS / dt)), slabs = slabsOf(project, every * dt), radiantOf = (kind: string) => (physics.walls.radiantShare as Record<string, number>)[kind] ?? 0;
  const params = { ...roomParams(dx, env, ports ? ySum / ports : 0, dt), toG }, meanOf = (z?: Zone) => (z ? (z.t[0] + z.t[1]) / 2 : env.outdoorTempC);
  const listOf = (active: boolean[], intakeC: number[]): Surface[] => {
    retuneVents(fans, fanFlow, intakeC, dx, leak);
    refreshDust?.();
    const list: Surface[] = [{}, { t: env.outdoorTempC, wall: slabs.wall }], plate: Surface = { wall: { ...slabs.deck, tOut: floor ? floor.t[lower ? 1 : 0] : 0 } }, near = meanOf(side);
    openings.forEach((o, k) => {
      const curtain = objects.some((c) => c.kind === 'curtain' && c.attachTo === o.id);
      list.push({ t: env.outdoorTempC, wall: isShared(project, o.wall) ? { ...slabs.opening(o, true), tOut: near } : slabs.opening(o) }, { t: portC[k], zeta: curtain ? cfg.curtainZeta : 0, q: (3 * gust[k] * dt * dt) / (dx * dx) });
    });
    const watts = models.map((m, k) => (m.on && !m.fan && active[k] !== false && m.faces ? m.powerW : 0));
    const q = watts.map((w, k) => (w * (1 - radiantOf(heaters[k].kind)) * dt) / (cellJ * Math.max(1, models[k].faces)));
    watts.forEach((w, k) => list.push(heaters[k].kind === 'floor' ? { ...(lower ? plate : { wall: slabs.ground }), rad: w / (Math.max(1, models[k].faces) * dx * dx) } : { q: q[k], t: cfg.heaterLimit.maxC, zeta: cfg.heaterLimit.bandK }));
    list.push({ wall: slabs.textile }, { wall: slabs.textile }, { wall: slabs.ground }, { wall: slabs.panel }, ...fanSurfaces(fans, fanFlow, dt, dx, intakeC, active, env.indoorStartC, faces.slice(fan0, strip0)));
    strips.forEach(({ k }) => list.push({ ...list[SURF.WALL], q: q[k] }));
    list.push({ ...list[SURF.WALL] });
    const sun = sunFaces ? solarW / (sunFaces * dx * dx) : 0;
    SUN_BASES.forEach((base) => { const own = base === deck ? plate : list[base]; list.push(own.wall ? { ...own, rad: sun } : { ...own, q: sun * toG }); });
    list.push(...leakSurfaces(leak, dt, dx, env.outdoorTempC, (l) => (l.kind === 'window' ? slabs.opening(openings[l.index]) : slabs.wall)));
    while (list.length < zone0) list.push(side && isShared(project, list.length - wall0) ? { wall: slabs.shared } : { ...list[SURF.WALL] });
    outer.forEach(([sum, n, inner], s) => { const own = list[s]; if (own.wall) list[s] = { ...own, wall: { ...own.wall, tOut: (sum + inner * near) / (n + inner) } }; });
    if (zones.length) list.push(...slots.map((slot) => (slot ? slotSurface(slot, params, dx, dt, ports > 0, zones) : {})), plate);
    const area = list.reduce((sum, s, i) => sum + (s.wall ? faces[i] : 0), 0) * dx * dx, shared = area ? watts.reduce((sum, w, k) => sum + w * radiantOf(heaters[k].kind), 0) / area : 0;
    return list.map((s) => (s.wall ? { ...s, rad: (s.rad ?? 0) + shared } : s));
  };
  const surfaces = (active: boolean[], intakeC: number[] = []): Float32Array => packSurfaces(listOf(active, intakeC));

  const dust = (): DustSetup => {
    const every = dcfg.every, dtd = dt * every, cOut = [env.pm25, Math.max(0, env.pm10 - env.pm25)];
    const dsurf = new Float32Array(faces.length * DSURF_STRIDE), field = dcfg.electro.fieldVm;
    const extra = (s: number, eVm: number, heat = 0, g = toG) => dsurf.set([(mobility(0) * eVm * dtd) / dx, (mobility(1) * eVm * dtd) / dx, g, -heat], s * DSURF_STRIDE + 8);
    const put = (s: number, ks: number, gInfS = 0, gPur = 0, pass: number[] = [0, 0], gOut = 0, clean = 0) => dsurf.set([ks, gInfS, gPur, gOut, pass[0] * cOut[0], pass[1] * cOut[1], clean, dx / (dt * dcfg.wall.u0)], s * DSURF_STRIDE);
    for (let s = 0; s < faces.length; s++) put(s, dcfg.ks.smooth);
    [SURF.WALL, ...strips.map((_, s) => strip0 + s), drape, ...wallC.map((_, w) => wall0 + w)].forEach((s) => {
      put(s, s === drape ? dcfg.ks.textile : dcfg.ks.smooth, 0, 0, dcfg.pInf);
      extra(s, s === drape ? field.textile : 0);
    });
    openings.forEach((o, k) => {
      const curtain = objects.some((c) => c.kind === 'curtain' && c.attachTo === o.id);
      put(SURF.OPENINGS + 2 * k, curtain ? dcfg.ks.textile : dcfg.ks.smooth, 0, 0, dcfg.pInf);
      extra(SURF.OPENINGS + 2 * k, curtain ? field.textile : 0);
      const held = curtain ? dcfg.pCurtain.map((pass, c) => (1 - pass) * cOut[c]) : [0, 0];
      put(SURF.OPENINGS + 2 * k + 1, 0, 0, held[0], curtain ? dcfg.pCurtain : [1, 1], held[1]);
    });
    put(textile, dcfg.ks.textile);
    put(carpet, dcfg.ks.carpet);
    extra(textile, field.textile);
    extra(carpet, field.carpet);
    [ground, panel, ...(floor ? [deck] : [])].forEach((s) => extra(s, 0));
    models.forEach((m, k) => extra(heat0 + k, 0, heaters[k].kind !== 'floor' && m.on && !m.fan && m.faces ? (m.powerW * (1 - radiantOf(heaters[k].kind)) * dt) / (cellJ * m.faces) : 0, heaters[k].kind === 'floor' ? toG : 0));
    refreshDust = () => fanDust(fans, fanFlow, dtd, dx, (s, gPur, gOut, clean, source) => put(fan0 + s, dcfg.ks.smooth, 0, gPur, source === 'outside' ? [1, 1] : source === 'room' ? dcfg.pInf : [0, 0], gOut, clean));
    const fansOnly = refreshDust;
    refreshDust = () => {
      fansOnly();
      leak.leaks.forEach((_, k) => {
        const lat = leak.faces[k] ? (leak.m3s[k] * dtd) / (dx * dx * dx * leak.faces[k]) : 0;
        put(leak0 + k, dcfg.ks.smooth, 0, Math.max(0, -lat), dcfg.pInf, Math.max(0, lat), 1);
        extra(leak0 + k, 0);
      });
      slots.forEach((slot, k) => { if (slot) dsurf.set([0, 0, 0, 0, ...slot.zone.dust[slot.layer]], (zone0 + k) * DSURF_STRIDE); });
      gaps.forEach((g) => { if (dsurf[g.surface * DSURF_STRIDE + 3] > 0) dsurf.set(g.zone.dust[0], g.surface * DSURF_STRIDE + 4); });
    };
    refreshDust();
    SUN_BASES.forEach((base, b) => dsurf.copyWithin((sun0 + b) * DSURF_STRIDE, base * DSURF_STRIDE, (base + 1) * DSURF_STRIDE));
    const perStep = env.indoorSource.on && srcCells ? ((env.indoorSource.mgPerH * 1000) / 3600) * dtd / (srcCells * dx * dx * dx) : 0;
    const c0: [number, number] = [dcfg.pInf[0] * cOut[0], dcfg.pInf[1] * cOut[1]];
    const params: DustParams = {
      every, vs: [(settleSpeed(0) * dtd) / dx, (settleSpeed(1) * dtd) / dx], vt: (dcfg.vT * dtd) / dx, invSc: 1 / dcfg.scT,
      src: [perStep * dcfg.sourceShare[0], perStep * dcfg.sourceShare[1]], srcTop,
      breath: [Math.ceil(dcfg.breathM[0] / dx + 0.5), Math.floor(dcfg.breathM[1] / dx + 0.5)],
      c0, cRef: [c0[0], c0[1]],
    };
    return { params, dsurf, loops: fans.flatMap((f, k) => (f.kind === 'vent' || f.kind === 'hood' ? [] : [{ base: fan0 + FAN_PARTS * k, parts: FAN_PARTS }])), ...(links ? { zone: zone0 } : {}) };
  };

  const first = listOf([], []);
  return {
    setup: { dims: [nx, ny, nz], flags, surf: packSurfaces(first), params, t0: env.indoorStartC, dt, probes, dust: dust(), walls: { every, ...startWalls(first, faces, env.indoorStartC) } },
    get achInf() { return inflowAch(); },
    solarW, zones, restart: () => restartZones(zones, source), outside: ports > 0, refM: origin[1] + (params.yRef + 0.5) * dx, netIn: () => fans.reduce((sum, f, k) => { const w = fanFlow.flows[k]; return f.kind === 'vent' || f.kind === 'hood' ? sum + (w.reverse ? w.m3s : -w.m3s) + (w.supply ?? []).reduce((s, q) => s + q, 0) : sum; }, leak.m3s.reduce((s, q) => s + q, 0)),
    gapIn: () => gaps.reduce((sum, g) => sum + (fanFlow.flows[g.fan].supply?.[g.part] ?? 0), 0),
    supplies: [...slots.flatMap((slot, k) => (slot ? [{ surface: zone0 + k, zone: slot.zone }] : [])), ...gaps],
    heaters: models, fans: fanProbes, volumeM3: fluid * dx * dx * dx, floorM2: floorCells * dx * dx, cellM3: dx * dx * dx,
    warn: dTK > cfg.bigDeltaK || (ports > 0 && dTK > cfg.bigDeltaOpenK),
    wattsPerLattice: cellJ / dt, flowPerLattice: (dx * dx * dx) / dt, surfaces,
  };
}
