import { useEffect, useState } from 'react';
import editor from '../../../config/editor.json';
import type { Layer } from '../../contracts';
import { LANGS, getLang, setLang, t, type Lang } from '../../i18n';
import { useActions, useUiState } from '../hooks';
import { ComfortToggle } from '../comfort/ComfortPanel';
import { AirToggle } from '../air/AirPanel';
import { revealSection } from '../registry';
import { SimControls, TimeSlider } from '../sim/SimControls';
import { TemplateDialog } from '../templates/TemplateDialog';
import { Toast } from './Toast';

const ICONS = {
  logo: 'M2 8q5-5 10 0t10 0M2 13q5-5 10 0t10 0M2 18q5-5 10 0t10 0',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  save: 'M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v5h8V3M7 21v-7h10v7',
  open: 'M3 19V6a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v2M3 19l3-8h16l-3 8z',
  new: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M12 12v6M9 15h6',
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  reset: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5',
  sun: 'M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  chevron: 'm6 9 6 6 6-6',
  thermo: 'M12 3a2 2 0 0 0-2 2v9.5a4 4 0 1 0 4 0V5a2 2 0 0 0-2-2zM12 9v8',
  wind: 'M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5',
  dust: 'M4 7a1 1 0 1 0 2 0a1 1 0 1 0-2 0M11 5a1 1 0 1 0 2 0a1 1 0 1 0-2 0M17 9a1 1 0 1 0 2 0a1 1 0 1 0-2 0M7 13a1 1 0 1 0 2 0a1 1 0 1 0-2 0M14 14a1 1 0 1 0 2 0a1 1 0 1 0-2 0M9 19a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  size: 'M3 17 17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  wall: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19',
  eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  plus: 'M12 5v14M5 12h14',
  tune: 'M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h9M17 17h3M15 15v4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6 6 18',
  report: 'M6 3h9l4 4v14H6zM9 12l2 2 4-4M9 18h6',
  corner: 'M4 21V12a8 8 0 0 1 8-8h9M9 21v-7a5 5 0 0 1 5-5h7',
  ceiling: 'M3 18h18M5 18a7 7 0 0 1 14 0M12 8V5',
  floor: 'M5 9h14l3 10H2zM12 9v10M3.5 14h17',
} as const;
const LAYER_ICONS: [Layer, keyof typeof ICONS][] = [['temperature', 'thermo'], ['dust', 'dust'], ['velocity', 'wind']];
const FILLED = new Set(['play', 'pause']);
export type IconName = keyof typeof ICONS;
type Theme = 'light' | 'dark';

export function Icon({ name }: { name: IconName }) {
  return <svg className={FILLED.has(name) ? 'icon icon-fill' : 'icon'} viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

export function IconButton({ icon, label, hint, disabled, onClick }: { icon: IconName; label: string; hint?: string; disabled?: boolean; onClick(): void }) {
  return (
    <button type="button" className="icon-button" aria-label={label} title={hint ? `${label} (${hint})` : label} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

export function readTheme(): Theme {
  const fallback = editor.theme.default as Theme;
  try {
    const saved = localStorage.getItem(editor.theme.key);
    return saved === 'light' || saved === 'dark' ? saved : fallback;
  } catch {
    return fallback;
  }
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(editor.theme.key, theme);
  } catch {
    return;
  }
}

export function Toolbar() {
  const canUndo = useUiState((s) => s.canUndo);
  const canRedo = useUiState((s) => s.canRedo);
  const actions = useActions();
  return (
    <div className="toolbar" role="toolbar" aria-label={t('toolbar.label')}>
      <div className="group">
        <IconButton icon="undo" label={t('toolbar.undo')} hint="Ctrl+Z" disabled={!canUndo} onClick={actions.undo} />
        <IconButton icon="redo" label={t('toolbar.redo')} hint="Ctrl+Y" disabled={!canRedo} onClick={actions.redo} />
        <IconButton icon="save" label={t('toolbar.save')} hint="Ctrl+S" onClick={actions.save} />
        <IconButton icon="open" label={t('toolbar.open')} hint="Ctrl+O" onClick={actions.load} />
      </div>
      <SimButtons />
      <LayerToggles />
      <SimControls />
    </div>
  );
}

function SimButtons() {
  const state = useUiState((s) => s.stats.state), [choosing, setChoosing] = useState(false);
  const actions = useActions();
  const running = state === 'running' || state === 'converged';
  return (
    <>
      <div className="sim-actions" role="group" aria-label={t('sim.label')}>
        <button type="button" className="primary" disabled={state === 'error'} onClick={() => actions.sim(running ? 'pause' : 'run')}>
          <Icon name={running ? 'pause' : 'play'} />
          {t(running ? 'sim.pause' : 'sim.run')}
        </button>
        <button type="button" onClick={() => actions.sim('reset')}>
          <Icon name="reset" />
          {t('sim.reset')}
        </button>
        <button type="button" title={t('sum.hint')} onClick={actions.makeReport}>
          <Icon name="report" />
          {t('sum.button')}
        </button>
        <IconButton icon="new" label={t('toolbar.new')} hint={t('toolbar.newHint')} onClick={() => setChoosing(true)} />
      </div>
      {choosing ? <TemplateDialog onClose={() => setChoosing(false)} /> : null}
    </>
  );
}

export function LayerToggles() {
  const layers = useUiState((s) => s.layers), { setLayer } = useActions();
  return (
    <div className="group" role="group" aria-label={t('toolbar.layers')}>
      {LAYER_ICONS.map(([layer, icon]) => {
        const on = layers[layer], label = t(on ? 'toolbar.layerOff' : 'toolbar.layerOn', { name: t(`layer.${layer}`) });
        return (
          <button key={layer} type="button" className={`icon-button layer-toggle ${layer}`} aria-pressed={on} aria-label={label} title={label} onClick={() => { setLayer(layer, !on); if (!on) revealSection('layers', layer); }}>
            <Icon name={icon} />
          </button>
        );
      })}
      <ComfortToggle compact />
      <AirToggle compact />
    </div>
  );
}

export function FullBar() {
  const [wrap, setWrap] = useState<HTMLElement | null>(null), state = useUiState((s) => s.stats.state), actions = useActions();
  const running = state === 'running' || state === 'converged';
  useEffect(() => {
    const onFull = () => setWrap(document.fullscreenElement?.classList.contains('viewport-wrap') ? (document.fullscreenElement as HTMLElement) : null);
    document.addEventListener('fullscreenchange', onFull);
    onFull();
    return () => document.removeEventListener('fullscreenchange', onFull);
  }, []);
  useEffect(() => {
    if (!wrap) return undefined;
    let timer = 0;
    const wake = () => {
      delete wrap.dataset.idle;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (wrap.querySelector('.env-dock.open, .full-bar:hover, .view-tools:hover, .env-handle:hover')) return wake();
        wrap.dataset.idle = '';
      }, editor.fullscreen.idleMs);
    };
    const events = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;
    events.forEach((name) => wrap.addEventListener(name, wake, { passive: true }));
    wake();
    return () => {
      events.forEach((name) => wrap.removeEventListener(name, wake));
      window.clearTimeout(timer);
      delete wrap.dataset.idle;
    };
  }, [wrap]);
  if (!wrap) return null;
  return (
    <>
      <div className="full-bar" role="toolbar" aria-label={t('toolbar.label')}>
        <IconButton icon={running ? 'pause' : 'play'} label={t(running ? 'sim.pause' : 'sim.run')} disabled={state === 'error'} onClick={() => actions.sim(running ? 'pause' : 'run')} />
        <IconButton icon="reset" label={t('sim.reset')} onClick={() => actions.sim('reset')} />
        <TimeSlider id="full-time-scale" />
        <LayerToggles />
      </div>
      <Toast />
    </>
  );
}

export function LangSelect() {
  const pick = (next: Lang) => {
    setLang(next);
    requestAnimationFrame(() => document.getElementById('lang')?.focus()); // the header was rebuilt: keep the keyboard focus
  };
  return (
    <select id="lang" className="lang-select" aria-label={t('lang.label')} title={t('lang.label')} value={getLang()} onChange={(event) => pick(event.target.value as Lang)}>
      {LANGS.map((lang) => <option key={lang} value={lang} lang={lang}>{t(`lang.${lang}`)}</option>)}
    </select>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(readTheme);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const toggle = () => {
    applyTheme(next);
    setTheme(next);
  };
  return <IconButton icon={theme === 'dark' ? 'sun' : 'moon'} label={t(next === 'dark' ? 'theme.toDark' : 'theme.toLight')} onClick={toggle} />;
}
