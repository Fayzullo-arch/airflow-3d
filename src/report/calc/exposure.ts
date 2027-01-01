import physics from '../../../config/physics.json';
import type { PersonPose, StayAfter, StayCause } from '../../contracts';

const cfg = physics.stay, airq = physics.airq, K = physics.air.kelvin;
export const CAUSES: StayCause[] = ['cold', 'heat', 'draft', 'co2', 'dust'];

// Clothing by the season: winter below seasonC[0] outdoors, summer above seasonC[1], a mix in between, clo
export function cloOf(pose: PersonPose, outdoorC: number): number {
  const [cold, warm] = cfg.seasonC, w = Math.min(1, Math.max(0, (outdoorC - cold) / (warm - cold)));
  return cfg.clo.winter[pose] * (1 - w) + cfg.clo.summer[pose] * w;
}

// ISO 7730 heat balance: load L (W/m2, negative = the body loses more than it makes) and PMV; met W/m2, pa Pa
export function heatBalance(q: { met: number; clo: number; airC: number; radiantC: number; speed: number; pa: number }): { load: number; pmv: number } {
  const icl = 0.155 * q.clo, m = q.met, fcl = icl <= 0.078 ? 1 + 1.29 * icl : 1.05 + 0.645 * icl, forced = 12.1 * Math.sqrt(Math.max(0, q.speed)), skin = 35.7 - 0.028 * m, tr4 = (q.radiantC + K) ** 4;
  const loss = (tcl: number) => { const hc = Math.max(forced, 2.38 * Math.abs(tcl - q.airC) ** 0.25); return 3.96e-8 * fcl * ((tcl + K) ** 4 - tr4) + fcl * hc * (tcl - q.airC); };
  let lo = Math.min(q.airC, q.radiantC) - 20, hi = Math.max(q.airC, q.radiantC, skin) + 20; // tcl = skin - icl * loss(tcl): the left side grows, the right side falls
  for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (mid + icl * loss(mid) > skin) hi = mid; else lo = mid; }
  const wet = 3.05e-3 * (5733 - 6.99 * m - q.pa) + 0.42 * Math.max(0, m - 58.15) + 1.7e-5 * m * (5867 - q.pa) + 0.0014 * m * (34 - q.airC);
  const load = m - wet - loss((lo + hi) / 2);
  return { load, pmv: (0.303 * Math.exp(-0.036 * m) + 0.028) * load };
}
export const vapourPa = (airC: number, rh = cfg.rh): number => rh * 1000 * Math.exp(16.6536 - 4030.183 / (airC + 235));

export interface Around { airC: number; radiantC: number; speed: number; draftPct: number; pm25: number; co2: number; ageShare: number } // co2: room mean excess now, ppm; ageShare: local / mean age of air
export interface RoomAir { k: number; gain: number } // exchange 1/h; CO2 source of everyone in the room, ppm/h
export interface Stay { safeH: number; cause: StayCause; load: number; pmv: number; co2After(hours: number): number; after: StayAfter[] } // load: sum of the shares of every limit used up in draftH hours (ranking)

// Room CO2 excess after h hours with this person in it, stronger where the air is older
export const co2At = (a: Around, room: RoomAir, h: number): number => {
  const e = Math.exp(-room.k * h), grown = room.k * h > 1e-6 ? (1 - e) / room.k : h;
  return (a.co2 * e + room.gain * grown) * a.ageShare;
};
export function hoursTo(limit: number, value: (h: number) => number): number {
  if (value(0) >= limit) return 0;
  if (value(cfg.capH) < limit) return Infinity;
  let lo = 0, hi: number = cfg.capH;
  for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (value(mid) >= limit) hi = mid; else lo = mid; }
  return hi;
}

// Hours until the limits that are used up evenly: cold, heat, draft, dust
type Even = Record<Exclude<StayCause, 'co2'>, number>;
function evenHours(pose: PersonPose, a: Around, outdoorC: number): { hours: Even; pmv: number } {
  const met = cfg.met[pose], { load, pmv } = heatBalance({ met, clo: cloOf(pose, outdoorC), airC: a.airC, radiantC: a.radiantC, speed: a.speed, pa: vapourPa(a.airC) });
  const easy = cfg.easyPmv / (0.303 * Math.exp(-0.036 * met) + 0.028), over = Math.max(0, Math.abs(load) - easy), heatH = over > 0 ? cfg.debtWh / over : Infinity; // within +-easyPmv the body balances itself
  return { pmv, hours: {
    cold: load < 0 ? heatH : Infinity, heat: load > 0 ? heatH : Infinity,
    draft: a.draftPct > 0 ? (cfg.draftH * cfg.draftPct[pose]) / a.draftPct : Infinity,
    dust: a.pm25 > 0 ? (cfg.pmDay * cfg.airDayM3) / (a.pm25 * cfg.breathM3h[pose]) : Infinity,
  } };
}
export const CO2_ROOM = airq.levels.co2Ppm[0] - airq.outdoorPpm; // excess at which the air is stuffy, ppm
// Share of every limit used up in h hours
export function sharesAt(pose: PersonPose, a: Around, room: RoomAir, outdoorC: number, h: number): Record<StayCause, number> {
  const { cold, heat, draft, dust } = evenHours(pose, a, outdoorC).hours;
  return { cold: h / cold, heat: h / heat, draft: h / draft, co2: co2At(a, room, h) / CO2_ROOM, dust: h / dust };
}

// Time until each limit is reached if the air stays as it is now (PHYSICS.md 12)
export function stayOf(pose: PersonPose, a: Around, room: RoomAir, outdoorC: number): Stay {
  const { hours: even, pmv } = evenHours(pose, a, outdoorC), co2 = (h: number) => co2At(a, room, h), hours: Record<StayCause, number> = { ...even, co2: hoursTo(CO2_ROOM, co2) };
  const share = (c: StayCause, h: number) => (c === 'co2' ? co2(h) / CO2_ROOM : h / hours[c]), worst = (h: number): StayAfter => CAUSES.map((cause) => ({ hours: h, cause, share: share(cause, h) })).reduce((x, y) => (y.share > x.share ? y : x));
  const cause = CAUSES.reduce((x, y) => (hours[y] < hours[x] ? y : x), worst(cfg.draftH).cause);
  return { safeH: Math.min(cfg.capH, hours[cause]), cause, load: CAUSES.reduce((s, c) => s + share(c, cfg.draftH), 0), pmv, co2After: (h) => co2(h) + airq.outdoorPpm, after: cfg.afterH.map(worst) };
}
