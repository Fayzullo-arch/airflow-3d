import editor from '../../config/editor.json';
import type { Heater, SceneObject, Vec3 } from '../contracts';
import { clamp, roundM } from '../geometry/shape';
import { tvLayout } from './parts';

export function fitTv(h: Heater): Heater {
  const stand = h.stand !== false, tv = tvLayout(h.tvInch ?? 55, stand), even = (v: number) => Math.round(v / 0.02) * 0.02;
  return { ...h, stand, size: tv.size.map((v) => roundM(even(v))) as Vec3, powerW: tv.powerW, pos: [h.pos[0], stand ? 0 : editor.tv.wallY, h.pos[2]] };
}

// Corner shape: when the side part is added the depth goes into seatM, when removed it comes back; freeM stays open on every side so that there is room left
export function fitCorner(o: SceneObject, was: SceneObject): SceneObject {
  if (o.kind !== 'sofa' && o.kind !== 'bench') return o;
  const cfg = editor.corner, even = (v: number) => roundM(Math.round(v / 0.02) * 0.02), [w, h, d] = o.size;
  if (!o.corner) { const { seatM, ...rest } = o; delete rest.corner; return { ...rest, size: [even(w), h, was.corner && seatM ? seatM : even(d)] }; }
  const grown: Vec3 = was.corner ? [w, h, d] : [Math.max(w, cfg[o.kind].w), h, cfg[o.kind].d], seat = o.seatM ?? (was.corner ? editor.parts[o.kind].seatM : d);
  const size: Vec3 = [even(grown[0]), h, even(grown[2])], most = Math.min(size[0], size[2]) - cfg.freeM;
  return { ...o, size, seatM: even(clamp(seat, [cfg.seatM[0], Math.max(cfg.seatM[0], Math.min(cfg.seatM[1], most))])) };
}
