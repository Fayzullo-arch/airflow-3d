import editor from '../../config/editor.json';
import { QUALITY_DX, type Quality, type UiBridge, type UiState } from '../contracts';

const cfg = editor.autoQuality, warm = editor.warmStart, ORDER: Quality[] = ['low', 'medium', 'high'];

export function pickQuality(pxPerM: number, current: Quality, max: Quality): Quality {
  const top = ORDER.indexOf(max), px = (k: number) => QUALITY_DX[ORDER[k]] * pxPerM;
  let i = Math.min(ORDER.indexOf(current), top);
  while (i < top && px(i) > cfg.upPx) i++;
  while (i > 0 && px(i) < cfg.downPx) i--;
  return ORDER[i];
}

export function maxQuality(cells: number, current: Quality, eco: boolean): Quality {
  const cap = ORDER.indexOf(eco ? cfg.ecoMax as Quality : 'high');
  const fits = (q: Quality) => cells * (QUALITY_DX[current] / QUALITY_DX[q]) ** 3 <= editor.voxelBudget[q];
  return ORDER.slice(0, cap + 1).filter(fits).at(-1) ?? 'low';
}

export function startAutoQuality(view: { pxPerM(): number }, bridge: UiBridge, paused: () => boolean = () => false, touch = false): () => void {
  let last = 0, since = 0;
  const timer = setInterval(() => {
    const s = bridge.getState(), px = view.pxPerM(), now = performance.now();
    if (!s.settings.autoQuality || s.settings.quality === 'ultra' || paused() || !Number.isFinite(px) || px <= 0 || s.stats.cells <= 0) return;
    if (Math.abs(px - last) > last * cfg.stillShare) { last = px; since = now; return; }
    if (now - since < cfg.settleMs) return;
    const q = pickQuality(px, s.settings.quality, maxQuality(s.stats.cells, s.settings.quality, s.settings.eco || touch));
    if (q !== s.settings.quality) { since = now; bridge.actions.setQuality(q); }
  }, cfg.pollMs);
  return () => clearInterval(timer);
}

export function warmEligible(s: UiState): boolean {
  const q = s.settings.quality, scale = s.settings.timeScale;
  return warm.on && ORDER.indexOf(q) > ORDER.indexOf(warm.quality as Quality) && (scale === 'day' || scale === 'week' || (scale === 'hour' && q === 'high'));
}

export function createWarmStart(): { quality(s: UiState): Quality; active(): boolean } {
  let phase: 'off' | 'warm' | 'done' = 'off', stage = 0, since = 0, armed = true;
  return {
    quality(s) {
      const st = s.stats.state, ultra = s.settings.quality === 'ultra', ok = ultra ? warm.on : warmEligible(s), stages = (ultra ? [warm.quality, warm.ultraVia] : [warm.quality]) as Quality[];
      if (st === 'error' || (st === 'idle' && s.stats.simTimeS <= 0)) phase = 'off';
      else if (phase === 'off' && st !== 'idle') { phase = st === 'running' && s.stats.simTimeS <= warm.startS && ok ? 'warm' : 'done'; stage = 0; since = s.stats.simTimeS; armed = true; }
      if (phase === 'warm' && !ok) phase = 'done';
      if (phase === 'warm' && !armed && st === 'idle') { armed = true; since = s.stats.simTimeS; }
      if (phase === 'warm' && armed && ((st === 'converged' && s.stats.simTimeS >= since + warm.minStageS) || s.stats.simTimeS >= since + (stage === 0 ? warm.maxSimS : warm.viaMaxSimS))) {
        stage++;
        since = s.stats.simTimeS;
        armed = false;
        if (stage >= stages.length) phase = 'done';
      }
      return phase === 'warm' ? stages[stage] : s.settings.quality;
    },
    active: () => phase === 'warm',
  };
}
