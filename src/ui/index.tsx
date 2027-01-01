import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { MountUi } from '../contracts';
import { getLang, live, onLang, t } from '../i18n';
import { AnnexInspector } from './annex/AnnexInspector';
import { CatalogPanel } from './catalog/CatalogPanel';
import { TimeSeriesChart } from './charts/TimeSeriesChart';
import { LayerPanel } from './layers/LayerPanel';
import { DustPanel } from './dust/DustPanel';
import { BridgeContext, useUiState } from './hooks';
import { HeaterInspector, ObjectInspector } from './inspectors/ItemInspectors';
import { OpeningInspector } from './inspectors/OpeningInspector';
import { RoomInspector } from './inspectors/RoomInspector';
import { registerPanel } from './registry';
import { GroupInspector } from './room/GroupInspector';
import { AppShell } from './shell/AppShell';
import { readTheme } from './shell/Toolbar';
import { EnvInspector } from './sim/EnvPanel';
import './theme.css';
import './envDock.css';
import './catalog.css';
import './kitchen.css';
import './roomDock.css';
import './air.css';
import './annex.css';
import './templates.css';
import './report/report.css';
import './phone/phone.css';

function Inspector() {
  const selection = useUiState((s) => s.selection);
  switch (selection.type) {
    case 'room': return <RoomInspector />;
    case 'opening': return <OpeningInspector key={selection.id} id={selection.id} />;
    case 'heater': return <HeaterInspector key={selection.id} id={selection.id} />;
    case 'object': return <ObjectInspector key={selection.id} id={selection.id} />;
    case 'annex': return <AnnexInspector key={selection.id} id={selection.id} />;
    case 'env': return <EnvInspector />;
    case 'openings': return <GroupInspector kind={selection.kind} />;
    default: return <p className="readout">{t('inspector.empty')}</p>;
  }
}

registerPanel({ id: 'layers', titleKey: 'panel.layers', side: 'left', order: 0, Component: LayerPanel });
registerPanel({ id: 'catalog', titleKey: 'panel.catalog', side: 'left', order: 1, Component: CatalogPanel });
registerPanel({ id: 'chart', titleKey: 'panel.chart', side: 'right', order: 3, Component: TimeSeriesChart });
registerPanel({ id: 'inspector', titleKey: 'panel.inspector', side: 'right', order: 0, Component: Inspector });
registerPanel({ id: 'dust', titleKey: 'panel.dust', side: 'right', order: 2, Component: DustPanel });

// A new language rebuilds the whole panel tree; the 3D element is only moved into the new host
function Shell({ viewport }: { viewport: HTMLElement }) {
  const lang = useSyncExternalStore(onLang, getLang);
  return <AppShell key={lang} viewport={viewport} />;
}

export const mountUi: MountUi = (root, bridge) => {
  document.documentElement.dataset.theme = readTheme();
  const off = live(() => { document.documentElement.lang = getLang(); document.title = t('app.title'); });
  const viewport = document.createElement('div');
  viewport.id = 'viewport';
  viewport.className = 'viewport';
  const reactRoot = createRoot(root);
  reactRoot.render(
    <BridgeContext.Provider value={bridge}>
      <Shell viewport={viewport} />
    </BridgeContext.Provider>,
  );
  return { viewport, unmount: () => { off(); reactRoot.unmount(); } };
};
