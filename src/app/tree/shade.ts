import type { Group } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Project, Vec2 } from '../../contracts';
import { boundsOf, shapeToPoints } from '../../geometry/shape';
import { dec, onLang, t } from '../../i18n';
import type { Store } from '../../project/store';
import { createBadges } from '../../render/people/badge';
import { sunOf } from '../../solar/sun';
import { shadeStats } from '../../tree/climate';
import { crownOf, treeOf } from '../../tree/crown';

const cfg = editor.outdoor.badge, deg = (v: number) => dec(v, 1);

// Two labels next to the tree: felt temperature in the shade and in the sun; calculated once when the project changes
export function createShade(view: { overlay: Group; invalidate(): void }, store: Pick<Store, 'bridge' | 'setStats'>): { sync(project: Project): void } {
  const badges = createBadges();
  let last: Project | null = null;
  view.overlay.add(badges.group);
  onLang(() => { last = null; });
  return {
    sync(project) {
      if (project === last) return;
      last = project;
      const shade = shadeStats(project), tree = treeOf(project), tone = (c: number) => (c < cfg.coldC ? -1 : cfg.feelsC.filter((limit) => c > limit).length); // UTCI steps: 9 / 26 / 38 °C
      if (JSON.stringify(shade) !== JSON.stringify(store.bridge.getState().stats.shade ?? null)) store.setStats({ shade });
      view.invalidate();
      if (!shade || !tree) return badges.set([]);
      const { dir } = sunOf(project.env), { radii: [a, , c], center } = crownOf(tree, 7), flat = Math.hypot(dir[0], dir[2]) || 1, away = Math.max(a, c) + cfg.gapM, b = boundsOf(shapeToPoints(project.room.shape));
      const spots = [1, -1].map((s): Vec2 => [center[0] - (s * dir[2] * away) / flat, center[2] + (s * dir[0] * away) / flat]), far = ([x, z]: Vec2) => Math.hypot(x - (b.minX + b.maxX) / 2, z - (b.minZ + b.maxZ) / 2), open = far(spots[0]) >= far(spots[1]) ? spots[0] : spots[1];
      badges.set([
        { key: 'shade', at: [shade.at[0], tree.pos[1] + cfg.y, shade.at[1]], title: t('tree.badge', { t: deg(shade.shadeFeelsC) }), note: t('tree.badgeNote', { air: deg(shade.shadeAirC) }), tone: tone(shade.shadeFeelsC) },
        { key: 'sun', at: [open[0], tree.pos[1] + cfg.y, open[1]], title: t('tree.badgeSun', { t: deg(shade.feelsC) }), note: t('tree.badgeNote', { air: deg(shade.airC) }), tone: tone(shade.feelsC) },
      ]);
    },
  };
}
