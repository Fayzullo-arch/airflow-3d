import { Group, Raycaster, Scene, Vector2, WebGPURenderer, type DirectionalLight, type Intersection, type Object3D, type Ray } from 'three/webgpu';
import editor from '../../config/editor.json';
import type { PlaceKind } from '../project/store';
import type { Project, Selection, Vec2, Vec3 } from '../contracts';
import { groundY } from '../annex/plan';
import { boundsOf, shapeToPoints } from '../geometry/shape';
import { live, t } from '../i18n';
import type { VoxelGrid } from '../voxel/voxelizer';
import { createCameraRig, type ViewKind } from './camera/cameraRig';
import { createPin } from './camera/pin';
import { createLighting } from './look/lighting';
import { onPicture } from './outdoor/assets';
import { attachMirror, setMirror } from './post/mirror';
import { createPost } from './post/pipeline';
import { attachGestures } from './pick/gestures';
import { weatherOf } from '../solar/weather';
import { treeBox } from '../tree/crown';
import { surfaceProbe, type SurfaceProbe } from './field/surfaceLayers';
import { createBin } from './shell/dispose';
import { buildScene, buildVoxelShell, type Built, type WallCut } from './scene';

const FRAME_SLACK_MS = 3;
export interface ViewHandlers {
  select(selection: Selection): void;
  dragStart(): void;
  dragEnd(): void;
  moveItem(selection: Selection, pos: Vec3): void;
  moveOpening(id: string, offset: number, wall: number): void;
  place?(kind: PlaceKind, wall: number, along: number): void;
  cancelPlace?(): void;
  fieldPick?(ray: Ray): { cell: number; distance: number; deposit?: number } | null;
  shellPick?(hit: Intersection, ray: Ray): { cell: number; distance: number; deposit?: number } | null;
  probe?(screen: Vec2 | null, cell: number, deposit?: number): void;
}
export interface View {
  update(project: Project, selection: Selection): void;
  setVoxels(grid: VoxelGrid | null): void;
  setView(kind: ViewKind): void; look(from: Vec3, to: Vec3): void;
  setEco(eco: boolean): void;
  setShadows(on: boolean): void;
  setField(shown: boolean): void;
  frames(): number;
  pxPerM(): number; // how many CSS pixels 1 m takes on the screen at the target point
  overlay: Group;
  sun: DirectionalLight;
  invalidate(): void;
  setShowVoxels(on: boolean): void;
  setAnimator(fn: ((dt: number) => void) | null, key?: string): void;
  setRenderScale(scale: number): void;
  probeAt(screen: Vec2): void;
  armPlacement(kind: PlaceKind | null): void;
  surfaceHit(from: Vec3, dir: Vec3, far: number): { distance: number; normal: Vec3 } | null;
  note(html: string | null): void;
  capture(): Promise<Blob | null>;
  shots(size: [number, number], marks: Group, next: (() => boolean)[]): Promise<Blob[] | null>; // pictures for the conclusion: fixed size and direction, without the field layers; next prepares each one (false = stop); the room is rebuilt once for all of them, then the screen returns to what it was
  dispose(): void;
}

export async function createView(host: HTMLElement, device: GPUDevice | undefined, handlers: ViewHandlers): Promise<View> {
  const canvas = document.createElement('canvas');
  canvas.className = 'view-canvas';
  live(() => canvas.setAttribute('aria-label', t('app.viewport')));
  const noteEl = document.createElement('div');
  noteEl.className = 'view-note';
  noteEl.hidden = true;
  host.append(canvas, noteEl);
  let probe: SurfaceProbe | null = null;
  const overlay = new Group();
  let voxelsOn = false, renderScale = 1, lastAnim = 0, effects = true, selected: Selection = { type: 'none' };
  const animators = new Map<string, (dt: number) => void>();

  const renderer = new WebGPURenderer({ canvas, device, antialias: true });
  renderer.setPixelRatio(1);
  await renderer.init();
  const bin = createBin(renderer), scene = new Scene(), lighting = createLighting(renderer, scene);
  scene.add(overlay);
  let project: Project | null = null;
  let content = new Group();
  let pickables: Object3D[] = [];
  let cuts: WallCut[] = [];
  let ceiling: Built['ceiling'] | null = null;
  let voxels: Object3D | null = null;
  let scheduled = false, last = 0, minMs = 1000 / editor.fps, frameCount = 0, fitted: string | null = null;

  // Walls between the camera and the room are cut, the ceiling is hidden when seen from above
  const stage = () => {
    for (const cut of cuts) {
      const inside = (camera.position.x - cut.a[0]) * cut.n[0] + (camera.position.z - cut.a[1]) * cut.n[1] > 0;
      cut.holder.visible = inside;
      cut.stub.visible = !inside;
    }
    if (ceiling) ceiling.mesh.visible = camera.position.y < ceiling.base;
  };
  const frame = (now: number) => {
    if (now - last < minMs - FRAME_SLACK_MS) return void requestAnimationFrame(frame);
    scheduled = false;
    last = now;
    frameCount++;
    for (const fn of animators.values()) fn(Math.min(0.1, (now - lastAnim) / 1000));
    lastAnim = now;
    const turning = rig.sync(now);
    pin.sync(camera);
    stage();
    if (animators.size) lighting.touch();
    post.render();
    bin.flush();
    if (animators.size || turning) invalidate();
  };
  const invalidate = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(frame);
  };
  const rig = createCameraRig(host, canvas, scene, invalidate, () => project), { camera, controls } = rig, pin = createPin(host), post = createPost(renderer, scene, camera, lighting);
  attachMirror(camera, overlay);
  onPicture(invalidate);

  const resize = () => {
    const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(renderScale);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = (360 / Math.PI) * Math.atan(Math.tan((editor.camera.fov * Math.PI) / 360) / Math.min(1, camera.aspect)); // on a tall phone screen the room still fits by width
    camera.updateProjectionMatrix();
    invalidate();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  const raycaster = new Raycaster();
  const { setPlacing } = attachGestures({ canvas, camera, controls, raycaster, handlers, pin, project: () => project, selected: () => selected, pickables: () => pickables });

  const showVoxels = () => {
    if (voxels) voxels.visible = voxelsOn;
    invalidate();
  };
  resize();

  const api: View = {
    update(next, selection) {
      [project, selected] = [next, selection];
      bin.drop(content);
      const built = buildScene(next, selection);
      content = built.group;
      probe = null;
      pickables = built.pickables;
      cuts = built.cuts;
      ceiling = built.ceiling;
      scene.add(content);
      const room = { ...boundsOf(shapeToPoints(next.room.shape)), top: next.room.height, low: groundY(next) }, annexes = (next.annexes ?? []).map((a) => `${a.place}${a.wall}`).join();
      lighting.fit(room, treeBox(next));
      post.setRoom(room, weatherOf(next.env).haze);
      if (fitted === null) rig.setView('orbit', true); else if (annexes && annexes !== fitted) rig.fit(); // a new neighboring room should fit on the screen too
      fitted = annexes;
      invalidate();
    },
    setVoxels(grid) {
      if (voxels) bin.drop(voxels);
      voxels = grid ? buildVoxelShell(grid) : null;
      if (voxels) scene.add(voxels);
      showVoxels();
    },
    setView: (kind) => rig.setView(kind), look: rig.look,
    pxPerM: () => host.clientHeight / (2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360)),
    setEco(eco) { minMs = 1000 / (eco ? editor.ecoFps : editor.fps); },
    // Eco and low quality: the shadow map, floor reflection, bloom and light shafts are off
    setShadows(on) {
      if (on === effects) return;
      effects = on;
      lighting.setShadows(on);
      post.set(on);
      setMirror(on);
      if (project) api.update(project, selected);
    },
    setField: post.setField,
    frames: () => frameCount,
    overlay,
    sun: lighting.sun,
    invalidate,
    setShowVoxels(on) { if (on !== voxelsOn) { voxelsOn = on; showVoxels(); } },
    setAnimator(fn, key = 'fields') {
      if (fn && !animators.size) lastAnim = performance.now();
      if (fn) animators.set(key, fn);
      else animators.delete(key);
      if (fn) invalidate();
    },
    setRenderScale(scale) { if (scale !== renderScale) { renderScale = scale; resize(); } },
    probeAt(screen) {
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(new Vector2((screen[0] / rect.width) * 2 - 1, -(screen[1] / rect.height) * 2 + 1), camera);
      const field = handlers.fieldPick?.(raycaster.ray);
      pin.set(field ? raycaster.ray : null, field?.distance);
      handlers.probe?.(field ? screen : null, field?.cell ?? -1, field?.deposit);
    },
    armPlacement: setPlacing,
    surfaceHit: (from, dir, far) => (probe ??= surfaceProbe(content))(from, dir, far),
    note(html) {
      noteEl.hidden = html === null;
      if (html !== null && noteEl.innerHTML !== html) noteEl.innerHTML = html;
    },
    async capture() {
      await post.renderAsync();
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    },
    async shots([w, h], marks, next) {
      if (!project) return null;
      const now = project, was = selected, from = camera.position.clone(), to = controls.target.clone(), away = overlay.children.filter((o) => !o.userData.scenery);
      overlay.remove(...away);
      overlay.add(marks);
      try {
        api.update(now, { type: 'none' });
        renderer.setPixelRatio(1);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.fov = editor.camera.fov;
        camera.updateProjectionMatrix();
        rig.look(...rig.frame(editor.report.dir as Vec3, editor.report.reach));
        camera.updateMatrixWorld();
        stage();
        const out: Blob[] = [];
        for (const prepare of next) {
          if (!prepare()) return null;
          await post.renderAsync();
          const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
          if (!picture) return null;
          out.push(picture);
        }
        return out;
      } finally {
        overlay.remove(marks);
        overlay.add(...away);
        rig.look(from.toArray() as Vec3, to.toArray() as Vec3);
        api.update(now, was);
        resize();
      }
    },
    dispose() {
      observer.disconnect();
      rig.dispose();
      bin.clear(content);
      renderer.dispose();
      canvas.remove();
      noteEl.remove();
    },
  };
  return api;
}
