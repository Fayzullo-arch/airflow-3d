import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import templates from '../../../config/templates.json';
import type { TemplateKind } from '../../contracts';
import { t } from '../../i18n';
import { useActions } from '../hooks';

const CARDS: ('empty' | TemplateKind)[] = ['empty', 'living', 'bedroom', 'kitchen', 'corridor', 'octagon', 'rounded', 'dome'];
const CLOSE = 'M6 6l12 12M18 6 6 18';
const picture = (id: string) => `${import.meta.env.BASE_URL}assets/templates/${id}.webp`;

export function TemplateDialog({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null), actions = useActions();
  useEffect(() => {
    const el = dialog.current;
    if (!el || el.open) return;
    el.showModal();
    el.querySelector<HTMLElement>('.template-card')?.focus();
  }, []);
  const close = () => dialog.current?.close(); // focus returns to the button that opened it
  const choose = (id: 'empty' | TemplateKind) => {
    if (id === 'empty') actions.newProject();
    else actions.openTemplate(id);
    actions.setView('orbit');
    close();
  };
  const outside = (event: MouseEvent) => { if (event.target === dialog.current) close(); };
  const key = (event: KeyboardEvent) => { event.stopPropagation(); };
  return (
    <dialog ref={dialog} className="template-dialog" aria-labelledby="template-title" onClose={onClose} onClick={outside} onKeyDown={key}>
      <div className="template-body">
        <header>
          <h2 id="template-title">{t('template.title')}</h2>
          <button type="button" className="icon-button" aria-label={t('template.close')} title={t('template.close')} onClick={close}><svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={CLOSE} /></svg></button>
        </header>
        <p className="readout"><strong>{t('template.about')}</strong></p>
        <p className="readout">{t('template.lead')}</p>
        <ul>
          {CARDS.map((id) => {
            const shape = id === 'empty' ? null : templates[id].room.shape;
            return (
              <li key={id}>
                <button type="button" className="template-card" onClick={() => choose(id)}>
                  <img src={picture(id)} alt="" width={320} height={200} />
                  <strong>{t(`template.${id}`)}{shape ? <span>{t('template.size', { w: shape.w, d: shape.d })}</span> : null}</strong>
                  <small>{t(`template.text.${id}`)}</small>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
