import { useRef, type CSSProperties } from 'react';
import editor from '../../../config/editor.json';
import { LIMITS, type Environment } from '../../contracts';
import { dec, t } from '../../i18n';
import { Ends, Entry, Grip, Tube } from '../dock/parts';
import { clampTo, dustPatch, dustToSlider, hourToDeg, parseClock, pointToCompass, pointToHour, seasonOf, shareToTemp, sliderToDust, tempShare, useDraft, useSpin, useTurn, type EnvValues } from './dial';

const cfg = editor.envDock, spinOf = cfg.rotor;
const COMPASS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const, SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
const RAYS = Array.from({ length: 8 }, (_, k) => k * 45), STARS = [[-34, -30, 1.4], [-14, -42, 1], [16, -36, 1.5], [36, -20, 1], [-42, -10, 1], [4, -20, 1.1]];
const GRAINS = Array.from({ length: cfg.grains }, (_, order) => {
  const k = (order * cfg.grainStride) % cfg.grains;
  const r = 43 * Math.sqrt((k + 0.5) / cfg.grains), a = k * 2.39996;
  return [r * Math.cos(a), r * Math.sin(a), 1.2 + (k % 4) * 0.6];
});
const SEASON_PATH = {
  winter: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  spring: 'M12 21v-9M12 13c-5 0-7-3-7-7 5 0 7 3 7 7zM12 15c0-4 2-6 7-6 0 4-2 6-7 6z',
  summer: 'M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z',
  autumn: 'M5 19C4 10 10 5 20 4c0 10-5 16-13 14M4 21 14 10',
} as const;
const CLOUD = 'M-13 7h25a7 7 0 0 0 1-14 10 10 0 0 0-19-2A8 8 0 0 0-13 7z';
const vars = (v: Record<string, string | number>) => v as CSSProperties;
const clock = (hour: number) => `${String(Math.floor(hour) % 24).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}`;

export interface GaugeProps { env: EnvValues; play: boolean; onChange(patch: Partial<Environment>): void; onHint(text: string): void }
export function TempGauge({ env, play, onChange, onHint }: GaugeProps) {
  const temp = useDraft(env.outdoorTempC, (outdoorTempC) => onChange({ outdoorTempC })), c = temp.value;
  const sun = useRef<SVGSVGElement>(null), snow = useRef<SVGSVGElement>(null), heat = clampTo((c - 10) / 30, [0, 1]), frost = clampTo((12 - c) / 35, [0, 1]);
  useSpin(sun, cfg.sunRps * heat, play);
  useSpin(snow, cfg.snowRps * frost, play);
  const shown = `${c > 0 ? '+' : ''}${dec(Number(c.toFixed(1)))}`, tap = (by: number) => onChange({ outdoorTempC: clampTo(env.outdoorTempC + by, LIMITS.outdoorTempC) });
  return (
    <div className="env-gauge env-temp" style={vars({ '--heat': heat, '--frost': frost })}>
      <Tube label={t('env.outdoor')} text={`${shown} °C`} now={c} range={LIMITS.outdoorTempC} share={tempShare(c)} onShare={(share) => temp.set(shareToTemp(share))} onStep={(dir) => temp.set(clampTo(c + dir, LIMITS.outdoorTempC))} onDone={temp.flush} />
      <Ends onHint={onHint} label={t('env.outdoor')} shown={shown} value={env.outdoorTempC} unit="°C" range={LIMITS.outdoorTempC} step={cfg.typeStep.temp} onCommit={(outdoorTempC) => onChange({ outdoorTempC })}
        top={<button type="button" className="env-sticker env-sun" aria-label={t('envDock.warmer')} title={t('envDock.warmer')} onClick={() => tap(cfg.tempTap)}>
          <svg ref={sun} viewBox="-20 -20 40 40" aria-hidden="true"><circle r="9" />{RAYS.map((a) => <path key={a} d="M0-12.5V-17" transform={`rotate(${a})`} />)}</svg>
        </button>}
        bottom={<button type="button" className="env-sticker env-snow" aria-label={t('envDock.colder')} title={t('envDock.colder')} onClick={() => tap(-cfg.tempTap)}>
          <svg ref={snow} viewBox="-20 -20 40 40" aria-hidden="true">{[0, 60, 120].map((a) => <path key={a} d="M0-16V16M-4-13 0-9l4-4M-4 13 0 9l4 4" transform={`rotate(${a})`} />)}</svg>
        </button>} />
    </div>
  );
}

export function DayGauge({ env, onChange, onHint }: GaugeProps) {
  const hour = useDraft(env.hour, (next) => onChange({ hour: next })), cloud = useDraft(env.cloud, (next) => onChange({ cloud: next }));
  const turn = useTurn(hourToDeg(hour.value)), high = Math.cos((turn * Math.PI) / 180), day = high > 0, season = seasonOf(env.month);
  const part = t(hour.value >= 6 && hour.value < 18 ? 'env.day' : 'env.night'), sky = LIMITS.percent[1];
  return (
    <div className="env-gauge env-day" style={vars({ '--light': clampTo(high * 2.5 + 0.35, [0, 1]), '--dusk': clampTo(1 - Math.abs(high) * 3.5, [0, 1]), '--cloud': cloud.value / 100 })}>
      <div className="env-day-dial">
        <Grip className="env-dial" label={t('envDock.hour')} text={`${clock(hour.value)}, ${part}`} now={hour.value} range={LIMITS.hour} onMove={(x, y) => hour.set(pointToHour(x, y))} onStep={(dir) => hour.set((hour.value + dir * 0.5 + 24) % 24)} onDone={hour.flush}>
          <svg viewBox="-64 -64 128 128" aria-hidden="true">
            <path className="env-sky" d="M-60 0a60 60 0 0 1 120 0z" />
            <g className="env-stars">{STARS.map(([x, y, r]) => <circle key={`${x}`} cx={x} cy={y} r={r} />)}</g>
            <path className={env.outdoorTempC < 0 ? 'env-ground snowy' : 'env-ground'} d="M-60 0a60 60 0 0 0 120 0z" />
            <circle className="env-orbit" r="47" />
            <g className="env-arm" style={{ transform: `rotate(${turn}deg)` }}><g transform="translate(0 -47)">
              <circle className={day ? 'env-orb' : 'env-orb moon'} r="10" />
              <g className="env-crater" style={{ opacity: day ? 0 : 1 }}><circle cx="-3" cy="-2" r="2.4" /><circle cx="4" cy="3" r="1.7" /></g>
            </g></g>
            <path className="env-house" d="M-17 10V-7L0-20 17-7V10z" /><rect className="env-window" x="-5" y="-5" width="10" height="9" rx="1" />
            <g className="env-clouds"><path d={CLOUD} transform="translate(-27 -27)" /><path d={CLOUD} transform="translate(26 -32) scale(.8)" /><path className="env-heavy" d={CLOUD} transform="translate(2 -41) scale(1.15)" /></g>
          </svg>
        </Grip>
        <Entry className="env-clock" onHint={onHint} label={t('envDock.hour')} shown={clock(hour.value)} value={env.hour} limits={['00:00', '23:59']} wrong={t('envDock.notClock')} parse={parseClock} onCommit={(next) => onChange({ hour: next })} />
      </div>
      <Tube label={t('env.cloud')} text={`${Math.round(cloud.value)} %`} now={cloud.value} range={LIMITS.percent} share={cloud.value / sky} onShare={(share) => cloud.set(Math.round((share * sky) / cfg.cloudStep) * cfg.cloudStep)} onStep={(dir) => cloud.set(clampTo(cloud.value + dir * cfg.cloudStep, LIMITS.percent))} onDone={cloud.flush} />
      <Ends onHint={onHint} label={t('env.cloud')} shown={String(Math.round(cloud.value))} value={env.cloud} unit="%" range={LIMITS.percent} step={cfg.typeStep.cloud} onCommit={(next) => onChange({ cloud: next })} top={<svg viewBox="-24 -24 48 48" aria-hidden="true"><path d={CLOUD} transform="scale(1.2)" /></svg>} bottom={<svg viewBox="0 0 24 24" aria-hidden="true"><path d={SEASON_PATH.summer} /></svg>} />
      <div className="env-seasons" role="group" aria-label={t('envDock.season')}>
        {SEASONS.map((name, k) => (
          <button key={name} type="button" className={`env-season ${name}`} aria-pressed={season === k} aria-label={t(`season.${name}`)} title={t(`season.${name}`)} onClick={() => onChange({ month: cfg.seasonMonth[k] })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={SEASON_PATH[name]} /></svg>
          </button>
        ))}
      </div>
    </div>
  );
}

export function WindGauge({ env, play, onChange, onHint }: GaugeProps) {
  const speed = useDraft(env.windSpeed, (windSpeed) => onChange({ windSpeed })), dir = useDraft(env.windDirDeg, (windDirDeg) => onChange({ windDirDeg }));
  const rotor = useRef<SVGSVGElement>(null), turn = useTurn(dir.value), side = t(`compass.${COMPASS[Math.round(dir.value / 45) % 8]}`), text = `${dec(speed.value, 1)} ${t('unit.ms')}`, top = LIMITS.windSpeed[1];
  useSpin(rotor, Math.min(spinOf.maxRps, speed.value * spinOf.rpsPerMs), play);
  return (
    <div className="env-gauge env-wind" style={vars({ '--gust': clampTo(speed.value / top, [0, 1]) })}>
      <Grip className="env-dial" label={t('envDock.windDir')} text={t('env.windDir', { side })} now={dir.value} range={LIMITS.compassDeg} onMove={(x, y) => dir.set(pointToCompass(x, y))} onStep={(d) => dir.set((dir.value + d * cfg.dirStep + 360) % 360)} onDone={dir.flush}>
        <svg viewBox="-64 -64 128 128" aria-hidden="true">
          <circle className="env-ring" r="54" />
          {RAYS.map((a) => <path key={a} className={a === 0 ? 'env-tick north' : 'env-tick'} d={a % 90 ? 'M0-50v-6' : 'M0-48v-10'} transform={`rotate(${a})`} />)}
          <g className="env-arm" style={{ transform: `rotate(${turn}deg)` }}><path className="env-arrow" d="M0-34-11-59Q0-64 11-59z" /><path className="env-gusts" d="M-9-28V22M0-24V34M9-28V22" /></g>
        </svg>
        <svg ref={rotor} className="env-rotor" viewBox="-64 -64 128 128" aria-hidden="true">{[0, 120, 240].map((a) => <path key={a} d="M0 0C-8-8-7-22 0-32 5-22 5-9 0 0z" transform={`rotate(${a})`} />)}<circle r="4" /></svg>
      </Grip>
      <Tube label={t('env.wind')} text={text} now={speed.value} range={LIMITS.windSpeed} share={speed.value / top} onShare={(share) => speed.set(Math.round((share * top) / cfg.windStep) * cfg.windStep)} onStep={(d) => speed.set(clampTo(speed.value + d * cfg.windStep, LIMITS.windSpeed))} onDone={speed.flush} />
      <Ends onHint={onHint} label={t('env.wind')} shown={dec(speed.value, 1)} value={env.windSpeed} unit={t('unit.ms')} range={LIMITS.windSpeed} step={cfg.typeStep.wind} onCommit={(windSpeed) => onChange({ windSpeed })} top={<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5" /></svg>} bottom={<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>} />
    </div>
  );
}

export function DustGauge({ env, play, onChange, onHint }: GaugeProps) {
  const dust = useDraft(env.pm25, (pm25) => onChange(dustPatch(pm25, env))), slider = dustToSlider(dust.value), haze = slider / 100;
  const cloud = useRef<SVGSVGElement>(null), text = `${Math.round(dust.value)} ${t('unit.ugm3')}`, shown = haze * cfg.grains;
  useSpin(cloud, cfg.dustRps * (0.3 + haze), play && dust.value > 0);
  return (
    <div className="env-gauge env-dust" style={vars({ '--haze': haze })}>
      <div className="env-dial env-lens" aria-hidden="true">
        <svg ref={cloud} viewBox="-64 -64 128 128">{GRAINS.map(([x, y, r], k) => <circle key={k} cx={x} cy={y} r={r} style={{ opacity: clampTo(shown - k, [0, 1]) }} />)}</svg>
      </div>
      <Tube label={t('dust.pm25')} text={text} now={Math.min(dust.value, cfg.pm25Max)} range={[0, cfg.pm25Max]} share={haze} onShare={(share) => dust.set(sliderToDust(Math.round(share * 100)))} onStep={(d) => dust.set(sliderToDust(clampTo(slider + d, [0, 100])))} onDone={dust.flush} />
      <Ends onHint={onHint} label={t('dust.pm25')} shown={String(Math.round(dust.value))} value={env.pm25} unit={t('unit.ugm3')} range={LIMITS.pm} step={cfg.typeStep.dust} onCommit={(pm25) => onChange(dustPatch(pm25, env))} top={<svg viewBox="-24 -24 48 48" aria-hidden="true">{GRAINS.slice(0, 14).map(([x, y], k) => <circle key={k} className="env-grain" cx={x * 0.45} cy={y * 0.45} r="2.4" />)}</svg>} bottom={<svg viewBox="0 0 24 24" aria-hidden="true"><path d={SEASON_PATH.autumn} /></svg>} />
    </div>
  );
}
