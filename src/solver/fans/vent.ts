import physics from '../../../config/physics.json';
import { airVolume, annexPlans, isAbove, isShared, storeyM } from '../../annex/plan';
import { holesOf } from '../../annex/stairs';
import type { Project } from '../../contracts';
import { openWidth } from '../../geometry/openings';
import { shapeToPoints, wallsOf } from '../../geometry/shape';
import { hasHood, hoodOf } from '../../kitchen/layout';
import { leaksOf } from '../../leaks/cracks';
import { facing, fullEnv } from '../../solar/sun';

const { air, lbm, room: { vent: cfg }, zone: zcfg } = physics;

// Tabiiy tortish tarmog'i: bitta tugun (xona bosimi, pol sathida), unga eshik tagi tirqishlari, deraza choklari va devor yoriqlari, ochiq deraza / eshiklar, cherdak / tom quvurlari ulangan.
// Hamma bosimlar p / rho ko'rinishida (m2/s2): shamol Cp v^2 / 2; y balandlikdagi teshikda qo'shimcha -g y (T_ich - T_tashqi) / T_tashqi (pastdan sovuq kiradi, tepadan iliq chiqadi).
// Qo'shni xona tuguni: ikki qatlam havo (t), base = polining balandligi, half = qatlamlar chegarasi (o'z polidan), outs = uning tashqariga tirqish va derazalari (y o'z polidan)
export interface ZoneNode { t: [number, number]; base: number; half: number; outs: { area: number; x: number; y: number }[] }
export interface ZoneLinks { node: ZoneNode; links: { area: number; y: number; gap: number }[] } // y bizning poldan; gap: supply dagi raqami, -1 = ochiq eshik, deraza yoki zina tuynugi
export interface Supply { zone?: number; opening: number; n: [number, number, number]; t: number; outside: boolean; area: number; x: number; level: number } // area: tirqish yuzasi, m2; x: tashqi bosim; level: qo'shni xonaning neytral sathi, m (uning bosimi shu balandlikda tashqariniki bilan teng)
export interface Duct { a: number; rise: number; wind: number; object: number; hood: boolean } // a = A / sqrt(zeta), m2; rise = pol sathidan og'zigacha, m; hood: o'chiq turgan vozduhavod
export interface VentNet {
  supply: Supply[]; ducts: Duct[];
  leaks: { area: number; x: number; y: number }[];
  ports: { area: number; x: number; y: number }[]; // ochiq deraza / eshik
  tOut: number; tDesign: number; zones: ZoneLinks[];
  hood: number; // vozduhavod majburiy sarfi, m3/s
}

// Har devordagi shamol bosimi p / rho, m2/s2
export function wallHeads(project: Project): number[] {
  const env = fullEnv(project.env), head = (env.windSpeed * env.windSpeed) / 2, from = ((env.windDirDeg - env.northDeg) * Math.PI) / 180, wind: [number, number, number] = [Math.sin(from), 0, -Math.cos(from)];
  return wallsOf(shapeToPoints(project.room.shape)).map((wall) => { if (isShared(project, wall.index)) return 0; const cos = facing(wall, wind); return head * cos * (cos > 0 ? cfg.cpWindward : -cfg.cpLeeward); });
}
// Ochiq qismlar uchun 3D oqimga ham shu qo'yiladi va |p / rho| <= portCapMs^2 / 2 bilan cheklanadi
export function windHeads(project: Project): { raw: number[]; capped: number[] } {
  const heads = wallHeads(project), cap = (cfg.portCapMs * cfg.portCapMs) / 2, raw = project.openings.map((o) => heads[o.wall] ?? 0);
  return { raw, capped: raw.map((x) => Math.min(cap, Math.max(-cap, x))) };
}
export const windCapped = (project: Project): boolean => { const h = windHeads(project); return project.openings.some((o, k) => o.openPercent > 0 && h.raw[k] !== h.capped[k]); };

export function nodesOf(project: Project, tC = project.env.indoorStartC): ZoneNode[] {
  return annexPlans(project).map(({ room, baseY }): ZoneNode => {
    const own = ventNet(room, 0, []), { capped } = windHeads(room), n = zcfg.strips;
    const windows = room.openings.flatMap((o, k) => (o.openPercent > 0 ? Array.from({ length: n }, (_, i) => ({ area: (openWidth(o) * o.height) / n, x: capped[k], y: o.sill + ((i + 0.5) / n) * o.height })) : []));
    return { t: [tC, tC], base: baseY, half: airVolume(room.room).heightM / 2, outs: [...own.leaks, ...windows] };
  });
}
const linksOf = (project: Project, nodes: ZoneNode[], supply: Supply[]): ZoneLinks[] => annexPlans(project).flatMap(({ annex }, z) => {
  const node = nodes[z], side = annex.place === 'side', holes = side ? 0 : holesOf(project).reduce((s, b) => s + (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]), 0);
  const open = side ? project.openings.filter((o) => isShared(project, o.wall) && o.openPercent > 0).map((o) => ({ area: openWidth(o) * o.height, y: o.sill + o.height / 2, gap: -1 })) : [{ area: holes, y: annex.place === 'above' ? project.room.height : 0, gap: -1 }];
  return node ? [{ node, links: [...open, ...supply.flatMap((s, gap) => (s.zone === z ? [{ area: s.area, y: 0, gap }] : []))] }] : [];
});

export function ventNet(project: Project, maxDoors: number, nodes = nodesOf(project)): VentNet {
  const walls = wallsOf(shapeToPoints(project.room.shape)), env = fullEnv(project.env), roof = ((env.windSpeed * env.windSpeed) / 2) * cfg.cpRoof, storey = isAbove(project) ? storeyM(project) : 0, // quvur ustki qavatdan ham o'tadi
     heads = windHeads(project), byWall = wallHeads(project);
  const supply = project.openings.flatMap((o, opening): Supply[] => {
    const wall = walls[o.wall], outside = o.gapFrom === 'outside', gap = (o.gapCm ?? 0) / 100;
    if (o.kind !== 'door' || !(gap > 0) || !wall) return [];
    const zone = isShared(project, o.wall) ? annexPlans(project).findIndex((q) => q.annex.place === 'side') : -1, node = nodes[zone];
    if (node) return [{ zone, opening, n: [wall.n[0], 0, wall.n[1]], get t() { return node.t[0]; }, outside: false, area: o.width * (1 - o.openPercent / 100) * gap, x: 0, level: 0 }];
    return [{ opening, n: [wall.n[0], 0, wall.n[1]], t: outside ? env.outdoorTempC : env.indoorStartC, outside, area: o.width * (1 - o.openPercent / 100) * gap, x: outside ? heads.raw[opening] : 0, level: outside ? 0 : cfg.neutralShare * project.room.height }];
  }).slice(0, maxDoors);
  const ducts = project.objects.flatMap((o, object): Duct[] => {
    if (o.kind === 'vent') {
      const d = o.size[0], attic = o.outlet !== 'roof', duct = attic ? cfg.atticM : (o.ductM ?? cfg.ductM), zeta = cfg.zetaEntry + cfg.zetaExit + cfg.zetaGrille + (cfg.lambda * duct) / d;
      const mouth = attic && o.mount === 'wall' ? project.room.height : o.pos[1] + (o.mount === 'wall' ? d / 2 : o.size[1]);
      return [{ a: (Math.PI * d * d) / 4 / Math.sqrt(zeta), rise: duct + mouth + storey, wind: attic ? 0 : roof, object, hood: false }];
    }
    if (!hasHood(o) || hoodOf(o) > 0) return [];
    return [{ a: (Math.PI * cfg.hoodDuctM ** 2) / 4 / Math.sqrt(cfg.zetaEntry + cfg.zetaExit + cfg.zetaGrille + cfg.zetaFilter), rise: project.room.height + cfg.atticM + storey, wind: 0, object, hood: true }];
  });
  const ports = project.openings.flatMap((o, k) => (o.openPercent > 0 && walls[o.wall] && !isShared(project, o.wall) ? [{ area: openWidth(o) * o.height, x: heads.capped[k], y: o.sill + o.height / 2 }] : []));
  const setpoints = project.heaters.filter((h) => h.on && h.kind !== 'ac' && h.thermostatC !== undefined).map((h) => h.thermostatC as number);
  return {
    supply, ducts, ports, leaks: leaksOf(project).leaks.map((l) => ({ area: l.area, x: byWall[l.wall] ?? 0, y: l.y })), tOut: env.outdoorTempC, tDesign: Math.max(env.indoorStartC, ...setpoints),
    hood: project.objects.reduce((s, o) => s + hoodOf(o), 0) / 3600, zones: linksOf(project, nodes, supply),
  };
}

export interface NetFlow { ducts: number[]; gaps: number[]; leaks: number[]; hood: number; links: number[][]; zoneP: number[] } // links: qo'shni xonadan bizga, har ulanish bo'yicha; zoneP: uning qatlamlar chegarasidagi bosimi
export interface Active { ducts?: boolean[]; gaps?: boolean[]; leaks?: boolean[] } // to'rda katagi bo'lmagan element tarmoqqa kirmaydi

// Har element: Q = c sign(x_tashqi - x) sqrt(2 |x_tashqi - x|), c = Cd A (tirqish, deraza) yoki A / sqrt(zeta) (quvur); sum Q = 0 dan x biseksiya bilan. Natija xonaga kirish musbat.
// want > 0 (vozduhavod, m3/s): sum Q = want; xona siyraklanishi hoodMaxPa dan oshmaydi, yetmasa sarf kamayadi (hood)
const sharp = (x: number) => Math.sign(x) * Math.sqrt(2 * Math.abs(x));
// Qo'shni xona: ichki bosimi shunday topiladiki, tashqaridan kirgan havo = bizga o'tgan havo; tail(x) = bizning pol sathidagi bosim x bo'lganda har ulanishdagi sarf; stack = xonamizdagi ustun bosimi, 3D hisobdagidek (beta)
export const slopeOf = (node: ZoneNode, tOut: number, layer: 0 | 1): number => air.g * air.beta * (node.t[layer] - tOut);
function zoneTail({ node, links }: ZoneLinks, tOut: number, stack: number, use: (gap: number) => boolean): { ends: number[]; flows(x: number): number[]; press(x: number): number } {
  const cd = lbm.portCd, rise = (y: number) => { const d = y - node.half; return slopeOf(node, tOut, d < 0 ? 0 : 1) * d; }; // chegaradagi bosimga nisbatan
  const outs = node.outs.map((o) => ({ c: cd * o.area, x: o.x - rise(o.y) })), ties = links.map((l) => ({ c: l.gap >= 0 && !use(l.gap) ? 0 : cd * l.area, shift: rise(l.y - node.base) - stack * l.y }));
  const live = outs.length > 0 && ties.some((t) => t.c > 0);
  const press = (x: number): number => {
    const own = ties.filter((t) => t.c > 0);
    if (!live) return own.length ? own.reduce((sum, t) => sum + x - t.shift, 0) / own.length : outs.length ? outs.reduce((sum, o) => sum + o.c * o.x, 0) / outs.reduce((sum, o) => sum + o.c, 0) : 0;
    const all = [...outs.map((o) => o.x), ...ties.map((t) => x - t.shift)];
    let lo = Math.min(...all), hi = Math.max(...all);
    for (let k = 0; k < zcfg.press.iterations; k++) { const p = (lo + hi) / 2, sum = outs.reduce((s, o) => s + o.c * sharp(o.x - p), 0) - ties.reduce((s, t) => s + t.c * sharp(p + t.shift - x), 0); if (sum > 0) lo = p; else hi = p; }
    return (lo + hi) / 2;
  };
  return { ends: live ? outs.flatMap((o) => ties.map((t) => o.x + t.shift)) : [], press, flows: (x) => { const p = live ? press(x) : 0; return ties.map((t) => (live ? t.c * sharp(p + t.shift - x) : 0)); } };
}

export function ventFlow(net: VentNet, tInC: number, want = net.hood, on: Active = {}): NetFlow {
  const stack = (air.g * (tInC - net.tOut)) / (net.tOut + air.kelvin), cd = lbm.portCd, use = (list: boolean[] | undefined, k: number) => list?.[k] !== false;
  const ducts = net.ducts.map((d, k) => ({ c: use(on.ducts, k) ? d.a : 0, x: d.wind - stack * d.rise })), gaps = net.supply.map((s, k) => ({ c: use(on.gaps, k) ? cd * s.area : 0, x: s.x - stack * s.level })), leaks = net.leaks.map((l, k) => ({ c: use(on.leaks, k) ? cd * l.area : 0, x: l.x - stack * l.y }));
  const tails = net.zones.map((z) => zoneTail(z, net.tOut, air.g * air.beta * (tInC - net.tOut), (k) => use(on.gaps, k)));
  gaps.forEach((g, k) => { if (net.supply[k].zone !== undefined) g.c = 0; }); // bu tirqishlar qo'shni xona tuguni orqali hisoblanadi
  const parts = [...ducts, ...gaps, ...leaks, ...net.ports.map((p) => ({ c: cd * p.area, x: p.x - stack * p.y }))].filter((p) => p.c > 0);
  const into = (p: { c: number; x: number }, x: number) => p.c * sharp(p.x - x), total = (x: number) => parts.reduce((sum, p) => sum + into(p, x), 0) + tails.reduce((sum, t) => sum + t.flows(x).reduce((a, b) => a + b, 0), 0), ends = [...parts.map((p) => p.x), ...tails.flatMap((t) => t.ends)];
  let lo = Math.min(...ends), hi = Math.max(...ends);
  if (want > 0) lo = Math.min(lo, 0) - cfg.hoodMaxPa / cfg.rho;
  if (!ends.length || !(hi > lo)) return { ducts: ducts.map(() => 0), gaps: gaps.map(() => 0), leaks: leaks.map(() => 0), hood: 0, links: net.zones.map((z) => z.links.map(() => 0)), zoneP: tails.map((t) => t.press(0)) };
  for (let k = 0; k < cfg.iterations; k++) { const mid = (lo + hi) / 2; if (total(mid) > want) lo = mid; else hi = mid; }
  const x = (lo + hi) / 2, links = tails.map((t) => t.flows(x)), of = (list: { c: number; x: number }[]) => list.map((p) => (p.c > 0 ? into(p, x) : 0));
  const through = of(gaps);
  net.zones.forEach((z, k) => z.links.forEach((l, i) => { if (l.gap >= 0) through[l.gap] = links[k][i]; }));
  return { ducts: of(ducts), gaps: through, leaks: of(leaks), hood: want > 0 ? Math.min(want, Math.max(0, total(x))) : 0, links, zoneP: tails.map((t) => t.press(x)) };
}

const outOf = (net: VentNet, flow: NetFlow, hood: boolean): number | null => (net.ducts.some((d) => d.hood === hood) ? -flow.ducts.reduce((s, q, k) => s + (net.ducts[k].hood === hood ? q : 0), 0) * 3600 : null);
// Izoh uchun, m3/soat: teshikdan chiqayotgan sarf (manfiy = teskari tortish; teshik bo'lmasa null), vozduhavod, tirqishlardan kirayotgan havo
export const ventM3h = (project: Project, tInC: number): number | null => { const net = ventNet(project, Infinity, nodesOf(project, tInC)); return outOf(net, ventFlow(net, tInC), false); };
export function airSummary(project: Project, tInC: number): { vent: number | null; passive: number | null; hood: { want: number; flow: number } | null; windows: number; walls: number } {
  const net = ventNet(project, Infinity, nodesOf(project, tInC)), flow = ventFlow(net, tInC), { leaks } = leaksOf(project), sum = (kind: 'window' | 'wall') => leaks.reduce((s, l, k) => s + (l.kind === kind ? Math.max(0, flow.leaks[k]) : 0), 0) * 3600;
  return { vent: outOf(net, flow, false), passive: outOf(net, flow, true), hood: net.hood ? { want: net.hood * 3600, flow: flow.hood * 3600 } : null, windows: sum('window'), walls: sum('wall') };
}
export const hoodM3h = (project: Project, tInC: number): { want: number; flow: number } | null => airSummary(project, tInC).hood;
