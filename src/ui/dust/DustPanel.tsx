import { LIMITS } from '../../contracts';
import { t } from '../../i18n';
import { CheckField } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';

export function DustPanel() {
  const env = useUiState((s) => s.project.env);
  const mean = useUiState((s) => s.stats.meanPm25);
  const breath = useUiState((s) => s.stats.breathZonePm25);
  const settle = useUiState((s) => s.stats.settleRateMgM2h);
  const { setEnv } = useActions();
  const source = env.indoorSource;
  return (
    <div className="inspector">
      <CheckField label={t('dust.source')} checked={source.on} onChange={(on) => setEnv({ indoorSource: { ...source, on } })} />
      {source.on ? (
        <NumberField label={t('dust.sourcePower')} help={t('help.dust.source')} value={source.mgPerH} range={LIMITS.indoorSourceMgH} step={1} unit={t('unit.mgh')} onChange={(mgPerH) => setEnv({ indoorSource: { ...source, mgPerH } })} />
      ) : null}
      <dl className="statcard" aria-live="off">
        <dt>{t('dust.mean')}</dt><dd>{mean.toFixed(1)} {t('unit.ugm3')}</dd>
        <dt>{t('dust.breath')}</dt><dd>{breath.toFixed(1)} {t('unit.ugm3')}</dd>
        <dt>{t('dust.settle')}</dt><dd>{settle.toFixed(3)} {t('unit.mgm2h')}</dd>
      </dl>
    </div>
  );
}
