import editor from '../../../config/editor.json';
import physics from '../../../config/physics.json';
import type { HiddenDraft, LeakDraft, Project, ReportView, RoomRating, RoomReport, StayAfter, StayCause, StayPlace } from '../../contracts';
import { num, t } from '../../i18n';

const cfg = physics.stay, airq = physics.airq;
export const VIEWS: ReportView[] = ['best', 'worst', 'draft'];

export function hoursText(h: number): string {
  if (h >= cfg.capH) return t('sum.allDay');
  return h < 1 ? t('air.minutes', { n: Math.max(5, Math.round(h * 12) * 5) }) : t('air.hours', { n: num(h, h < 3 ? 1 : 0) });
}
export const poseText = (p: StayPlace): string => t(`sum.pose.${p.pose}`);
export function whereText(p: StayPlace, project: Project): string {
  if (p.person) { const n = project.objects.filter((o) => o.kind === 'person').findIndex((o) => o.id === p.person) + 1; return t('sum.person', { n }); }
  const host = project.objects.find((o) => o.id === p.host);
  return host ? t(`object.${host.kind}`) : t(p.pose === 'sleep' ? 'sum.freeBed' : 'sum.free');
}
export const factsText = (p: StayPlace): string => t('sum.facts', { temp: num(p.tempC, 1), speed: num(p.speed, 2), draft: num(p.draftPct), co2: num(p.co2Ppm) });
export const causeText = (cause: StayCause): string => t(`sum.cause.${cause}`);
export const firstText = (p: StayPlace): string | null => (p.safeH < cfg.capH ? t('sum.first', { cause: causeText(p.cause) }) : null);
const grade = (share: number): number => (share < 0.5 ? 0 : share < 1 ? 1 : share < 2 ? 2 : 3);
export const afterText = (a: StayAfter): string => { const g = grade(a.share); return g === 0 ? t('sum.fine') : t(`sum.${a.cause}.${g}`); };
export const afterTone = (a: StayAfter): number => grade(a.share);

const nameOf = (id: string | undefined, project: Project): string => {
  const device = project.heaters.find((h) => h.id === id), object = project.objects.find((o) => o.id === id);
  return device ? t(`heater.${device.kind}`) : object ? t(`object.${object.kind}`) : t('sum.source.device');
};
export const sourceText = (d: HiddenDraft, project: Project): string => (d.source === 'fan' ? nameOf(d.sourceId, project) : t(`sum.source.${d.source}`));
export const hiddenText = (d: HiddenDraft, project: Project): string => t('sum.hidden', { part: t(`sum.part.${d.part}`), draft: num(d.draftPct), speed: num(d.speed, 2), temp: num(d.tempC, 1), area: num(d.areaM2, 1), source: sourceText(d, project) });
export const leakText = (d: LeakDraft): string => t('sum.leak', { kind: t(`sum.leak.${d.kind}`), flow: num(d.flowM3h, d.flowM3h < 10 ? 1 : 0), temp: num(d.tempC) });

// Conclusion: what to do, the most important first
export function adviceTexts(r: RoomReport, project: Project): string[] {
  const out: string[] = [], [free] = r.best, causes = new Set([...r.worst, ...r.people].filter((p) => p.safeH < editor.report.harmH).map((p) => p.cause)), early = (c: StayCause) => Math.min(...[...r.best, ...r.worst, ...r.people].filter((p) => p.cause === c).map((p) => p.safeH));
  if (free) out.push(t('sum.say.best', { list: r.best.map((p) => `${poseText(p).toLowerCase()}: ${whereText(p, project).toLowerCase()} (${hoursText(p.safeH)})`).join('; ') }));
  if (r.co2After8h > airq.levels.co2Ppm[0]) out.push(t('sum.say.co2', { ppm: num(r.co2After8h), ach: num(r.ach, 2), every: hoursText(Math.max(0.5, r.airLimitH)) }));
  if (causes.has('cold')) out.push(t('sum.say.cold', { time: hoursText(early('cold')) }));
  if (causes.has('heat')) out.push(t('sum.say.heat', { time: hoursText(early('heat')) }));
  if (causes.has('draft')) out.push(t('sum.say.draft'));
  if (causes.has('dust')) out.push(t('sum.say.dust', { pm: num(Math.max(...r.worst.map((p) => p.pm25))) }));
  if (r.hidden.length) out.push(t('sum.say.hidden', { n: r.hidden.length, sources: [...new Set(r.hidden.map((d) => sourceText(d, project).toLowerCase()))].join(', ') }));
  if (r.leaks.length) out.push(t('sum.say.leaks', { flow: num(r.leaks.reduce((s, d) => s + d.flowM3h, 0)) }));
  if (out.length === 1) out.push(t('sum.say.good'));
  return out;
}
// A line above the list when it is empty or harmless
export function listNote(view: 'best' | 'worst', r: RoomReport): string | null {
  if (!r.best.length) return t('sum.none.best');
  if (view === 'best') return null;
  return !r.worst.length ? t('sum.same') : r.worst.every((p) => p.safeH >= editor.report.harmH) ? t('sum.none.worst') : null;
}
export const footText = (r: RoomReport): string => [t('sum.foot', { min: num(r.simTimeS / 60), ach: num(r.ach, 2) }), ...(r.simTimeS < editor.report.earlyS ? [t('sum.early')] : [])].join(' ');

// Rating out of 10 points: one row for each of the three values, the word for the points and what to improve first
export const RATES = ['energy', 'air', 'dust'] as const;
export const pointsText = (pct: number): string => num(pct / 10, 1);
export const rateLevel = (pct: number): number => editor.report.rating.levels.filter((l) => Math.round(pct) / 10 >= l).length;
export const rateColor = (pct: number): string => editor.report.rating.tones[rateLevel(pct)];
export const rateWord = (pct: number): string => t(`sum.rate.level.${rateLevel(pct)}`);
export function rateNote(kind: (typeof RATES)[number], { energy, air, dust }: RoomRating): string {
  if (kind === 'energy') return `${energy.lossRatio < 1.05 ? t('sum.rate.lossGood') : t('sum.rate.loss', { ratio: num(energy.lossRatio, 1) })} ${t('sum.rate.reach', { pct: num(energy.reachPct) })}`;
  if (kind === 'air') return t('sum.rate.fresh', { ach: num(air.ach, 2), need: num(air.needAch, 2), pct: num(air.movingPct) });
  return t('sum.rate.leaves', { pct: num(dust.leavesPct), pm: num(dust.pm25), limit: num(cfg.pmDay) });
}
export function rateTip(r: RoomRating): string | null {
  const weak = RATES.reduce((a, b) => (r[b].pct < r[a].pct ? b : a));
  return rateLevel(r[weak].pct) >= 3 ? null : t(`sum.rate.tip.${weak}`);
}
