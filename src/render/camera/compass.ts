import editor from '../../../config/editor.json';
import type { Project } from '../../contracts';
import { dec, getLang, t } from '../../i18n';
import { fullEnv } from '../../solar/sun';
import { weatherOf } from '../../solar/weather';

const cfg = editor.compass, R = cfg.radiusPx, NS = 'http://www.w3.org/2000/svg', RAD = Math.PI / 180, SIDES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
export type Flat = (x: number, z: number) => [number, number];

// Where a horizontal direction (x, z) lands on the screen: m = camera.matrixWorldInverse (by columns), the tilt is not below minTilt
export function flatten(m: ArrayLike<number>, minTilt: number): Flat {
  const size = Math.hypot(m[0], m[8]) || 1, rx = m[0] / size, rz = m[8] / size, rise = m[1] * rz - m[9] * rx;
  const tilt = (rise < 0 ? -1 : 1) * Math.min(1, Math.max(minTilt, Math.abs(rise)));
  return (x, z) => [rx * x + rz * z, -tilt * (rz * x - rx * z)];
}

export interface Compass { element: HTMLElement; sync(m: ArrayLike<number>, project: Project | null): void }

export function createCompass(): Compass {
  const element = document.createElement('div'), svg = document.createElementNS(NS, 'svg');
  element.className = 'wind-compass';
  svg.setAttribute('viewBox', `${-cfg.boxPx / 2} ${-cfg.boxPx / 2} ${cfg.boxPx} ${cfg.boxPx}`);
  svg.setAttribute('aria-hidden', 'true');
  const part = (tag: string, name: string) => {
    const node = document.createElementNS(NS, tag);
    node.setAttribute('class', name);
    svg.append(node);
    return node;
  };
  const ring = part('ellipse', 'wind-ring'), ticks = part('path', 'wind-ticks'), light = part('path', 'wind-arrow'), dark = part('path', 'wind-arrow shade'), north = part('text', 'wind-north');
  ring.setAttribute('rx', String(R));
  element.append(svg);
  let key = '';

  return {
    element,
    sync(m, project) {
      const at = flatten(m, cfg.minTilt), env = project ? fullEnv(project.env) : null, next = [m[0], m[8], m[1], m[9]].map((v) => v.toFixed(3)).join() + getLang() + (env ? [env.windDirDeg, env.northDeg, env.windSpeed].join() : '');
      element.hidden = env === null;
      if (!env || next === key) return;
      key = next;
      north.textContent = t('compass.north');
      const place = (x: number, z: number, r: number, side = 0) => { const p = at(x * r - z * side, z * r + x * side); return `${p[0].toFixed(1)} ${p[1].toFixed(1)}`; };
      const [wx, wz] = weatherOf(env).wind, a = -env.northDeg * RAD, label = at(Math.sin(a) * cfg.labelPx, -Math.cos(a) * cfg.labelPx), still = env.windSpeed <= 0;
      ring.setAttribute('ry', (R * Math.abs(at(-m[8], m[0])[1]) / (Math.hypot(m[0], m[8]) || 1)).toFixed(1));
      ticks.setAttribute('d', [0, 90, 180, 270].map((deg) => { const b = a + deg * RAD; return `M${place(Math.sin(b), -Math.cos(b), R - 4)}L${place(Math.sin(b), -Math.cos(b), R + 4)}`; }).join(''));
      const half = (hand: 1 | -1) => (still ? '' : `M${cfg.arrow.map(([along, side]) => place(wx, wz, along, side * hand)).join('L')}Z`);
      light.setAttribute('d', half(-1));
      dark.setAttribute('d', half(1));
      north.setAttribute('x', label[0].toFixed(1));
      north.setAttribute('y', label[1].toFixed(1));
      element.title = `${t('env.windDir', { side: t(`compass.${SIDES[Math.round(env.windDirDeg / 45) % SIDES.length]}`) })}, ${dec(env.windSpeed, 1)} ${t('unit.ms')}`;
      element.setAttribute('aria-label', element.title);
      element.setAttribute('role', 'img');
    },
  };
}
