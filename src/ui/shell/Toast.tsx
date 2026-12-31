import { useEffect } from 'react';
import editor from '../../../config/editor.json';
import { t } from '../../i18n';
import { useActions, useUiState } from '../hooks';

export function Toast() {
  const notice = useUiState((s) => s.notice);
  const { clearNotice } = useActions();
  useEffect(() => {
    if (!notice || notice.level === 'error') return;
    const timer = setTimeout(clearNotice, editor.toastMs);
    return () => clearTimeout(timer);
  }, [notice, clearNotice]);
  if (!notice) return null;
  return (
    <div className={`toast toast-${notice.level}`} role={notice.level === 'error' ? 'alert' : 'status'}>
      <span>{t(`notice.${notice.code}`, notice.params)}</span>
      <button type="button" onClick={clearNotice}>{t('action.close')}</button>
    </div>
  );
}
