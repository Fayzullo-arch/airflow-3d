import { useEffect, useState, type ReactNode } from 'react';
import editor from '../../../config/editor.json';
import type { TimeScale } from '../../contracts';
import { dec, spanText, t } from '../../i18n';
import { useActions, useUiState } from '../hooks';
import { getPanels } from '../registry';
import { SimControls } from '../sim/SimControls';
import { clock, StatusBar } from '../sim/StatusBar';
import { Icon, IconButton, LangSelect, LayerToggles, ThemeToggle, type IconName } from '../shell/Toolbar';
import { TemplateDialog } from '../templates/TemplateDialog';

type Tab = 'layers' | 'catalog' | 'props' | 'menu';
const TABS: { id: Tab; icon: IconName }[] = [{ id: 'layers', icon: 'eye' }, { id: 'catalog', icon: 'plus' }, { id: 'props', icon: 'tune' }, { id: 'menu', icon: 'menu' }];
const SCALES: TimeScale[] = ['sec', 'hour', 'day', 'week'];

function StatusLine() {
  const stats = useUiState((s) => s.stats), clockS = useUiState((s) => s.clockS), scale = useUiState((s) => s.settings.timeScale), { setTimeScale } = useActions();
  return (
    <div className="phone-status">
      <span className={`state state-${stats.state}`}><span className="status-dot" aria-hidden="true" /><span className="phone-state">{t(`state.${stats.state}`)}</span></span>
      <span>{scale !== 'sec' || clockS >= 3600 ? spanText(clockS) : clock(clockS)}</span>
      <span>{dec(stats.meanTempC, 1)} {t('unit.c')}</span>
      <select aria-label={t('sim.timeScale')} value={scale} onChange={(e) => setTimeScale(e.target.value as TimeScale)}>
        {SCALES.map((s) => <option key={s} value={s}>{t(`timeScale.${s}`)}</option>)}
      </select>
    </div>
  );
}

function Menu({ onNew }: { onNew(): void }) {
  const actions = useActions(), list: [IconName, string, () => void][] = [['report', 'sum.button', actions.makeReport], ['new', 'toolbar.new', onNew], ['reset', 'sim.reset', () => actions.sim('reset')], ['save', 'toolbar.save', actions.save], ['open', 'toolbar.open', actions.load]];
  return (
    <div className="phone-menu">
      <div className="phone-actions">{list.map(([icon, key, run]) => <button key={key} type="button" onClick={run}><Icon name={icon} />{t(key)}</button>)}</div>
      <SimControls />
      <div className="group"><LangSelect /><ThemeToggle /></div>
      <StatusBar />
      <p className="readout">{t('phone.touch')}</p>
    </div>
  );
}

function TouchHint() {
  const [shown, setShown] = useState(() => { try { return localStorage.getItem(editor.phone.hintKey) === null; } catch { return false; } });
  const close = () => {
    setShown(false);
    try { localStorage.setItem(editor.phone.hintKey, '1'); } catch { return; }
  };
  return shown ? <div className="phone-hint" role="note"><p>{t('phone.touch')}</p><button type="button" onClick={close}>{t('phone.gotIt')}</button></div> : null;
}

// Phone layout: main buttons on top, the 3D view, four sections at the bottom; a section opens as a sheet and the 3D view stays visible above it
export function PhoneShell({ stage, props }: { stage: ReactNode; props: ReactNode }) {
  const [tab, setTab] = useState<Tab | null>(null), [choosing, setChoosing] = useState(false), actions = useActions();
  const state = useUiState((s) => s.stats.state), canUndo = useUiState((s) => s.canUndo), canRedo = useUiState((s) => s.canRedo), notice = useUiState((s) => s.notice?.code), picked = useUiState((s) => ('id' in s.selection ? s.selection.id : null));
  const running = state === 'running' || state === 'converged', Panel = getPanels('left').find((p) => p.id === tab)?.Component;
  // after something was added, or while a place on a wall is being chosen, the 3D view is needed
  useEffect(() => setTab((now) => (now === 'catalog' ? null : now)), [picked]);
  useEffect(() => { if (notice === 'pickWall') setTab(null); }, [notice]);
  return (
    <div className={tab ? 'app phone sheet-open' : 'app phone'}>
      <header className="phone-top">
        <div className="phone-row" role="toolbar" aria-label={t('toolbar.label')}>
          <button type="button" className="icon-button primary" disabled={state === 'error'} aria-label={t(running ? 'sim.pause' : 'sim.run')} onClick={() => actions.sim(running ? 'pause' : 'run')}><Icon name={running ? 'pause' : 'play'} /></button>
          <IconButton icon="undo" label={t('toolbar.undo')} disabled={!canUndo} onClick={actions.undo} />
          <IconButton icon="redo" label={t('toolbar.redo')} disabled={!canRedo} onClick={actions.redo} />
          <LayerToggles />
        </div>
        <StatusLine />
      </header>
      <div className="phone-main">
        <div className="phone-stage">{stage}{tab ? null : <TouchHint />}</div>
        {tab ? (
          <section className="phone-sheet" id="phone-sheet" aria-label={t(`phone.${tab}`)}>
            <header><h2>{t(`phone.${tab}`)}</h2><IconButton icon="close" label={t('action.close')} onClick={() => setTab(null)} /></header>
            {tab === 'props' ? props : <div className="column">{Panel ? <Panel /> : <Menu onNew={() => setChoosing(true)} />}</div>}
          </section>
        ) : null}
      </div>
      <nav className="phone-nav" aria-label={t('panel.tabs')}>
        {TABS.map(({ id, icon }) => (
          <button key={id} type="button" aria-expanded={tab === id} aria-controls="phone-sheet" className={id === 'props' && picked !== null && tab !== id ? 'marked' : ''} onClick={() => setTab(tab === id ? null : id)}><Icon name={icon} />{t(`phone.${id}`)}</button>
        ))}
      </nav>
      {choosing ? <TemplateDialog onClose={() => setChoosing(false)} /> : null}
    </div>
  );
}
