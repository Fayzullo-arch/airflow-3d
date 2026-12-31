import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { CheckField } from '../controls/fields';
import { onReveal, takeReveal } from '../registry';
import { HelpTip } from '../controls/HelpTip';
import { Icon } from '../shell/Toolbar';

interface SectionProps {
  id: string;
  title: string;
  help?: string;
  checked?: boolean;
  onCheck?(on: boolean): void;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function Section({ id, title, help, checked, onCheck, defaultOpen, children }: SectionProps) {
  const [open, setOpen] = useState(defaultOpen ?? checked ?? false);
  const was = useRef(checked);
  useEffect(() => {
    if (checked !== undefined && checked !== was.current) setOpen(checked);
    was.current = checked;
  }, [checked]);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const check = () => {
      if (!takeReveal(id)) return;
      setOpen(true);
      requestAnimationFrame(() => root.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    };
    check();
    return onReveal(check);
  }, [id]);
  const body = `section-${id}`, label = `${t(open ? 'panel.collapse' : 'panel.expand')}: ${title}`;
  return (
    <section ref={root} className={open ? 'layer-section open' : 'layer-section'} aria-label={title}>
      <div className="layer-section-head">
        {onCheck ? <CheckField label={title} checked={checked ?? false} onChange={onCheck} /> : <span className="layer-section-title">{title}</span>}
        {help ? <HelpTip text={help} /> : null}
        <button type="button" className="section-toggle" aria-expanded={open} aria-controls={body} aria-label={label} title={label} onClick={() => setOpen(!open)}>
          <Icon name="chevron" />
        </button>
      </div>
      {open ? <div id={body} className="layer-section-body">{children}</div> : null}
    </section>
  );
}
