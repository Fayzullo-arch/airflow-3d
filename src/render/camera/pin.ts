import { Vector3, type Camera, type Ray } from 'three/webgpu';
import editor from '../../../config/editor.json';

export type PinDetail = [number, number] | null;

export function createPin(host: HTMLElement) {
  let point: Vector3 | null = null, sent = '';
  const ndc = new Vector3();
  return {
    set(ray: Ray | null, distance = 0) {
      point = ray ? ray.at(distance, new Vector3()) : null;
      sent = '';
    },
    sync(camera: Camera) {
      if (!point) return;
      ndc.copy(point).project(camera);
      const w = host.clientWidth, h = host.clientHeight, front = ndc.z > -1 && ndc.z < 1;
      const detail: PinDetail = front ? [((ndc.x + 1) / 2) * w, ((1 - ndc.y) / 2) * h] : null;
      const key = detail ? `${detail[0].toFixed(1)},${detail[1].toFixed(1)}` : '-';
      if (key === sent) return;
      sent = key;
      host.dispatchEvent(new CustomEvent<PinDetail>(editor.pinEvent, { bubbles: true, detail }));
    },
  };
}
