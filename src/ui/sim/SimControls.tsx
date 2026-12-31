import type { Quality, TimeScale } from '../../contracts';
import { dec, t } from '../../i18n';
import { HelpTip } from '../controls/HelpTip';
import { useActions, useUiState } from '../hooks';

const SCALES: TimeScale[] = ['sec', 'hour', 'day', 'week'];
const QUALITIES: Quality[] = ['low', 'medium', 'high', 'ultra'];

export function TimeSlider({ id }: { id: string }) {
  const scale = useUiState((s) => s.settings.timeScale), { setTimeScale } = useActions();
  return (
    <>
      <input
        id={id} className="time-scale" type="range" min={0} max={SCALES.length - 1} step={1} value={SCALES.indexOf(scale)} list={`${id}-marks`}
        aria-label={t('sim.timeScale')} aria-valuetext={t(`timeScale.${scale}`)} onChange={(e) => setTimeScale(SCALES[Number(e.target.value)])}
      />
      <datalist id={`${id}-marks`}>{SCALES.map((s, k) => <option key={s} value={k} />)}</datalist>
      <strong className="time-scale-value">{t(`timeScale.${scale}`)}</strong>
    </>
  );
}

export function SimControls() {
  const scale = useUiState((s) => s.settings.timeScale);
  const factor = useUiState((s) => s.stats.realtimeFactor);
  const quality = useUiState((s) => s.settings.quality);
  const auto = useUiState((s) => s.settings.autoQuality);
  const eco = useUiState((s) => s.settings.eco);
  const actions = useActions();
  return (
    <>
      <div className="group">
        <label htmlFor="time-scale">{t('sim.timeScale')}</label>
        <TimeSlider id="time-scale" />
        <HelpTip text={t('help.sim.timeScale')} />
        <span className="readout" aria-live="off">{t(scale === 'sec' ? 'sim.realtime' : 'sim.forecast', { x: dec(factor, factor < 10 ? 1 : 0) })}</span>
      </div>
      <div className="group">
        <label htmlFor="quality">{t('status.quality')}</label>
        <select id="quality" value={auto ? 'auto' : quality} onChange={(e) => {
          const next = e.target.value;
          actions.setAutoQuality(next === 'auto');
          if (next !== 'auto') actions.setQuality(next as Quality);
        }}>
          <option value="auto">{t('quality.auto', { q: t(`quality.${quality}`) })}</option>
          {QUALITIES.map((q) => <option key={q} value={q}>{t(`quality.${q}`)}</option>)}
        </select>
        <HelpTip text={t('help.sim.quality')} />
        <label className="check">
          <input type="checkbox" checked={eco} onChange={(e) => actions.setEco(e.target.checked)} />
          {t('sim.eco')}
        </label>
        <HelpTip text={t('help.sim.eco')} />
      </div>
    </>
  );
}
