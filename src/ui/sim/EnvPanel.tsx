import { useEffect, useState } from 'react';
import editor from '../../../config/editor.json';
import { LIMITS, type Environment } from '../../contracts';
import { dec, t } from '../../i18n';
import { Card, InspectorFrame, SelectField } from '../controls/fields';
import { HelpTip } from '../controls/HelpTip';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';

const PRESETS = [
  { key: 'good', pm25: 10, pm10: 20 },
  { key: 'moderate', pm25: 35, pm10: 60 },
  { key: 'bad', pm25: 100, pm10: 180 },
  { key: 'hazard', pm25: 250, pm10: 400 },
] as const;
const MONTHS = Array.from({ length: 12 }, (_, k) => k + 1), COMPASS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
const side = (deg: number) => t(`compass.${COMPASS[Math.round(deg / 45) % COMPASS.length]}`);
const clock = (hour: number) => `${String(Math.floor(hour) % 24).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}`;

function HourSlider({ value, onCommit }: { value: number; onCommit(hour: number): void }) {
  const [hour, setHour] = useState(value);
  useEffect(() => setHour(value), [value]);
  const commit = () => { if (hour !== value) onCommit(hour); };
  return (
    <div className="field">
      <div className="layer-row">
        <label htmlFor="env-hour">{t('env.hour', { time: clock(hour), part: t(hour >= 6 && hour < 18 ? 'env.day' : 'env.night') })}</label>
        <HelpTip text={t('help.env.hour')} />
      </div>
      <input id="env-hour" type="range" min={LIMITS.hour[0]} max={LIMITS.hour[1]} step={0.25} value={hour} onChange={(e) => setHour(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </div>
  );
}

export function EnvInspector() {
  const stored = useUiState((s) => s.project.env), ach = useUiState((s) => s.stats.ach), { setEnv } = useActions();
  const env: Required<Environment> = { ...(editor.env as Required<Environment>), ...stored }, deg = { range: LIMITS.compassDeg, step: 15, unit: '°' };
  return (
    <InspectorFrame title={t('panel.env')}>
      <Card id="env-sun" title={t('env.card.sun')} icon="sun">
        <HourSlider value={env.hour} onCommit={(hour) => setEnv({ hour })} />
        <SelectField label={t('env.month')} value={env.month} options={MONTHS.map((m) => ({ value: m, label: t(`month.${m}`) }))} onChange={(month) => setEnv({ month })} />
        <NumberField label={t('env.cloud')} help={t('help.env.cloud')} value={env.cloud} range={LIMITS.percent} step={10} unit="%" onChange={(cloud) => setEnv({ cloud })} />
        <NumberField label={t('env.north', { side: side(env.northDeg) })} help={t('help.env.north')} value={env.northDeg} {...deg} onChange={(northDeg) => setEnv({ northDeg })} />
        <NumberField label={t('env.latitude')} help={t('help.env.latitude')} value={env.latitudeDeg} range={LIMITS.latitudeDeg} step={1} unit="°" onChange={(latitudeDeg) => setEnv({ latitudeDeg })} />
      </Card>
      <Card id="env-temp" title={t('env.card.temp')} icon="thermo">
        <NumberField label={t('env.outdoor')} help={t('help.env.outdoor')} value={env.outdoorTempC} range={LIMITS.outdoorTempC} step={Number.isInteger(env.outdoorTempC) ? 1 : editor.envDock.typeStep.temp} unit={t('unit.c')} onChange={(outdoorTempC) => setEnv({ outdoorTempC })} />
        <NumberField label={t('env.indoorStart')} help={t('help.env.indoorStart')} value={env.indoorStartC} range={LIMITS.indoorStartC} step={1} unit={t('unit.c')} onChange={(indoorStartC) => setEnv({ indoorStartC })} />
      </Card>
      <Card id="env-wind" title={t('env.card.wind')} icon="wind">
        <NumberField label={t('env.wind')} help={t('help.env.wind')} value={env.windSpeed} range={LIMITS.windSpeed} step={0.5} unit={t('unit.ms')} onChange={(windSpeed) => setEnv({ windSpeed })} />
        <NumberField label={t('env.windDir', { side: side(env.windDirDeg) })} help={t('help.env.windDir')} value={env.windDirDeg} {...deg} onChange={(windDirDeg) => setEnv({ windDirDeg })} />
        <p className="readout" aria-live="off">{t('env.achNow', { ach: dec(ach, 2) })}</p>
      </Card>
      <Card id="env-dust" title={t('env.card.dust')} icon="dust">
        <div className="presets" role="group" aria-label={t('dust.presets')}>
          {PRESETS.map((p) => (
            <button key={p.key} type="button" className={env.pm25 === p.pm25 && env.pm10 === p.pm10 ? 'active' : ''} onClick={() => setEnv({ pm25: p.pm25, pm10: p.pm10 })}>
              {t(`dust.preset.${p.key}`)}
            </button>
          ))}
        </div>
        <NumberField label={t('dust.pm25')} help={t('help.dust.outdoor')} value={env.pm25} range={LIMITS.pm} step={1} unit={t('unit.ugm3')} onChange={(pm25) => setEnv({ pm25 })} />
        <NumberField label={t('dust.pm10')} help={t('help.dust.pm10')} value={env.pm10} range={LIMITS.pm} step={1} unit={t('unit.ugm3')} onChange={(pm10) => setEnv({ pm10 })} />
      </Card>
    </InspectorFrame>
  );
}
