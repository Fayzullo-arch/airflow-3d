import physics from '../../../config/physics.json';
import type { ComfortStats } from '../../contracts';
import { dec, t } from '../../i18n';
import { HelpTip } from '../controls/HelpTip';
import { useActions, useUiState } from '../hooks';
import { revealSection } from '../registry';

const lim = physics.comfort;
const one = (v: number) => dec(v, 1);

function Row({ kind, share, detail, help }: { kind: 'draft' | 'strat' | 'floor'; share: number | null; detail: string; help: string }) {
  const bad = share !== null && share > 0;
  return (
    <div className={`comfort-row${bad ? ' comfort-bad' : ''}`}>
      <span className={`comfort-swatch comfort-${kind}`} aria-hidden="true" />
      <div className="comfort-text">
        <div className="comfort-title">{t(`comfort.${kind}`)} <HelpTip text={help} /></div>
        <div className="comfort-value">{share === null ? t('comfort.wait') : bad ? t('comfort.share', { share: one(share) }) : t('comfort.none')}</div>
        {share === null ? null : <div className="comfort-detail">{detail}</div>}
      </div>
    </div>
  );
}

export function ComfortToggle({ compact }: { compact?: boolean }) {
  const on = useUiState((s) => s.display.comfort);
  const { setDisplay } = useActions();
  const label = t(on ? 'comfort.hide' : 'comfort.show');
  return (
    <button type="button" className={compact ? 'icon-button comfort-toggle' : 'comfort-toggle comfort-wide'} aria-pressed={on} aria-label={label} title={label} onClick={() => { setDisplay({ comfort: !on }); if (!on) revealSection('layers', 'comfort'); }}>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 6v8M8 9h8M9.5 21l2.5-7 2.5 7M2 15h4M2 18.5h5M17 15h5M18 18.5h4" /></svg>
      {compact ? null : label}
    </button>
  );
}

export function ComfortBody() {
  const c: ComfortStats | undefined = useUiState((s) => s.stats.comfort);
  const ready = c !== undefined && c.averagedS >= lim.minS;
  return (
    <div className="comfort-panel">
      <p className="readout">{ready ? t('comfort.averaged', { s: Math.round(c.averagedS) }) : t('comfort.start')}</p>
      <Row kind="draft" share={ready ? c.draftPct : null} help={t('help.comfort.draft', { limit: lim.draftMaxPct })}
        detail={ready ? t('comfort.draftDetail', { max: Math.round(c.draftMaxPct), limit: lim.draftMaxPct }) : ''} />
      <Row kind="strat" share={ready ? c.stratPct : null} help={t('help.comfort.strat', { limit: lim.dtHeadC })}
        detail={ready ? t('comfort.stratDetail', { max: one(c.stratMaxC), limit: lim.dtHeadC }) : ''} />
      <Row kind="floor" share={ready ? c.floorPct : null} help={t('help.comfort.floor', { limit: lim.floorMinC })}
        detail={ready ? t('comfort.floorDetail', { min: one(c.floorMinC), limit: lim.floorMinC }) : ''} />
    </div>
  );
}
