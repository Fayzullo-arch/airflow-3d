import type { Project } from '../../contracts';
import { dec, t } from '../../i18n';
import { fullEnv } from '../../solar/sun';
import { airSummary } from './vent';

export function ventText(project: Project, meanTempC: number): string | null {
  const { vent, passive, hood, windows, walls } = airSummary(project, meanTempC), rows: string[] = [], dT = (meanTempC - project.env.outdoorTempC).toFixed(0);
  if (vent !== null) rows.push(t(vent >= 0.5 ? 'vent.flowNote' : vent <= -0.5 ? 'vent.flowReverse' : 'vent.flowNone', { flow: Math.abs(vent).toFixed(0), wind: dec(fullEnv(project.env).windSpeed, 1), dT }));
  if (hood) rows.push(t(hood.flow < 0.5 ? 'hood.none' : hood.flow < hood.want - 1 ? 'hood.weak' : 'hood.note', { flow: hood.flow.toFixed(0), want: hood.want.toFixed(0) }));
  if (passive !== null && Math.abs(passive) >= 0.5) rows.push(t(passive > 0 ? 'hood.draught' : 'hood.back', { flow: Math.abs(passive).toFixed(0) }));
  if (windows + walls >= 0.5) rows.push(t(meanTempC >= project.env.outdoorTempC ? 'leak.cold' : 'leak.warm', { flow: (windows + walls).toFixed(0), windows: windows.toFixed(0), walls: walls.toFixed(0) }));
  return rows.length ? rows.join('\n') : null;
}
