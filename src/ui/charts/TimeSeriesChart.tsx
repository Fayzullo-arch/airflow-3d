import { spanText, t } from '../../i18n';
import { useUiState } from '../hooks';

interface Point { t: number; tempC: number; pm25: number }
const W = 252, H = 120, PAD = { l: 4, r: 4, t: 8, b: 16 };

function path(points: Point[], pick: (p: Point) => number, t0: number, t1: number): { d: string; min: number; max: number } {
  const values = points.map(pick), lo = Math.min(...values), hi = Math.max(...values), span = Math.max(hi - lo, 1e-6);
  const x = (v: number) => PAD.l + ((v - t0) / Math.max(t1 - t0, 1e-6)) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - ((v - lo) / span) * (H - PAD.t - PAD.b);
  return { d: points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(pick(p)).toFixed(1)}`).join(' '), min: lo, max: hi };
}

export function Chart({ points }: { points: Point[] }) {
  if (points.length < 2) return <p className="readout">{t('chart.empty')}</p>;
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const temp = path(points, (p) => p.tempC, t0, t1), pm = path(points, (p) => p.pm25, t0, t1);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('chart.label')}>
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} className="chart-frame" />
        <path d={temp.d} className="chart-temp" />
        <path d={pm.d} className="chart-pm" />
        <text x={PAD.l} y={H - 3} className="chart-axis">{spanText(t0)}</text>
        <text x={W - PAD.r} y={H - 3} className="chart-axis" textAnchor="end">{spanText(t1)}</text>
      </svg>
      <figcaption>
        <span className="chart-key chart-key-temp">{t('chart.temp', { min: temp.min.toFixed(1), max: temp.max.toFixed(1) })}</span>
        <span className="chart-key chart-key-pm">{t('chart.pm', { min: pm.min.toFixed(1), max: pm.max.toFixed(1) })}</span>
      </figcaption>
    </figure>
  );
}

export function TimeSeriesChart() {
  const history = useUiState((s) => s.history);
  return <Chart points={history} />;
}
