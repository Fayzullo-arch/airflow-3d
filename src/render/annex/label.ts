import type { Group } from 'three/webgpu';
import { annexPlans } from '../../annex/plan';
import type { UiState } from '../../contracts';
import { t } from '../../i18n';
import { createBadges, type Badge } from '../people/badge';

const num = (v: number, digits = 0) => v.toFixed(digits).replace('.', ',');
// Qo'shni xona ustidagi yozuv: harorati va biz bilan almashayotgan havosi
export function createAnnexLabels(view: { overlay: Group; invalidate(): void }): { sync(state: UiState): void } {
  const badges = createBadges();
  let shown = '';
  view.overlay.add(badges.group);
  return {
    sync({ project, stats }) {
      const list = annexPlans(project).map(({ annex, walls, baseY }): Badge => {
        const s = stats.annexes?.find((a) => a.id === annex.id), n = walls.length, flow = s ? (s.inM3h + s.outM3h) / 2 : 0;
        return {
          key: annex.id, at: [walls.reduce((q, w) => q + w.a[0], 0) / n, baseY + project.room.height, walls.reduce((q, w) => q + w.a[1], 0) / n], tone: -1,
          title: t('annex.badge', { name: t(`annex.${annex.place}`), t: num(s?.tempC ?? project.env.indoorStartC, 1) }), note: flow >= 0.5 ? t('annex.flow', { q: num(flow) }) : '',
        };
      }), key = JSON.stringify(list);
      if (key === shown) return;
      shown = key;
      badges.set(list);
      view.invalidate();
    },
  };
}
