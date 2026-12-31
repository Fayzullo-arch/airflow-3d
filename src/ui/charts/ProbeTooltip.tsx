import { useEffect, useLayoutEffect, useRef } from 'react';
import editor from '../../../config/editor.json';
import { spanText, t } from '../../i18n';
import { useActions, useUiState } from '../hooks';

export function ProbeTooltip() {
  const probe = useUiState((s) => s.probe);
  const clockS = useUiState((s) => s.clockS), at = useRef({ probe, clockS });
  if (at.current.probe !== probe) at.current = { probe, clockS };
  const { probeAt } = useActions();
  const tip = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  const place = (x: number, y: number) => {
    const el = tip.current, box = card.current, host = el?.offsetParent;
    if (!el || !box || !(host instanceof HTMLElement)) return;
    el.classList.remove('flip-x', 'flip-y');
    const gap = box.offsetLeft;
    el.classList.toggle('flip-x', x + gap + box.offsetWidth > host.clientWidth);
    el.classList.toggle('flip-y', y - gap - box.offsetHeight < 0);
  };
  useLayoutEffect(() => {
    if (!probe || !tip.current) return;
    tip.current.hidden = false;
    place(probe.screen[0], probe.screen[1]);
  }, [probe]);
  useEffect(() => {
    if (!probe) return;
    const move = (event: Event) => {
      const el = tip.current, at = (event as CustomEvent<[number, number] | null>).detail;
      if (!el) return;
      el.hidden = at === null;
      if (!at) return;
      el.style.left = `${at[0]}px`;
      el.style.top = `${at[1]}px`;
      place(at[0], at[1]);
    };
    document.addEventListener(editor.pinEvent, move);
    return () => document.removeEventListener(editor.pinEvent, move);
  }, [probe]);
  if (!probe) return null;
  return (
    <div ref={tip} className="probe-tip" role="status" style={{ left: probe.screen[0], top: probe.screen[1] }}>
      <span className="probe-dot" aria-hidden="true" />
      <span className="probe-lead" aria-hidden="true" />
      <div ref={card} className="probe-card">
        <dl>
          <dt>{t('legend.temperature')}</dt><dd>{probe.tempC.toFixed(1)} {t('unit.c')}</dd>
          <dt>{t('legend.velocity')}</dt><dd>{probe.speed.toFixed(2)} {t('unit.ms')}</dd>
          <dt>{t('legend.dust')}</dt><dd>{probe.pm25.toFixed(1)} {t('unit.ugm3')}</dd>
          {probe.depositMgM2 !== undefined ? (
            <><dt>{t('probe.deposit', { when: spanText(at.current.clockS) })}</dt><dd>{probe.depositMgM2.toPrecision(2)} {t('unit.mgm2')}</dd></>
          ) : null}
        </dl>
        <button type="button" className="probe-close" aria-label={t('action.close')} onClick={() => probeAt(null)}>×</button>
      </div>
    </div>
  );
}
