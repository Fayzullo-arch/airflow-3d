import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Color, MOUSE, PerspectiveCamera, Quaternion, Vector3, type Scene } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Project, Vec3 } from '../../contracts';
import { houseBox } from '../../annex/plan';
import { boundsOf, shapeToPoints } from '../../geometry/shape';
import { live, t } from '../../i18n';
import { createCompass } from './compass';

export type ViewKind = 'top' | 'side' | 'orbit';
export interface CameraRig { camera: PerspectiveCamera; controls: OrbitControls; setView(kind: ViewKind, instant?: boolean): void; fit(): void; look(from: Vec3, to: Vec3): void; frame(dir: Vec3, reach: number): [Vec3, Vec3]; sync(now: number): boolean; dispose(): void }
type Tween = { t0: number; from: Vector3; turn: Quaternion; target0: Vector3; target1: Vector3; dist0: number; dist1: number };

const c = editor.camera, FLIP = [1, -1, 1];
const FACES = [
  { key: 'front', n: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0], css: '' },
  { key: 'back', n: [0, 0, -1], u: [-1, 0, 0], v: [0, -1, 0], css: 'rotateY(180deg)' },
  { key: 'right', n: [1, 0, 0], u: [0, 0, -1], v: [0, -1, 0], css: 'rotateY(90deg)' },
  { key: 'left', n: [-1, 0, 0], u: [0, 0, 1], v: [0, -1, 0], css: 'rotateY(-90deg)' },
  { key: 'top', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1], css: 'rotateX(90deg)' },
  { key: 'bottom', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1], css: 'rotateX(-90deg)' },
];
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const HOME_ICON = svg('M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-6h3v6h5V9.5');
const LENS = 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M8 11h6';
const TOOL_ICONS = {
  zoomIn: svg(`${LENS}M11 8v6`), zoomOut: svg(LENS), fit: svg('M12 3v3M12 18v3M3 12h3M18 12h3M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 12h2'),
  full: svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'), exitFull: svg('M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'),
};

export function createCameraRig(host: HTMLElement, canvas: HTMLCanvasElement, scene: Scene, invalidate: () => void, projectOf: () => Project | null): CameraRig {
  const camera = new PerspectiveCamera(c.fov, 1, c.near, c.far);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.mouseButtons = { LEFT: null, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN };
  for (const type of ['mousedown', 'auxclick'] as const) canvas.addEventListener(type, (event) => { if (event.button === 1) event.preventDefault(); });
  controls.addEventListener('change', invalidate);
  let tween: Tween | null = null, shown = '';
  controls.addEventListener('start', () => { tween = null; });

  const go = (dir: Vector3, target: Vector3, dist: number, instant: boolean) => {
    const to = dir.clone().normalize();
    if (1 - Math.abs(to.y) < c.poleEps) to.set(0, Math.sign(to.y), c.poleEps).normalize();
    if (instant) {
      tween = null;
      camera.position.copy(target).addScaledVector(to, dist);
      controls.target.copy(target);
      controls.update();
      return invalidate();
    }
    const offset = camera.position.clone().sub(controls.target), from = offset.clone().normalize();
    tween = { t0: performance.now(), from, turn: new Quaternion().setFromUnitVectors(from, to), target0: controls.target.clone(), target1: target.clone(), dist0: offset.length(), dist1: dist };
    invalidate();
  };
  const frameOf = () => {
    const project = projectOf();
    if (!project) return null;
    const b = houseBox(project), h = b.top - b.low;
    const target = new Vector3((b.minX + b.maxX) / 2, (b.top + b.low) / 2, (b.minZ + b.maxZ) / 2);
    return { target, reach: (project.annexes?.length ? Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ, h) * c.houseScale : Math.max(b.maxX - b.minX, b.maxZ - b.minZ, h) * c.reachScale) + c.reachPad };
  };
  const setView = (kind: ViewKind, instant = false) => {
    const frame = frameOf();
    if (frame) go(new Vector3().fromArray(kind === 'top' ? c.topDir : kind === 'side' ? c.sideDir : c.orbitDir), frame.target, frame.reach, instant);
  };
  const offset = () => camera.position.clone().sub(controls.target);
  const zoom = (k: number) => go(offset(), controls.target.clone(), Math.min(c.distM[1], Math.max(c.distM[0], offset().length() * k)), false);
  const fit = () => {
    const frame = frameOf();
    if (frame) go(offset(), frame.target, frame.reach, false);
  };

  const tools = document.createElement('div');
  tools.className = 'view-tools';
  tools.setAttribute('role', 'toolbar');
  const texts = [live(() => tools.setAttribute('aria-label', t('tools.label')))];
  const tool = (key: keyof typeof TOOL_ICONS, run: () => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', run);
    tools.append(button);
    let icon = key;
    const show = () => {
      button.innerHTML = TOOL_ICONS[icon];
      button.title = t(`tools.${icon}`);
      button.setAttribute('aria-label', button.title);
    };
    texts.push(live(show));
    return (next: keyof typeof TOOL_ICONS) => { icon = next; show(); };
  };
  tool('zoomIn', () => zoom(c.zoomStep));
  tool('zoomOut', () => zoom(1 / c.zoomStep));
  tool('fit', fit);
  const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : (host.closest('.viewport-wrap') ?? host).requestFullscreen()).catch(() => undefined);
  const fullIcon = document.fullscreenEnabled ? tool('full', toggleFull) : () => undefined; // iPhone has no full screen for a part of a page
  const onFull = () => fullIcon(document.fullscreenElement?.contains(host) && document.fullscreenElement !== document.documentElement ? 'exitFull' : 'full');
  const onKey = (event: KeyboardEvent) => {
    if (event.code !== editor.fullscreen.key || event.repeat || event.ctrlKey || event.altKey || event.metaKey || (event.target as HTMLElement).closest('input:not([type=range]):not([type=checkbox]), select, textarea')) return;
    toggleFull();
  };
  window.addEventListener('keydown', onKey);
  document.addEventListener('fullscreenchange', onFull);
  onFull();

  const wrap = document.createElement('div'), stage = document.createElement('div'), box = document.createElement('div'), home = document.createElement('button');
  wrap.className = 'view-cube';
  wrap.setAttribute('role', 'group');
  wrap.style.setProperty('--cube', `${c.cubePx}px`);
  stage.className = 'view-cube-stage';
  box.className = 'view-cube-box';
  for (const f of FACES) {
    const face = document.createElement('div');
    face.className = 'view-cube-face';
    face.style.transform = `${f.css} translateZ(${c.cubePx / 2}px)`;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const center = i === 0 && j === 0, cell = document.createElement(center ? 'button' : 'div');
      const dir = new Vector3().fromArray(f.n).addScaledVector(new Vector3().fromArray(f.u), i).addScaledVector(new Vector3().fromArray(f.v), j);
      cell.className = center ? 'view-cube-cell view-cube-center' : 'view-cube-cell';
      cell.dataset.dir = dir.toArray().join(',');
      if (center) {
        texts.push(live(() => { cell.textContent = t(`cube.${f.key}`); }));
        cell.setAttribute('type', 'button');
      }
      cell.addEventListener('click', () => go(dir, controls.target.clone(), camera.position.distanceTo(controls.target), false));
      face.append(cell);
    }
    box.append(face);
  }
  const hot = (dir: string | undefined) => box.querySelectorAll<HTMLElement>('.view-cube-cell').forEach((el) => el.classList.toggle('hot', dir !== undefined && el.dataset.dir === dir));
  box.addEventListener('pointerover', (event) => hot((event.target as HTMLElement).dataset.dir));
  box.addEventListener('pointerleave', () => hot(undefined));
  home.type = 'button';
  home.className = 'view-cube-home';
  texts.push(live(() => {
    wrap.setAttribute('aria-label', t('cube.label'));
    stage.title = `${t('help.cube')}\n${t('help.mouse')}`;
    home.title = t('cube.home');
    home.setAttribute('aria-label', home.title);
  }));
  home.innerHTML = HOME_ICON;
  home.addEventListener('click', () => setView('orbit'));
  const compass = createCompass();
  stage.append(box, home);
  wrap.append(stage, compass.element);
  host.append(wrap, tools);

  const paint = (redraw: boolean) => {
    scene.background = new Color(editor.theme.viewBg[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark']);
    if (redraw) invalidate();
  };
  const themeWatch = new MutationObserver(() => paint(true));
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  paint(false);
  const step = new Quaternion(), dir = new Vector3();

  return {
    camera,
    controls,
    setView, fit,
    frame(dir, reach) { // camera point and target that show our own room from a direction
      const b = boundsOf(shapeToPoints((projectOf() as Project).room.shape)), to: Vec3 = [(b.minX + b.maxX) / 2, editor.report.lookY, (b.minZ + b.maxZ) / 2], far = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) * reach / Math.hypot(...dir);
      return [dir.map((v, a) => to[a] + v * far) as Vec3, to];
    },
    look(from, to) { const target = new Vector3(...to), dir = new Vector3(...from).sub(target); go(dir, target, dir.length(), true); },
    sync(now) {
      if (tween) {
        const k = Math.min(1, Math.max(0, (now - tween.t0) / c.tweenMs)), e = k * k * (3 - 2 * k);
        dir.copy(tween.from).applyQuaternion(step.identity().slerp(tween.turn, e));
        controls.target.lerpVectors(tween.target0, tween.target1, e);
        camera.position.copy(controls.target).addScaledVector(dir, tween.dist0 + (tween.dist1 - tween.dist0) * e);
        controls.update();
        if (k >= 1) tween = null;
      }
      camera.updateMatrixWorld();
      const m = camera.matrixWorldInverse.elements, css: number[] = [];
      compass.sync(m, projectOf());
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) css.push(i < 3 && j < 3 ? FLIP[i] * FLIP[j] * m[j * 4 + i] : i === j ? 1 : 0);
      const transform = `translateZ(calc(var(--cube) * -1)) matrix3d(${css.map((x) => x.toFixed(4)).join(',')})`;
      if (transform !== shown) box.style.transform = shown = transform;
      return tween !== null;
    },
    dispose() {
      themeWatch.disconnect();
      texts.forEach((off) => off());
      document.removeEventListener('fullscreenchange', onFull);
      window.removeEventListener('keydown', onKey);
      controls.dispose();
      wrap.remove();
      tools.remove();
    },
  };
}
