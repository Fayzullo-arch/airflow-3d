import { spanText, t } from '../../i18n';
import { useActions, useUiState } from '../hooks';
import { Icon } from '../shell/Toolbar';

const int = (value: number) => Math.round(value).toLocaleString('ru-RU');

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function StatusBar() {
  const stats = useUiState((s) => s.stats);
  const clockS = useUiState((s) => s.clockS), forecast = useUiState((s) => s.settings.timeScale !== 'sec');
  const actions = useActions();
  const notice = stats.error;
  const temps = [stats.minTempC, stats.meanTempC, stats.maxTempC].map((v) => v.toFixed(1)).join(' / ');
  const running = stats.state === 'running' || stats.state === 'converged';
  const label = running ? 'status.pause' : stats.state === 'paused' ? 'status.resume' : 'status.start';
  return (
    <footer className="statusbar" aria-label={t('panel.status')}>
      <span className={`state state-${stats.state}`} aria-live="polite">
        <span className="status-dot" aria-hidden="true" />
        {t('status.state')}: {t(`state.${stats.state}`)}
      </span>
      <span>{t('status.step')}: {int(stats.step)}</span>
      <span>{t('status.simTime')}: {forecast || clockS >= 3600 ? spanText(clockS) : clock(clockS)}{forecast ? t('status.forecast', { real: clock(stats.simTimeS) }) : ''}</span>
      <span>{t('status.cells')}: {int(stats.cells)}</span>
      {stats.gpu ? (
        <span className="gpu-load" title={t('help.status.load')}>
          {t('status.load')}: {stats.gpu.loadPct} %
          <span className="gpu-bar" aria-hidden="true"><span style={{ width: `${stats.gpu.loadPct}%` }} /></span>
        </span>
      ) : null}
      <span title={t('help.status.vram')}>{stats.gpu ? t('status.vramCard', { used: int(stats.gpu.usedMB), total: int(stats.gpu.totalMB), app: int(stats.vramMB) }) : t('status.vramApp', { app: int(stats.vramMB) })}</span>
      <span>{t('status.temp')}: {temps} {t('unit.c')}</span>
      <span>{t('status.fps')}: {stats.fps}</span>
      {notice && <span className="status-error" role="alert">{t(`notice.${notice.code}`, notice.params)}</span>}
      <button type="button" className="status-run" disabled={stats.state === 'error'} onClick={() => actions.sim(running ? 'pause' : 'run')}>
        {t(label)}
        <Icon name={running ? 'pause' : 'play'} />
      </button>
    </footer>
  );
}
