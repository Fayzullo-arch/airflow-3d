import editor from '../../config/editor.json';
import { t } from '../i18n';

// The graphics driver can fail and restart (Windows TDR); the page then has no GPU any more and has to be loaded again
const cfg = editor.recover;
interface Mark { at: number; report: boolean } // time of the last failure; report = a conclusion was being made
type Store = Pick<Storage, 'getItem' | 'setItem'>;

const read = (storage: Store): Mark | null => {
  try { const mark = JSON.parse(storage.getItem(cfg.key) ?? 'null') as Mark | null; return mark && Number.isFinite(mark.at) ? mark : null; } catch { return null; }
};
export interface Recovery { lost(report: boolean): { reload: boolean; text: string }; pending(): boolean }
export function createRecovery(storage: Store, now: () => number = Date.now): Recovery {
  return {
    // A second failure soon after the first one: the page is left alone, otherwise it could restart for ever
    lost(report) {
      const past = read(storage), reload = !past || now() - past.at > cfg.quietS * 1000;
      storage.setItem(cfg.key, JSON.stringify({ at: now(), report: reload && report }));
      return { reload, text: reload ? t(report ? 'lost.report' : 'lost.reload', { s: cfg.waitS }) : t('lost.again') };
    },
    // After loading: was a conclusion interrupted? Answers yes only once
    pending() {
      const mark = read(storage);
      if (!mark?.report) return false;
      storage.setItem(cfg.key, JSON.stringify({ ...mark, report: false }));
      return now() - mark.at < cfg.quietS * 1000;
    },
  };
}
