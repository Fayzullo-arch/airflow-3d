import { useEffect } from 'react';
import editor from '../../../config/editor.json';
import { t } from '../../i18n';
import { useActions, useUiState } from '../hooks';
import { usePhone } from '../phone/media';

export function Toast() {
  const notice = useUiState((s) => s.notice);
  const { clearNotice } = useActions(), phone = usePhone(), asking = notice?.code === 'pickWall';
  useEffect(() => {
    if (!notice || notice.level === 'error' || (phone && asking)) return; // a phone has no Esc key: the question stays until it is answered or closed
    const timer = setTimeout(clearNotice, editor.toastMs);
    return () => clearTimeout(timer);
  }, [notice, clearNotice, phone, asking]);
  if (!notice) return null;
  const close = () => { if (asking) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); clearNotice(); };
  return (
    <div className={`toast toast-${notice.level}`} role={notice.level === 'error' ? 'alert' : 'status'}>
      <span>{t(`notice.${notice.code}`, notice.params)}</span>
      <button type="button" onClick={close}>{t('action.close')}</button>
    </div>
  );
}
