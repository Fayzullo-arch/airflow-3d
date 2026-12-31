import { CylinderGeometry, Group, Mesh, Vector3, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';
import { fabric, wood } from '../look/textiles';
import { soft } from '../models/furniture';

const COLOR = { oak: '#c89a64', seat: '#5d6b70', cover: '#4f7470', pillow: '#d8cfbd', piping: '#446561' };
const UP = new Vector3(0, 1, 0);

// Ikki nuqta orasidagi dumaloq tayoq (qiya oyoq va ustunlar uchun)
export function rod(from: Vec3, to: Vec3, r0: number, r1: number, material: Material): Mesh {
  const a = new Vector3(...from), b = new Vector3(...to), dir = b.clone().sub(a), mesh = new Mesh(new CylinderGeometry(r1, r0, dir.length(), 14), material);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  return mesh;
}

export function chair([w, h, d]: Vec3): Group {
  const group = new Group(), p = editor.parts.chair, oak = wood(COLOR.oak, 0.45), cover = fabric(COLOR.seat), top = h * p.seatShare, frame = top - p.seatM, x = w / 2 - 0.035, z = d / 2 - 0.035;
  for (const s of [-1, 1]) {
    group.add(
      rod([s * x, 0, z], [s * (x - 0.03), frame, z - 0.05], 0.011, 0.018, oak),
      rod([s * x, 0, -z], [s * (x - 0.03), frame, -z + 0.06], 0.011, 0.018, oak),
      rod([s * (x - 0.03), frame, -z + 0.06], [s * (x - 0.02), h - 0.02, -d / 2 + 0.02], 0.017, 0.012, oak),
      rod([s * (x - 0.012), frame * 0.45, z - 0.022], [s * (x - 0.012), frame * 0.45, -z + 0.026], 0.008, 0.008, oak),
    );
  }
  for (const s of [-1, 1]) group.add(rod([-x + 0.03, frame - 0.02, s * (z - 0.055)], [x - 0.03, frame - 0.02, s * (z - 0.055)], 0.014, 0.014, oak));
  group.add(soft(w - 0.02, p.seatM + 0.012, d - 0.09, 0, frame, 0.03, cover, 0.024));
  // Egilgan suyanchiq: besh bo'lak yoy bo'ylab
  const n = 5, wide = w - 0.05, high = (h - top) * 0.5, low = h - high - 0.01;
  for (let k = 0; k < n; k++) {
    const u = (k + 0.5) / n - 0.5, pad = soft(wide / n + 0.012, high, 0.032, u * wide, low, -d / 2 + 0.046 + (0.25 - u * u) * 0.02, cover, 0.014);
    pad.rotation.y = -u * 0.16;
    group.add(pad);
  }
  return group;
}

export function armchair([w, h, d]: Vec3): Group {
  const group = new Group(), p = editor.parts.armchair, cover = fabric(COLOR.cover), side = fabric(COLOR.piping), oak = wood(COLOR.oak, 0.45);
  const arm = Math.min(p.armM, w * p.armShare), back = Math.min(p.backM, d * p.backShare), leg = Math.min(p.legM, h * p.legShare), seat = h * p.seatShare, armTop = h * p.armTop.fabric, base = leg + (seat - leg) * 0.45, inner = w - 2 * arm;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) group.add(rod([sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06)], [sx * (w / 2 - p.footInsetM), leg + 0.01, sz * (d / 2 - p.footInsetM)], 0.012, 0.022, oak));
  group.add(soft(w - 0.03, base - leg, d - 0.04, 0, leg, 0.005, side, 0.03));
  for (const s of [-1, 1]) {
    const pad = soft(arm, armTop - leg - 0.02, d - 0.06, s * (w / 2 - arm / 2 - 0.006), leg + 0.02, 0.02, cover, arm * 0.48);
    pad.rotation.z = -s * 0.03;
    group.add(pad);
  }
  const rest = soft(w - 0.05, h - leg - 0.03, back, 0, leg + 0.02, -d / 2 + back / 2 + 0.02, cover, back * 0.46), lean = soft(inner - 0.02, h - seat - 0.04, 0.13, 0, seat - 0.01, -d / 2 + back + 0.075, cover, 0.06), pillow = soft(0.36, 0.3, 0.11, 0.03, seat, -d / 2 + back + 0.17, fabric(COLOR.pillow), 0.05);
  rest.rotation.x = -0.05;
  lean.rotation.x = -0.14;
  pillow.rotation.set(-0.3, 0, 0.1);
  group.add(rest, soft(inner - 0.01, seat - base + 0.015, d - back - 0.03, 0, base - 0.005, back / 2 + 0.005, cover, 0.055), lean, pillow);
  return group;
}
