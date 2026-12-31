import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../i18n';

const GAP = 4, EDGE = 8;

export function HelpTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null), tip = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!open || !button.current || !tip.current) { setPlace(null); return; }
    const b = button.current.getBoundingClientRect(), w = tip.current.offsetWidth, h = tip.current.offsetHeight;
    const below = b.bottom + GAP, fits = below + h <= window.innerHeight - EDGE;
    setPlace({ left: Math.max(EDGE, Math.min(b.left, window.innerWidth - w - EDGE)), top: fits ? below : Math.max(EDGE, b.top - GAP - h) });
  }, [open, text]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event: Event) => { if (event.target !== tip.current) setOpen(false); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  return (
    <span className="helptip">
      <button
        ref={button} type="button" className="helptip-button" aria-label={t('action.help')} aria-expanded={open}
        onClick={() => setOpen(!open)} onBlur={() => setOpen(false)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
      >
        ⓘ
      </button>
      {open ? createPortal(<span ref={tip} className="helptip-text" role="note" style={place ?? { visibility: 'hidden' }}>{text}</span>, document.body) : null}
    </span>
  );
}
