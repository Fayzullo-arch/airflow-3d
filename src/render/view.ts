import { Group, Plane, Raycaster, Scene, Vector2, Vector3, WebGPURenderer, type DirectionalLight, type Object3D, type Ray } from 'three/webgpu';
import editor from '../../config/editor.json';
import type { PlaceKind } from '../project/store';
import type { Project, Selection, Vec2, Vec3 } from '../contracts';
import { alongWall } from '../geometry/openings';
import { groundY } from '../annex/plan';
import { boundsOf, shapeToPoints, snapM, wallsOf } from '../geometry/shape';
import { live, t } from '../i18n';
import type { VoxelGrid } from '../voxel/voxelizer';
import { createCameraRig, type ViewKind } from './camera/cameraRig';
import { createPin } from './camera/pin';
import { createLighting } from './look/lighting';
import { onPicture } from './outdoor/assets';
import { attachMirror, setMirror } from './post/mirror';
import { createPost } from './post/pipeline';
import { pickHit, wallHit } from './pick/pick';
import { weatherOf } from '../solar/weather';
import { treeBox } from '../tree/crown';
import { surfaceProbe, type SurfaceProbe } from './field/surfaceLayers';
import { createBin } from './shell/dispose';
import { buildScene, buildVoxelShell, type Built, type PickInfo, type WallCut } from './scene';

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
  dispose(): void;
}
type Drag = { info: PickInfo; plane: Plane; grab: Vector3; startPos: Vec3; grabAlong: number; moved: boolean };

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
  let placing: PlaceKind | null = null, voxels: Object3D | null = null;
  let scheduled = false, last = 0, minMs = 1000 / editor.fps, frameCount = 0, fitted: string | null = null;
  let drag: Drag | null = null; const down = new Vector2();

  const frame = (now: number) => {
    if (now - last < minMs - FRAME_SLACK_MS) return void requestAnimationFrame(frame);
    scheduled = false;
    last = now;
    frameCount++;
    for (const fn of animators.values()) fn(Math.min(0.1, (now - lastAnim) / 1000));
    lastAnim = now;
    const turning = rig.sync(now);
    pin.sync(camera);
    for (const cut of cuts) {
      const inside = (camera.position.x - cut.a[0]) * cut.n[0] + (camera.position.z - cut.a[1]) * cut.n[1] > 0;
      cut.holder.visible = inside;
      cut.stub.visible = !inside;
    }
    if (ceiling) ceiling.mesh.visible = camera.position.y < ceiling.base;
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
    camera.updateProjectionMatrix();
    invalidate();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  const raycaster = new Raycaster();
  const ray = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const ndc = new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster;
  };
  const pickAt = (event: PointerEvent) => pickHit(ray(event), pickables);
  const setPlacing = (kind: PlaceKind | null) => {
    placing = kind;
    canvas.style.cursor = kind ? 'crosshair' : '';
  };
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !placing) return;
    setPlacing(null);
    handlers.cancelPlace?.();
  });
  const itemOf = (selection: Selection) => {
    if (!project || !('id' in selection)) return undefined;
    return selection.type === 'heater' ? project.heaters.find((h) => h.id === selection.id) : project.objects.find((o) => o.id === selection.id);
  };

  canvas.addEventListener('pointerdown', (event) => {
    down.set(event.clientX, event.clientY);
    if (event.button !== 0 || !project || placing) return;
    const picked = pickAt(event);
    if (!picked || picked.info.selection.type === 'room') return;
    const { hit, info } = picked;
    handlers.select(info.selection);
    if (info.drag === 'none' || !('id' in info.selection)) return;
    const id = info.selection.id;
    if (info.drag === 'floor') {
      const item = itemOf(info.selection);
      if (!item) return;
      drag = { info, plane: new Plane(new Vector3(0, 1, 0), -hit.point.y), grab: hit.point.clone(), startPos: item.pos, grabAlong: 0, moved: false };
    } else {
      const opening = project.openings.find((o) => o.id === id);
      const wall = opening && wallsOf(shapeToPoints(project.room.shape))[opening.wall];
      if (!opening || !wall) return;
      drag = { info, plane: new Plane(), grab: hit.point.clone(), startPos: [0, 0, 0], grabAlong: alongWall(wall, hit.point.x, hit.point.z) - opening.offset, moved: false };
    }
    controls.enabled = false;
    canvas.setPointerCapture(event.pointerId);
  }, { capture: true });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag || !project || !('id' in drag.info.selection)) return;
    const r = ray(event).ray;
    if (drag.info.drag === 'floor') {
      const point = r.intersectPlane(drag.plane, new Vector3());
      if (!point) return;
      if (!drag.moved) { drag.moved = true; handlers.dragStart(); }
      const [x, y, z] = drag.startPos;
      handlers.moveItem(drag.info.selection, [snapM(x + point.x - drag.grab.x), y, snapM(z + point.z - drag.grab.z)]);
    } else {
      const hit = wallHit(project, r);
      if (!hit) return;
      if (!drag.moved) { drag.moved = true; handlers.dragStart(); }
      handlers.moveOpening(drag.info.selection.id, snapM(hit.along - drag.grabAlong), hit.wall);
    }
  });
  const release = (event: PointerEvent) => {
    if (drag) {
      const moved = drag.moved;
      if (moved) handlers.dragEnd();
      drag = null;
      controls.enabled = true;
      if (moved) return;
    }
    if (event.button !== 0 || !project || down.distanceTo(new Vector2(event.clientX, event.clientY)) > 4) return;
    if (placing) {
      const hit = wallHit(project, ray(event).ray);
      if (!hit) return;
      const kind = placing;
      setPlacing(null);
      return handlers.place?.(kind, hit.wall, hit.along);
    }
    const picked = pickAt(event), field = handlers.fieldPick?.(raycaster.ray) ?? null;
    const item = picked && picked.info.selection.type !== 'room' ? picked : null;
    if (field && (!item || field.deposit !== undefined || field.distance < item.hit.distance)) {
      const rect = canvas.getBoundingClientRect();
      if (item && field.deposit !== undefined) handlers.select(item.info.selection);
      pin.set(raycaster.ray, field.distance);
      return handlers.probe?.([event.clientX - rect.left, event.clientY - rect.top], field.cell, field.deposit);
    }
    pin.set(null);
    handlers.probe?.(null, -1);
    handlers.select(picked?.info.selection ?? { type: 'env' });
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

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
