import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Vector3, type Camera, type Group } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { catalogItem } from '../../catalog';
import type { PersonPose, Project, SceneObject, Selection } from '../../contracts';
import { boxOf, type Box } from '../../geometry/objects';
import { live, t } from '../../i18n';
import { POSES, isPerson, poseOf } from '../../people/body';

const { gapPx, edgePx } = editor.poseBar;
export interface PoseBar { sync(project: Project, selection: Selection): void }

// 3 buttons next to the selected person: stand, sit, lie; every frame the position is taken from the screen edge of the person's box
export function createPoseBar(host: HTMLElement, view: { overlay: Group; invalidate(): void }, edit: (id: string, patch: Partial<SceneObject>) => void): PoseBar {
  const bar = document.createElement('div'), point = new Vector3();
  let box: Box | null = null, id = '';
  const buttons = POSES.map((pose): [PersonPose, HTMLButtonElement] => {
    const button = document.createElement('button'), text = document.createTextNode(''), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    button.type = 'button';
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', catalogItem(`person-${pose}`)?.icon ?? '');
    svg.append(path);
    button.append(svg, text);
    live(() => { button.title = t(`person.${pose}`); text.data = t(`pose.${pose}`); });
    button.addEventListener('click', () => edit(id, { pose }));
    return [pose, button];
  });
  bar.className = 'pose-bar';
  bar.setAttribute('role', 'group');
  live(() => bar.setAttribute('aria-label', t('person.pose')));
  bar.hidden = true;
  bar.append(...buttons.map(([, button]) => button));
  host.append(bar);

  const place = (camera: Camera) => {
    if (!box) return;
    const w = host.clientWidth, h = host.clientHeight, { min, max } = box;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, behind = false;
    for (let k = 0; k < 8; k++) {
      point.set(k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]).project(camera);
      const x = ((point.x + 1) / 2) * w, y = ((1 - point.y) / 2) * h;
      behind ||= point.z > 1;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    bar.hidden = behind || right < 0 || left > w || bottom < 0 || top > h;
    if (bar.hidden) return;
    const own = bar.offsetWidth, tall = bar.offsetHeight, x = right + gapPx + own + edgePx <= w ? right + gapPx : left - gapPx - own;
    bar.style.left = `${Math.max(edgePx, Math.min(w - own - edgePx, x))}px`;
    bar.style.top = `${Math.max(edgePx, Math.min(h - tall - edgePx, (top + bottom - tall) / 2))}px`;
  };
  const hook = new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(6), 3)), new LineBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })); // not drawn, it only gives the camera of the frame
  hook.frustumCulled = false;
  hook.visible = false;
  hook.onBeforeRender = (_renderer, _scene, camera) => place(camera);
  view.overlay.add(hook);

  return {
    sync(project, selection) {
      const o = selection.type === 'object' ? project.objects.find((item) => item.id === selection.id && isPerson(item)) : undefined;
      if (!o && !box) return;
      box = o ? boxOf(o) : null;
      hook.visible = !!o;
      if (o) { id = o.id; buttons.forEach(([pose, button]) => button.setAttribute('aria-pressed', String(pose === poseOf(o)))); } else bar.hidden = true;
      view.invalidate();
    },
  };
}
