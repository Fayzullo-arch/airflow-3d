import { Plane, Vector2, Vector3, type Camera, type Object3D, type Raycaster } from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import editor from '../../../config/editor.json';
import type { Project, Selection, Vec3 } from '../../contracts';
import { alongWall } from '../../geometry/openings';
import { shapeToPoints, snapM, wallsOf } from '../../geometry/shape';
import type { PlaceKind } from '../../project/store';
import type { PickInfo } from '../scene';
import type { ViewHandlers } from '../view';
import { pickHit, wallHit } from './pick';

type Drag = { pointer: number; info: PickInfo; plane: Plane; grab: Vector3; startPos: Vec3; grabAlong: number; moved: boolean };
interface Deps {
  canvas: HTMLCanvasElement; camera: Camera; controls: OrbitControls; raycaster: Raycaster; handlers: ViewHandlers;
  pin: { set(ray: Raycaster['ray'] | null, distance?: number): void };
  project(): Project | null; selected(): Selection; pickables(): Object3D[];
}
const CLICK_PX = 4, { tapPx, dragPx } = editor.phone;

// Mouse: pressing selects and drags at once. Finger: a tap selects, only the selected item is dragged, so turning the view never moves furniture; two fingers always belong to the camera
export function attachGestures({ canvas, camera, controls, raycaster, handlers, pin, project, selected, pickables }: Deps): { setPlacing(kind: PlaceKind | null): void } {
  const down = new Vector2(), fingers = new Set<number>();
  let drag: Drag | null = null, placing: PlaceKind | null = null, several = false;
  const ray = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), camera);
    return raycaster;
  };
  const pickAt = (event: PointerEvent) => pickHit(ray(event), pickables());
  const shift = (event: PointerEvent) => down.distanceTo(new Vector2(event.clientX, event.clientY));
  const setPlacing = (kind: PlaceKind | null) => {
    placing = kind;
    canvas.style.cursor = kind ? 'crosshair' : '';
  };
  const endDrag = (): boolean => {
    const moved = drag?.moved ?? false;
    if (moved) handlers.dragEnd();
    if (drag) controls.enabled = controls.enableRotate = true;
    drag = null;
    return moved;
  };
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !placing) return;
    setPlacing(null);
    handlers.cancelPlace?.();
  });

  canvas.addEventListener('pointerdown', (event) => {
    const touch = event.pointerType === 'touch', now = project();
    if (touch) {
      if (fingers.size === 0) several = false;
      fingers.add(event.pointerId);
      if (fingers.size > 1) { several = true; endDrag(); return; }
    }
    down.set(event.clientX, event.clientY);
    if (event.button !== 0 || !now || placing) return;
    const picked = pickAt(event);
    if (!picked || picked.info.selection.type === 'room') return;
    const { hit, info } = picked, own = info.selection, chosen = selected();
    if (!touch) handlers.select(own);
    else if (!('id' in own) || !('id' in chosen) || chosen.type !== own.type || chosen.id !== own.id) return;
    if (info.drag === 'none' || !('id' in own)) return;
    if (info.drag === 'floor') {
      const item = own.type === 'heater' ? now.heaters.find((h) => h.id === own.id) : now.objects.find((o) => o.id === own.id);
      if (!item) return;
      drag = { pointer: event.pointerId, info, plane: new Plane(new Vector3(0, 1, 0), -hit.point.y), grab: hit.point.clone(), startPos: item.pos, grabAlong: 0, moved: false };
    } else {
      const opening = now.openings.find((o) => o.id === own.id), wall = opening && wallsOf(shapeToPoints(now.room.shape))[opening.wall];
      if (!opening || !wall) return;
      drag = { pointer: event.pointerId, info, plane: new Plane(), grab: hit.point.clone(), startPos: [0, 0, 0], grabAlong: alongWall(wall, hit.point.x, hit.point.z) - opening.offset, moved: false };
    }
    if (touch) controls.enableRotate = false; // the controls still count this finger, so a second one zooms
    else controls.enabled = false;
    canvas.setPointerCapture(event.pointerId);
  }, { capture: true });

  canvas.addEventListener('pointermove', (event) => {
    const now = project();
    if (!drag || !now || event.pointerId !== drag.pointer || !('id' in drag.info.selection)) return;
    if (!drag.moved && event.pointerType === 'touch' && shift(event) < dragPx) return;
    const r = ray(event).ray, start = () => { if (drag && !drag.moved) { drag.moved = true; handlers.dragStart(); } };
    if (drag.info.drag === 'floor') {
      const point = r.intersectPlane(drag.plane, new Vector3());
      if (!point) return;
      start();
      const [x, y, z] = drag.startPos;
      handlers.moveItem(drag.info.selection, [snapM(x + point.x - drag.grab.x), y, snapM(z + point.z - drag.grab.z)]);
    } else {
      const hit = wallHit(now, r);
      if (!hit) return;
      start();
      handlers.moveOpening(drag.info.selection.id, snapM(hit.along - drag.grabAlong), hit.wall);
    }
  });

  canvas.addEventListener('pointercancel', (event) => { fingers.delete(event.pointerId); endDrag(); });
  canvas.addEventListener('pointerup', (event) => {
    const touch = event.pointerType === 'touch', now = project();
    fingers.delete(event.pointerId);
    if (endDrag() || (touch && several)) return;
    if (event.button !== 0 || !now || shift(event) > (touch ? tapPx : CLICK_PX)) return;
    if (placing) {
      const hit = wallHit(now, ray(event).ray);
      if (!hit) return;
      const kind = placing;
      setPlacing(null);
      return handlers.place?.(kind, hit.wall, hit.along);
    }
    const picked = pickAt(event), item = picked && picked.info.selection.type !== 'room' ? picked : null, shell = item ? null : picked;
    const layer = handlers.fieldPick?.(raycaster.ray) ?? null, field = layer ?? (shell && handlers.shellPick?.(shell.hit, raycaster.ray)) ?? null; // without a section plane: the air at the clicked wall, floor or ceiling
    if (field && (!item || field.deposit !== undefined || field.distance < item.hit.distance)) {
      const rect = canvas.getBoundingClientRect();
      if (item && (touch || field.deposit !== undefined)) handlers.select(item.info.selection);
      else if (!layer && shell) handlers.select(shell.info.selection);
      pin.set(raycaster.ray, field.distance);
      return handlers.probe?.([event.clientX - rect.left, event.clientY - rect.top], field.cell, field.deposit);
    }
    pin.set(null);
    handlers.probe?.(null, -1);
    handlers.select(picked?.info.selection ?? { type: 'env' });
  });
  return { setPlacing };
}
