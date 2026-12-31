import editor from '../../config/editor.json';
import physics from '../../config/physics.json';
import { annexPlans, airVolume, isShared, type AnnexPlan } from '../annex/plan';
import { holesOf } from '../annex/stairs';
import { HEATER_GROUP, type Project, type Vec3 } from '../contracts';
import { isBaseboard } from '../geometry/objects';
import { openWidth, wallPoint } from '../geometry/openings';
import { facing, fullEnv, glassGain, sunOf } from '../solar/sun';
import { H_RAD } from '../solver/core/reference';
import { settleSpeed } from '../solver/dust/particle';
import { nodesOf, slopeOf, ventFlow, ventNet, type ZoneNode } from '../solver/fans/vent';
import { slabsOf, type Wall as Layers } from '../solver/walls/walls';
import { shadeOf } from '../tree/crown';
import { openingsOutside, wallOutside } from '../tree/climate';

const { air, lbm, walls: wcfg, room: rcfg, dust: dcfg, zone: cfg } = physics;
type Pair = [number, number];
type Side = 'side' | 'floor' | 'ceiling';
// Surface: a 3-layer wall, low = share facing the lower air layer, room = our room is behind it (tOut is its air at every step)
interface Skin { side: Side; area: number; low: number; wall: Layers; room: boolean; t: [number, number, number] }
interface Device { watts: number; radiant: number; into: 'air' | 'floor' | 'cool'; liftM: number; originM: number; flow: number; share: number; set?: number }
// Neighboring room: two equal air layers (0 lower, 1 upper). p = pressure at the layer boundary above the outside, p / rho, m2/s2; push = extra pressure that stops the inertia of the excess flow (only at the link port)
export interface Zone {
  plan: AnnexPlan; node: ZoneNode; areaM2: number; volumeM3: number; heightM: number; tOut: number;
  t: Pair; dust: [Pair, Pair]; p: number; push: number; roomT: number; skins: Skin[]; devices: Device[]; on: boolean[]; sunW: number; openM2: number;
  heaterW: number; outdoorM3s: number; storedJ: number; // storedJ: heat stored in air, walls and slabs (to check the balance)
}
// layer: which layer the link belongs to; inn = from it to us, out = from us to it (m3/s); t, dust = of the air that left us
export interface Tie { layer: 0 | 1; inn: number; out: number; t: number; dust: Pair }

const steady = (wall: Layers, tIn: number, tOut: number): [number, number, number] => {
  const h = wcfg.hc.side + H_RAD, [k1, k2, k3] = wall.k, u = k3 > 0 ? 1 / (1 / h + 1 / k1 + 1 / k2 + 1 / k3) : 0, q = u * (tIn - tOut);
  return [tIn - q / h, tIn - q / h - q / k1, tIn - q / h - q / k1 - q / k2];
};

function skinsOf(project: Project, plan: AnnexPlan, heightM: number, areaM2: number): Skin[] {
  const { room, walls, annex } = plan, slabs = slabsOf(room, cfg.stepS), sky = wallOutside(room), out = openingsOutside(room), t0 = project.env.indoorStartC, list: Skin[] = [], half = heightM / 2;
  const add = (side: Side, area: number, low: number, wall: Layers, inner: boolean, tOut = t0) => { if (area > 1e-6) list.push({ side, area, low, wall: { ...wall, tOut }, room: inner, t: steady(wall, t0, tOut) }); };
  walls.forEach((w) => {
    const shared = w.index === plan.shared, holes = shared ? project.openings.filter((o) => isShared(project, o.wall)) : room.openings.filter((o) => o.wall === w.index);
    add('side', w.length * room.room.height - holes.reduce((s, o) => s + o.width * o.height, 0), Math.min(1, half / room.room.height), shared ? slabs.shared : slabs.wall, shared, shared ? t0 : sky[w.index]);
    holes.forEach((o) => { const k = room.openings.indexOf(o); add('side', (o.width - openWidth(o)) * o.height, Math.min(1, Math.max(0, (half - o.sill) / o.height)), slabs.opening(o, shared), shared, shared ? t0 : out[k]); });
  });
  const deck = areaM2 - holesOf(project).reduce((s, b) => s + (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]), 0);
  add('floor', annex.place === 'above' ? deck : areaM2, 1, annex.place === 'above' ? slabs.deck : slabs.ground, annex.place === 'above');
  add('ceiling', annex.place === 'below' ? deck : areaM2, 0, annex.place === 'below' ? slabs.deck : slabs.ground, annex.place === 'below');
  return list;
}

function devicesOf(project: Project, half: number): Device[] {
  const radiant = physics.walls.radiantShare as Record<string, number>;
  return project.heaters.filter((h) => HEATER_GROUP[h.kind]).map((h): Device => {
    const wall = h.kind === 'radiator', line = isBaseboard(h), base = { watts: h.on ? h.powerW : 0, set: h.thermostatC, flow: (h.flowM3h ?? 0) / 3600 };
    return {
      ...base, radiant: radiant[h.kind] ?? 0, into: h.kind === 'floor' ? 'floor' : h.kind === 'ac' ? 'cool' : 'air', liftM: Math.max(cfg.minZ, half - h.pos[1] - h.size[1]),
      originM: Math.sqrt((4 * h.size[0] * h.size[2]) / Math.PI), share: wall || line ? cfg.plume.wall : 1,
    };
  });
}

function sunOnFloor({ room, walls }: AnnexPlan): number {
  const sun = sunOf(fullEnv(room.env)), shade = shadeOf(room);
  return room.openings.reduce((sum, o) => {
    const cos = facing(walls[o.wall], sun.dir);
    if (cos <= 0 || sun.dniWm2 <= 0) return sum;
    const [x, z] = wallPoint(walls[o.wall], o.offset + o.width / 2, -room.room.wallThickness), at: Vec3 = [x, o.sill + o.height / 2, z];
    return sum + sun.dniWm2 * cos * o.width * o.height * glassGain(room, o) * (shade ? shade(at, sun.dir) : 1);
  }, 0);
}

// prev: state before the edit; if the room did not change, temperature, dust and pressure go on
export function zonesOf(project: Project, prev: Zone[] = []): Zone[] {
  const nodes = nodesOf(project), { env } = project;
  const zones = annexPlans(project).map((plan, k): Zone => {
    const { areaM2, volumeM3, heightM } = airVolume(project.room), old = prev.find((z) => z.plan.annex.id === plan.annex.id && z.plan.annex.place === plan.annex.place), c0: Pair = [dcfg.pInf[0] * env.pm25, dcfg.pInf[1] * Math.max(0, env.pm10 - env.pm25)];
    const skins = skinsOf(project, plan, heightM, areaM2), devices = devicesOf(project, heightM / 2), node = nodes[k];
    if (old?.skins.length === skins.length) skins.forEach((s, i) => { s.t = [...old.skins[i].t]; });
    if (old) node.t = [...old.t];
    const open = plan.annex.place === 'side' ? project.openings.filter((o) => isShared(project, o.wall)).reduce((s, o) => s + openWidth(o) * o.height, 0) : holesOf(project).reduce((s, b) => s + (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]), 0);
    return {
      plan, node, areaM2, volumeM3, heightM, tOut: env.outdoorTempC, t: node.t, dust: old ? [[...old.dust[0]], [...old.dust[1]]] : [[...c0], [...c0]], p: old?.p ?? 0, push: old?.push ?? 0, roomT: old?.roomT ?? env.indoorStartC, skins, devices,
      on: devices.map((_, i) => (old?.on.length === devices.length ? old.on[i] : true)), sunW: sunOnFloor(plan), openM2: open, heaterW: 0, outdoorM3s: 0, storedJ: 0,
    };
  });
  // Pressure of a new room from the network of the whole house (open doors, holes and gaps together): no false flow between rooms at the start
  if (zones.some((z) => !prev.some((q) => q.plan.annex.id === z.plan.annex.id))) { const { zoneP } = ventFlow(ventNet(project, Infinity, nodes), env.indoorStartC); zones.forEach((z, k) => { if (!prev.some((q) => q.plan.annex.id === z.plan.annex.id)) z.p = zoneP[k]; }); }
  return zones;
}

// On a restart: the room temperature itself, initial dust and pressure (the objects are not replaced, the ports and the gap network refer to them)
export function restartZones(zones: Zone[], project: Project): void {
  zonesOf(project).forEach((f, k) => { const z = zones[k]; z.t.splice(0, 2, ...f.t); Object.assign(z, { dust: f.dust, p: f.p, push: 0, roomT: f.roomT, skins: f.skins, on: f.on, heaterW: 0, outdoorM3s: 0 }); });
}

// Mean height of the link, from the floor of the neighboring room, m
const openY = ({ plan: { annex }, heightM }: Zone): number => (annex.place === 'above' ? 0 : annex.place === 'below' ? heightM : Math.min(heightM, editor.opening.door.height / 2));

export const openLevel = (z: Zone): number => z.node.base + openY(z); // from our floor

const sharp = (x: number) => Math.sign(x) * Math.sqrt(2 * Math.abs(x));
// Flow entering through outer openings (when the pressure at the boundary is p), m3/s; q > 0 enters
const outsideFlows = ({ node, tOut }: Zone, p: number): number[] => node.outs.map((o) => { const d = o.y - node.half; return lbm.portCd * o.area * sharp(o.x - p - slopeOf(node, tOut, d < 0 ? 0 : 1) * d); });

// Pressure: net air from outside = net air passed to us (net, measured from the 3D calculation). The flow in the link answers the pressure with resistance u / (Cd^2 A) and inertia I / dt: the term G (p - p_old); smoothed over relaxS
function settlePressure(z: Zone, net: number, busy: number, dt: number): void {
  const { uMin, relaxS, relaxMax, gMin, iterations, inertia } = cfg.press, area = z.openM2, resist = area ? Math.max(uMin, busy / area) / (lbm.portCd ** 2 * area) + inertia / (Math.sqrt(area) * dt) : 0, g = resist ? Math.max(gMin, 1 / resist) : gMin;
  const all = [z.p, ...z.node.outs.map((o) => { const d = o.y - z.node.half; return o.x - slopeOf(z.node, z.tOut, d < 0 ? 0 : 1) * d; })], pad = Math.abs(net) / g + 1e-9;
  let lo = Math.min(...all) - pad, hi = Math.max(...all) + pad;
  for (let k = 0; k < iterations; k++) { const p = (lo + hi) / 2; if (outsideFlows(z, p).reduce((a, b) => a + b, 0) - net - g * (p - z.p) > 0) lo = p; else hi = p; }
  z.p += ((lo + hi) / 2 - z.p) * (area ? Math.min(relaxMax, dt / relaxS) : 1);
}

// Exchange between the layers, m3/s: plume above heaters, flow rising and falling along walls, mixing when the layering is unstable
function exchange(z: Zone, watts: number[]): number {
  const half = z.heightM / 2, w = cfg.wallFlow, run = w.k * half ** w.z;
  const plume = z.devices.reduce((s, d, i) => s + (watts[i] <= 0 ? 0 : d.into === 'cool' ? d.flow : d.into === 'air' ? cfg.plume.k * d.share * Math.cbrt(watts[i] * (1 - d.radiant)) * (d.liftM + d.originM) ** (5 / 3) : 0), 0);
  const along = z.skins.reduce((s, k) => (k.side !== 'side' ? s : s + (k.area / z.heightM) * run * (Math.max(0, z.t[1] - k.t[0]) ** w.dT + Math.max(0, k.t[0] - z.t[0]) ** w.dT)), 0);
  const turn = Math.max(0, z.t[0] - z.t[1]), wide = Math.sqrt((4 * z.areaM2) / Math.PI);
  return plume + along + cfg.mixK * Math.sqrt(wide ** 5 * air.g * air.beta * turn);
}

const conv = (side: Side, d: number): number => (side === 'side' ? wcfg.hc.side : (side === 'floor') === d < 0 ? wcfg.hc.up : wcfg.hc.down); // d = T_air - T_surface

function subStep(z: Zone, h: number, roomT: number, ties: Tie[], outs: number[]): void {
  const V = z.volumeM3 / 2, hy = rcfg.thermostat.hysteresisK, area = z.skins.reduce((s, k) => s + k.area, 0), mrt = z.skins.reduce((s, k) => s + k.area * k.t[0], 0) / area;
  z.devices.forEach((d, i) => {
    if (d.set === undefined) return;
    const was = z.on[i], t = z.t[0];
    z.on[i] = d.into === 'cool' ? (was ? t > d.set : t >= d.set + hy) : was ? t < d.set : t <= d.set - hy;
  });
  const watts = z.devices.map((d, i) => (z.on[i] ? d.watts : 0)), gain: Pair = [0, 0], heat: Pair = [0, 0], dirt: [Pair, Pair] = [[0, 0], [0, 0]], mean = (z.t[0] + z.t[1]) / 2;
  let radiant = 0, floor = z.sunW;
  z.heaterW = 0;
  z.devices.forEach((d, i) => {
    const w = watts[i];
    z.heaterW += d.into === 'cool' ? -w : w;
    if (d.into === 'floor') floor += w;
    else if (d.into === 'cool') heat[0] -= w;
    else { radiant += w * d.radiant; heat[1] += w * (1 - d.radiant); }
  });
  const enter = (q: number, t: number, dust: Pair) => { const l = t > mean ? 1 : 0; gain[l] += q; heat[l] += air.rhoCp * q * (t - z.t[l]); dirt[l][0] += q * (dust[0] - z.dust[l][0]); dirt[l][1] += q * (dust[1] - z.dust[l][1]); }; // warm air joins the upper layer, cool air the lower
  const { env } = z.plan.room, cOut: Pair = [env.pm25, Math.max(0, env.pm10 - env.pm25)], leaks = outs.length - z.plan.room.openings.filter((o) => o.openPercent > 0).length * cfg.strips;
  ties.forEach((l) => { enter(l.out, l.t, l.dust); gain[l.layer] -= l.inn; });
  outs.forEach((q, i) => {
    if (q > 0) enter(q, z.tOut, i < leaks ? [cOut[0] * dcfg.pInf[0], cOut[1] * dcfg.pInf[1]] : cOut);
    else gain[z.node.outs[i].y < z.node.half ? 0 : 1] += q;
  });
  z.skins.forEach((k) => {
    const s = h / cfg.stepS, [c1, c2, c3] = k.wall.c, [k1, k2, k3] = k.wall.k, tOut = k.room ? roomT : k.wall.tOut, rad = radiant / area + (k.side === 'floor' ? floor / k.area : 0), [t1, t2, t3] = k.t;
    const flow = z.t.map((t, l) => conv(k.side, t - t1) * (t - t1) * (l ? 1 - k.low : k.low));
    heat[0] -= flow[0] * k.area;
    heat[1] -= flow[1] * k.area;
    const a = k1 * (t2 - t1), b = k2 * (t3 - t2), into = k3 * (tOut - t3);
    k.t = [t1 + s * c1 * (flow[0] + flow[1] + H_RAD * (mrt - t1) + rad + a), t2 + s * c2 * (b - a), t3 + s * c3 * (into - b)];
  });
  const mix = Math.min(exchange(z, watts), (cfg.maxShare * V) / h), rise = (gain[0] - gain[1]) / 2, up = Math.max(0, rise) + mix, down = Math.max(0, -rise) + mix, [low, top] = z.t; // the layer volume does not change: excess air moves to the other layer
  z.t[0] = low + (h / V) * (heat[0] / air.rhoCp + down * (top - low));
  z.t[1] = top + (h / V) * (heat[1] / air.rhoCp + up * (low - top));
  for (const c of [0, 1]) {
    const fall = settleSpeed(c) * z.areaM2, [a, b] = [z.dust[0][c], z.dust[1][c]];
    z.dust[0][c] = Math.max(0, a + (h / V) * (dirt[0][c] + down * (b - a) + fall * (b - a)));
    z.dust[1][c] = Math.max(0, b + (h / V) * (dirt[1][c] + up * (a - b) - fall * b));
  }
}

// riseM: how far the link is above the level where our room pressure is calculated (link.ts); this column pressure changes too when our room cools down
export function stepZone(z: Zone, dt: number, roomT: number, ties: Tie[], riseM = 0): void {
  if (!(dt > 0)) return;
  const net = ties.reduce((s, l) => s + l.inn - l.out, 0), busy = ties.reduce((s, l) => s + l.inn + l.out, 0), half = z.volumeM3 / 2;
  settlePressure(z, net, busy, dt);
  // The room air is incompressible: the net flow from it to us must equal the flow from outside; the pressure that stops the difference in one step is I dQ / dt, I = inertia / sqrt(A)
  const outs = outsideFlows(z, z.p), extra = net - outs.reduce((s, q) => s + q, 0);
  z.push = z.openM2 > 0 ? (-cfg.press.push * cfg.press.inertia * extra) / (Math.sqrt(z.openM2) * dt) : 0;
  const flow = busy + outs.reduce((s, q) => s + Math.abs(q), 0), n = Math.max(1, Math.ceil(dt / cfg.stepS), Math.ceil((flow * dt) / (cfg.maxShare * half)));
  z.outdoorM3s = outs.reduce((s, q) => s + Math.max(0, q), 0);
  // When the temperature changes, the pressure at the level of the link (door, hole) is kept and p at the boundary follows it: otherwise a cooling room would give a false flow
  const { half: mid } = z.node, gap = openY(z) - mid, layer = gap < 0 ? 0 : 1, was = slopeOf(z.node, z.tOut, layer);
  for (let k = 0; k < n; k++) subStep(z, dt / n, roomT, ties, outs);
  z.p += air.g * air.beta * (roomT - z.roomT) * riseM - (slopeOf(z.node, z.tOut, layer) - was) * gap;
  z.roomT = roomT;
  z.storedJ = air.rhoCp * half * (z.t[0] + z.t[1]) + z.skins.reduce((s, k) => s + k.area * cfg.stepS * k.t.reduce((sum, t, i) => sum + t / k.wall.c[i], 0), 0);
}
