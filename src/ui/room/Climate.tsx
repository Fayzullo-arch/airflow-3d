import editor from '../../../config/editor.json';
import { HEATER_GROUP, LIMITS, type Heater, type HeaterGroup } from '../../contracts';
import { dec, t } from '../../i18n';
import { Ends, Tube } from '../dock/parts';
import { clampTo, useDraft } from '../env/dial';
import { useActions, useUiState } from '../hooks';

const RANGE = LIMITS.thermostatC, STEP = editor.roomDock.climateStep, [LO, HI] = RANGE;
const POWER = 'M12 3v8M7 6.2a7.5 7.5 0 1 0 10 0', ADD = 'M12 5v14M5 12h14';
const ART = {
  heating: { body: 'M4 13h16v7H4zM8 13v7M12 13v7M16 13v7M6 20v2M18 20v2', waves: 'M7 10.5q-1.8-1.7 0-3.4t0-3.4M12 10.5q-1.8-1.7 0-3.4t0-3.4M17 10.5q-1.8-1.7 0-3.4t0-3.4' },
  cooling: { body: 'M3 3h18v7H3zM6 7h12', waves: 'M7 13.5q1.8 1.7 0 3.4t0 3.4M12 13.5q1.8 1.7 0 3.4t0 3.4M17 13.5q1.8 1.7 0 3.4t0 3.4' },
} as const;
const icon = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const inGroup = (list: Heater[], group: HeaterGroup) => list.filter((h) => HEATER_GROUP[h.kind] === group);

// Common temperature of the group: a device without a thermostat always runs at full power, the slider stands at the end
export function setpointOf(list: Heater[], group: HeaterGroup): { c: number; full: boolean; mixed: boolean } {
  const set = list.flatMap((h) => (h.thermostatC === undefined ? [] : [h.thermostatC]));
  if (!set.length) return { c: group === 'heating' ? HI : LO, full: true, mixed: false };
  return { c: Math.round((set.reduce((s, v) => s + v, 0) / set.length) * 10) / 10, full: false, mixed: set.length < list.length || set.some((v) => v !== set[0]) };
}

export function Climate({ group, onHint }: { group: HeaterGroup; onHint(text: string): void }) {
  const heaters = useUiState((s) => s.project.heaters), roomC = useUiState((s) => Math.round(s.stats.meanTempC * 10) / 10), actions = useActions();
  const list = inGroup(heaters, group), other = inGroup(heaters, group === 'heating' ? 'cooling' : 'heating'), on = list.some((h) => h.on), { c, full, mixed } = setpointOf(list, group);
  const commit = (thermostatC: number) => {
    const rival = setpointOf(other, group === 'heating' ? 'cooling' : 'heating');
    if (other.some((h) => h.on) && !rival.full && (group === 'heating' ? thermostatC > rival.c : thermostatC < rival.c)) onHint(t('climate.fight'));
    actions.updateHeaters(group, on ? { thermostatC } : { thermostatC, on: true });
  };
  const draft = useDraft(c, commit), held = draft.value !== c, busy = on && (full || (group === 'heating' ? roomC < c : roomC > c)), label = t(`climate.${group}.set`), shown = full && !held ? t('climate.full') : `${mixed && !held ? '~' : ''}${dec(draft.value)}`, title = t(`climate.${group}`);
  if (!list.length) {
    return (
      <section className={`env-gauge room-station room-climate ${group}`} aria-label={title}>
        <header><span className="room-title">{icon(ART[group].body)}<b>{title}</b></span></header>
        <button type="button" className="room-add" onClick={() => { actions.addHeater(group === 'heating' ? 'radiator' : 'ac'); actions.select({ type: 'room' }); }}>{icon(ADD)}<span>{t(`climate.${group}.add`)}</span></button>
      </section>
    );
  }
  const power = t(`climate.${group}.${on ? 'off' : 'on'}`), now = t('climate.now', { c: dec(roomC, 1) });
  return (
    <section className={`env-gauge room-station room-climate ${group}${on ? '' : ' off'}${busy ? ' busy' : ''}`} aria-label={title}>
      <header><button type="button" className="room-title" aria-pressed={on} aria-label={power} title={power} onClick={() => actions.updateHeaters(group, { on: !on })}>{icon(POWER)}<b>{title}</b></button></header>
      <div className="room-row" title={full ? t('climate.fullNote') : undefined}>
        <Tube label={label} text={full && !held ? t('climate.fullNote') : `${shown} °C, ${now}`} now={draft.value} range={RANGE} share={(draft.value - LO) / (HI - LO)} mark={(roomC - LO) / (HI - LO)} onShare={(v) => draft.set(Math.round((LO + v * (HI - LO)) / STEP) * STEP)} onStep={(d) => draft.set(clampTo(draft.value + d * STEP, RANGE))} onDone={draft.flush} />
        <Ends label={label} shown={shown} value={full || mixed ? NaN : c} unit="°C" range={RANGE} step={STEP} onCommit={commit} onHint={onHint}
          top={<svg className="room-device" viewBox="0 0 24 24" aria-hidden="true"><path d={ART[group].body} /><path className="waves" d={ART[group].waves} /></svg>}
          bottom={<small className="room-now" title={t('climate.nowNote')}>{now}</small>} />
      </div>
    </section>
  );
}
