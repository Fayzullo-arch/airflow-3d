import { useEffect, useRef, useState, type PointerEvent } from 'react';
import editor from '../../../config/editor.json';
import { t } from '../../i18n';
import { useActions, useUiState } from '../hooks';
import type { Selection } from '../../contracts';
import { isLow, usePhone } from '../phone/media';
import { RoomDock } from '../room/RoomDock';
import { DayGauge, DustGauge, TempGauge, WindGauge, type GaugeProps } from './Gauges';
import type { EnvValues, Scene } from './dial';

const cfg = editor.envDock, SCENES = Object.keys(cfg.scenes) as Scene[];
const SUN = 'M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z';
const SCENE_PATH: Record<Scene, string> = {
  blizzard: 'M7 13.5a4 4 0 0 1-.2-8 5.2 5.2 0 0 1 10 .9 3.6 3.6 0 0 1 .2 7.1M8 17.5v.01M12 16v.01M12 20.5v.01M16 17.5v.01',
  heat: 'M12 2.5c.8 4 6 6.2 6 11.5a6 6 0 0 1-12 0c0-2 .9-3.6 2.2-4.8.2 1.8.9 2.8 1.9 3.3-.3-3.8.4-7.2 1.9-10z',
  calm: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  dust: 'M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5',
};

type Mode = 'room' | 'env';
const HOUSE = 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6', TABS: Mode[] = ['room', 'env'];
const modeOf = (s: Selection): Mode | null => (s.type === 'env' ? 'env' : s.type === 'room' || s.type === 'openings' || s.type === 'annex' ? 'room' : null);
let kept: { open: boolean; mode: Mode } | null = null; // a language change rebuilds the panels, this one stays as it was

export function EnvDock() {
  const selection = useUiState((s) => s.selection), stored = useUiState((s) => s.project.env), eco = useUiState((s) => s.settings.eco), { setEnv, select } = useActions();
  const phone = usePhone(), [open, setOpen] = useState(kept?.open ?? (modeOf(selection) !== null && !isLow())), [mode, setMode] = useState<Mode>(kept?.mode ?? modeOf(selection) ?? 'env'), first = useRef(selection), pressY = useRef<number | null>(null), swiped = useRef(false), [hint, setHint] = useState('');
  useEffect(() => { kept = { open, mode }; }, [open, mode]);
  useEffect(() => {
    if (selection === first.current) return;
    const next = modeOf(selection);
    if (next) setMode(next);
    if (!phone) setOpen(next !== null); // on a phone the picture must not jump under the finger
  }, [selection, phone]);
  useEffect(() => {
    if (!hint) return undefined;
    const timer = window.setTimeout(() => setHint(''), cfg.hintMs);
    return () => window.clearTimeout(timer);
  }, [hint]);
  const env: EnvValues = { ...(editor.env as EnvValues), ...stored };
  const gauge: GaugeProps = { env, play: open && mode === 'env' && !eco, onChange: setEnv, onHint: setHint };
  const show = (next: boolean, tab: Mode = mode) => {
    setOpen(next);
    if (!next) return;
    setMode(tab);
    if (modeOf(selection) !== tab) select({ type: tab });
  };
  const press = (event: PointerEvent) => { swiped.current = false; pressY.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); };
  const release = (event: PointerEvent) => {
    const by = pressY.current === null ? 0 : event.clientY - pressY.current;
    pressY.current = null;
    swiped.current = Math.abs(by) >= cfg.swipePx;
    if (swiped.current) show(by < 0);
  };
  const toggle = (tab: Mode) => {
    if (!swiped.current) show(!(open && tab === mode), tab);
    swiped.current = false;
  };
  const drag = { onPointerDown: press, onPointerUp: release, onPointerCancel: () => { pressY.current = null; } };
  const active = (name: Scene) => Object.entries(cfg.scenes[name]).every(([key, value]) => env[key as keyof EnvValues] === value);
  return (
    <section className={`env-dock${open ? ' open' : ''}${eco ? ' calm' : ''}`} aria-label={t(mode === 'env' ? 'panel.env' : 'panel.room')} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      <div className="env-handle">
        {TABS.map((tab) => (
          <button key={tab} type="button" className="env-tab" aria-expanded={open && mode === tab} aria-controls="env-dock-body" aria-label={t(`dock.${tab}`)} title={t(`dock.${tab}`)} {...drag} onClick={() => toggle(tab)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={tab === 'room' ? HOUSE : SUN} /></svg>
          </button>
        ))}
        <button type="button" className="env-tab" aria-label={t(open ? 'dock.close' : 'dock.open')} title={t(open ? 'dock.close' : 'dock.open')} {...drag} onClick={() => toggle(mode)}>
          <svg className="env-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
        </button>
      </div>
      {open && hint ? <p className="env-hint" role="status">{hint}</p> : null}
      <div id="env-dock-body" className="env-body">
        {mode === 'room' ? <RoomDock onHint={setHint} /> : <div className="env-gauges">
          <TempGauge {...gauge} />
          <DayGauge {...gauge} />
          <WindGauge {...gauge} />
          <DustGauge {...gauge} />
          <div className="env-gauge env-scenes" role="group" aria-label={t('envDock.scenes')}>
            {SCENES.map((name) => (
              <button key={name} type="button" className={`env-scene ${name}`} aria-pressed={active(name)} aria-label={t(`scene.${name}`)} title={t(`scene.${name}`)} onClick={() => setEnv(cfg.scenes[name])}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={SCENE_PATH[name]} /></svg>
              </button>
            ))}
          </div>
        </div>}
      </div>
    </section>
  );
}
