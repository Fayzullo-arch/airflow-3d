import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import editor from '../../../config/editor.json';
import { t } from '../../i18n';
import { useCollapsible } from '../controls/fields';
import { ProbeTooltip } from '../charts/ProbeTooltip';
import { EnvDock } from '../env/EnvDock';
import { useActions, useUiState } from '../hooks';
import { usePhone } from '../phone/media';
import { PhoneShell } from '../phone/PhoneShell';
import { getPanels, onReveal, type PanelDef } from '../registry';
import { ReportDialog } from '../report/ReportDialog';
import { StatusBar } from '../sim/StatusBar';
import { Toast } from './Toast';
import { FullBar, Icon, LangSelect, ThemeToggle, Toolbar } from './Toolbar';

function PanelSection({ panel: { id, titleKey, Component } }: { panel: PanelDef }) {
  const [open, toggle] = useCollapsible(id);
  return (
    <section className={open ? 'panel' : 'panel closed'} aria-label={t(titleKey)}>
      <h2>
        <button type="button" className="panel-toggle" aria-expanded={open} aria-controls={`panel-${id}`} title={t(open ? 'panel.collapse' : 'panel.expand')} onClick={toggle}>
          {t(titleKey)}
          <Icon name="chevron" />
        </button>
      </h2>
      {open ? <div id={`panel-${id}`}><Component /></div> : null}
    </section>
  );
}

function readTab(): string | null {
  try {
    return localStorage.getItem(editor.panels.tabKey);
  } catch {
    return null;
  }
}

function PanelTabs({ list }: { list: PanelDef[] }) {
  const [chosen, setChosen] = useState(readTab);
  const current = list.find((p) => p.id === chosen) ?? list[0];
  const choose = (id: string) => {
    setChosen(id);
    try {
      localStorage.setItem(editor.panels.tabKey, id);
    } catch {
      return;
    }
  };
  const onKey = (event: ReactKeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = list[(index + step + list.length) % list.length];
    choose(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  };
  useEffect(() => onReveal((panel) => { if (list.some((p) => p.id === panel)) choose(panel); }));
  const { id, titleKey, Component } = current;
  return (
    <aside className="column column-left">
      <div className="panel-tabs" role="tablist" aria-label={t('panel.tabs')}>
        {list.map((p, index) => (
          <button key={p.id} id={`tab-${p.id}`} type="button" role="tab" aria-selected={p.id === id} aria-controls={`panel-${p.id}`} tabIndex={p.id === id ? 0 : -1}
            onClick={() => choose(p.id)} onKeyDown={(event) => onKey(event, index)}>
            <span className="tab-icon" aria-hidden="true">{t(`${p.titleKey}.icon`)}</span>
            {t(p.titleKey)}
          </button>
        ))}
      </div>
      <section className="panel tab-panel" role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} aria-label={t(titleKey)}>
        <Component />
      </section>
    </aside>
  );
}

function PanelColumn({ side }: { side: PanelDef['side'] }) {
  const list = getPanels(side);
  if (list.length === 0) return null;
  if (side === 'left' && list.length > 1) return <PanelTabs list={list} />;
  return (
    <aside className={`column column-${side}`}>
      {list.map((panel) => <PanelSection key={panel.id} panel={panel} />)}
    </aside>
  );
}

function useShortcuts() {
  const actions = useActions();
  const selection = useUiState((s) => s.selection);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA';
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === 's') { event.preventDefault(); actions.save(); }
        else if (key === 'o') { event.preventDefault(); actions.load(); }
        else if (typing) return;
        else if (key === 'z' && !event.shiftKey) { event.preventDefault(); actions.undo(); }
        else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); actions.redo(); }
        return;
      }
      if (typing) return;
      if (key === 'delete') actions.remove(selection);
      if (key === 'escape') actions.select({ type: 'none' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, selection]);
}

export function AppShell({ viewport }: { viewport: HTMLElement }) {
  useShortcuts();
  const phone = usePhone();
  const stage = (
    <div className="viewport-wrap">
      <main className="viewport-host" aria-label={t('app.viewport')} ref={(el) => { if (el && viewport.parentElement !== el) el.appendChild(viewport); }} />
      <ProbeTooltip />
      <EnvDock />
      <FullBar />
    </div>
  );
  if (phone) return <><PhoneShell stage={stage} props={<PanelColumn side="right" />} /><ReportDialog /><Toast /></>;
  return (
    <div className="app">
      <header className="topbar">
        <h1><Icon name="logo" />{t('app.title')}</h1>
        <Toolbar />
        <LangSelect />
        <ThemeToggle />
      </header>
      <div className="workspace">
        <PanelColumn side="left" />
        {stage}
        <PanelColumn side="right" />
      </div>
      <StatusBar />
      <ReportDialog />
      <Toast />
    </div>
  );
}
