import editor from '../../../config/editor.json';
import physics from '../../../config/physics.json';
import type { AirStats, PersonAir, SceneObject } from '../../contracts';
import { t } from '../../i18n';
import { HelpTip } from '../controls/HelpTip';
import { useActions, useUiState } from '../hooks';
import { revealSection } from '../registry';

const { levels, outdoorPpm } = physics.airq;
const num = (v: number, digits = 0) => v.toFixed(digits).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, digits ? '' : ' ');
const age = (min: number) => (min < 90 ? t('air.minutes', { n: Math.round(min) }) : t('air.hours', { n: num(min / 60, 1) }));
const LUNGS = 'M12 3v8M12 8l-3 3M12 8l3 3M8.5 7C5 9 3 14 3 18.5c0 2 3.5 2 5 .5s1.5-3 1.5-6V8.5c0-1-.4-1.8-1-1.5zM15.5 7c3.5 2 5.5 7 5.5 11.5 0 2-3.5 2-5 .5s-1.5-3-1.5-6V8.5c0-1 .4-1.8 1-1.5z';

export function AirToggle({ compact }: { compact?: boolean }) {
  const on = useUiState((s) => s.display.air), { setDisplay } = useActions(), label = t(on ? 'air.hide' : 'air.show');
  return (
    <button type="button" className={compact ? 'icon-button air-toggle' : 'air-toggle comfort-wide'} aria-pressed={on} aria-label={label} title={label} onClick={() => { setDisplay({ air: !on }); if (!on) revealSection('layers', 'air'); }}>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={LUNGS} /></svg>
      {compact ? null : label}
    </button>
  );
}

function Row({ kind, share, detail, help }: { kind: 'co2' | 'stale' | 'dust'; share: number | null; detail: string; help: string }) {
  const bad = share !== null && share > 0;
  return (
    <div className={`comfort-row${bad ? ' comfort-bad' : ''}`}>
      <div className="comfort-text">
        <div className="comfort-title">{t(`air.${kind}`)} <HelpTip text={help} /></div>
        <div className="comfort-value">{share === null ? t('comfort.wait') : bad ? t('air.share', { share: share < 0.1 ? '< 0,1' : num(share, 1) }) : t('air.fine')}</div>
        {detail ? <div className="comfort-detail">{detail}</div> : null}
      </div>
    </div>
  );
}

export const poseName = (o: Pick<SceneObject, 'pose'>) => t(`person.${o.pose ?? 'stand'}`);
export function AirChip({ air }: { air: PersonAir | undefined }) {
  return <span className={`air-chip level-${air ? air.level : 'none'}`}>{t(air ? `air.level.${air.level}` : 'air.wait')}</span>;
}
export const breathText = (p: PersonAir) => t('air.breath', { co2: num(p.co2Ppm), o2: num(p.o2Pct, 1), age: age(p.ageMin) });

// Havo hamma joyda bir xil: "eng xavfli 10 %" ajralmaydi, tuman bo'sh qoladi
const even = (a: AirStats) => a.ageMaxMin - a.ageMeanMin < editor.air.evenMin && a.co2MaxPpm - a.co2MeanPpm < editor.air.evenPpm;
export function AirBody() {
  const a: AirStats | undefined = useUiState((s) => s.stats.air), started = useUiState((s) => s.stats.step > 0), slow = useUiState((s) => s.settings.timeScale === 'sec'), objects = useUiState((s) => s.project.objects);
  const { addObject, select, setTimeScale } = useActions(), people = objects.filter((o) => o.kind === 'person');
  return (
    <div className="comfort-panel">
      <p className="readout"><i className="air-key light" />{t('air.key1')} <i className="air-key deep" />{t('air.key2')}<br />{t('air.fogNote', { share: editor.air.topShare * 100 })}</p>
      {a && Math.max(a.co2Pct, a.stalePct, a.dustPct) > 0 && even(a) ? <p className="readout">{t('air.even')}</p> : null}
      {started ? null : <p className="readout">{t('air.start')}</p>}
      {slow ? <button type="button" className="air-pace" onClick={() => setTimeScale('hour')}>{t('air.pace')}</button> : null}
      <Row kind="co2" share={a && people.length ? a.co2Pct : null} help={t('help.air.co2', { limit: num(levels.co2Ppm[0]), limit2: num(levels.co2Ppm[1]), out: outdoorPpm })}
        detail={!people.length ? t('air.nobody') : a ? t('air.co2Detail', { max: num(a.co2MaxPpm), mean: num(a.co2MeanPpm), limit: num(levels.co2Ppm[0]), o2: num(a.o2MinPct, 1) }) : ''} />
      <Row kind="stale" share={a ? a.stalePct : null} help={t('help.air.stale', { limit: levels.ageMin[0] / 60, limit2: levels.ageMin[1] / 60 })}
        detail={a ? t('air.staleDetail', { max: age(a.ageMaxMin), mean: age(a.ageMeanMin), limit: age(levels.ageMin[0]) }) : ''} />
      <Row kind="dust" share={a ? a.dustPct : null} help={t('help.air.dust', { limit: num(levels.pm25[0], 1), limit2: levels.pm25[1] })}
        detail={a ? t('air.dustDetail', { max: num(a.dustMax), limit: num(levels.pm25[0], 1) }) : ''} />
      {people.map((o, n) => {
        const air = a?.people.find((p) => p.id === o.id);
        return (
          <button key={o.id} type="button" className="air-person" onClick={() => select({ type: 'object', id: o.id })}>
            <b>{t('air.person', { n: n + 1, pose: poseName(o).toLowerCase() })}</b><AirChip air={air} />
            {air ? <span className="comfort-detail">{breathText(air)}</span> : null}
          </button>
        );
      })}
      <button type="button" className="air-pace" onClick={() => addObject('person', 'person-stand')}>{t('air.addPerson')}</button>
    </div>
  );
}
