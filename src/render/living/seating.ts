import { CylinderGeometry, Group, Mesh } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { CornerSide, Vec3 } from '../../contracts';
import { fabric, leather, matte, wood } from '../look/textiles';
import { part, soft } from '../models/furniture';

const COLOR = { plinth: 0x141517, oak: '#c89a64', benchWood: '#a87c4f', benchDark: '#7d5a38', benchSeat: '#7c8b82', benchPillows: ['#d8cfbd', '#c08a5a', '#56635b'] };
const SOFA = { leather: { cover: '#8a4a24', pillows: ['#a9a8a2', '#4c5868', '#bdb7ab'] }, fabric: { cover: '#34373c', pillows: ['#8a4a24', '#c9c5bc', '#6d7178'] } };

export function cornerSofa([w, h, d]: Vec3, side: CornerSide, seatM: number, style: keyof typeof SOFA): Group {
  const group = new Group(), p = editor.parts.sofa, look = SOFA[style], cover = style === 'fabric' ? fabric(look.cover) : leather(look.cover), m = side === 'left' ? 1 : -1;
  const s = seatM, back = Math.min(p.backM, d * p.backShare), arm = Math.min(p.armM, w * p.armShare), leg = style === 'fabric' ? 0.05 : Math.min(p.legM, h * p.legShare), sit = s - back;
  const base = h * 0.4, seat = h * p.seatShare, armTop = h * p.armTop[style];
  const feet: [number, number][] = [[-w / 2 + 0.08, -d / 2 + 0.08], [w / 2 - 0.08, -d / 2 + 0.08], [w / 2 - 0.08, -d / 2 + s - 0.08], [-w / 2 + 0.08, d / 2 - 0.08], [-w / 2 + s - 0.08, d / 2 - 0.08], [-w / 2 + s - 0.08, -d / 2 + s - 0.08]];
  for (const [x, z] of feet) {
    const foot = new Mesh(new CylinderGeometry(0.022, 0.014, leg, 12), style === 'fabric' ? matte(COLOR.plinth) : wood(COLOR.oak));
    foot.position.set(m * x, leg / 2, z);
    group.add(foot);
  }
  group.add(
    soft(w, base - leg, s, 0, leg, -d / 2 + s / 2, cover, 0.03),
    soft(s, base - leg, d - s + 0.04, m * (-w / 2 + s / 2), leg, s / 2 - 0.02, cover, 0.03),
    soft(w, h - leg, back, 0, leg, -d / 2 + back / 2, cover, 0.05),
    soft(back, h - leg, d - back + 0.04, m * (-w / 2 + back / 2), leg, back / 2 - 0.02, cover, 0.05),
    soft(arm, armTop - leg, sit, m * (w / 2 - arm / 2), leg, -d / 2 + back + sit / 2, cover, 0.05),
    soft(sit, armTop - leg, arm, m * (-w / 2 + back + sit / 2), leg, d / 2 - arm / 2, cover, 0.05),
  );
  const x0 = -w / 2 + s, longX = w - s - arm, nx = Math.max(1, Math.round(longX / 0.75)), cx = longX / nx, longZ = d - s - arm, nz = Math.max(1, Math.round(longZ / 0.75)), cz = longZ / nz, cushion = seat - base, rest = (h - seat) * 0.92;
  group.add(soft(sit - 0.01, cushion, sit - 0.01, m * (-w / 2 + back + sit / 2), base, -d / 2 + back + sit / 2, cover, 0.05));
  for (let k = 0; k < nx; k++) {
    const x = m * (x0 + cx * (k + 0.5)), lean = soft(cx - 0.02, rest, 0.16, x, seat, -d / 2 + back + 0.07, cover, 0.07);
    lean.rotation.x = -0.12;
    group.add(soft(cx - 0.015, cushion, sit - 0.01, x, base, -d / 2 + back + sit / 2, cover, 0.05), lean);
  }
  for (let k = 0; k < nz; k++) {
    const z = -d / 2 + s + cz * (k + 0.5), lean = soft(0.16, rest, cz - 0.02, m * (-w / 2 + back + 0.07), seat, z, cover, 0.07);
    lean.rotation.z = m * 0.12;
    group.add(soft(sit - 0.01, cushion, cz - 0.015, m * (-w / 2 + back + sit / 2), base, z, cover, 0.05), lean);
  }
  const spots: [number, number, number][] = [[-w / 2 + back + 0.3, -d / 2 + back + 0.24, 0.6], [w / 2 - arm - 0.3, -d / 2 + back + 0.24, -0.15], [-w / 2 + back + 0.24, d / 2 - arm - 0.3, Math.PI / 2]];
  spots.forEach(([x, z, turn], k) => {
    const pillow = soft(0.42, 0.42, 0.13, m * x, seat - 0.02, z, fabric(look.pillows[k]), 0.06);
    pillow.rotation.set(-0.25, m * turn, 0, 'YXZ');
    group.add(pillow);
  });
  return group;
}

export function bench([w, h, d]: Vec3, side: CornerSide | undefined, seatM: number): Group {
  const group = new Group(), p = editor.parts.bench, body = wood(COLOR.benchWood), dark = wood(COLOR.benchDark), cover = fabric(COLOR.benchSeat), m = side === 'right' ? -1 : 1;
  const s = side ? seatM : d, b = p.backM, pad = 0.06, top = p.seatY - pad, plinth = 0.07, sit = s - b, inset = 0.04;
  const run = (len: number, place: (box: Mesh, along: number, across: number) => void, start: number) => {
    const count = Math.max(1, Math.round(len / 0.6)), step = len / count;
    for (let k = 0; k < count; k++) {
      const a = start + step * (k + 0.5);
      place(soft(step - 0.015, (h - p.seatY) * 0.72, 0.06, 0, 0, 0, cover, 0.025), a, b + 0.03);
      place(part(step - 0.04, top - plinth - 0.06, 0.012, 0, 0, 0, dark), a, s + 0.002);
    }
  };
  group.add(
    part(w - 2 * inset, plinth, s - inset, 0, 0, -d / 2 + (s - inset) / 2, matte(COLOR.plinth)),
    part(w, top - plinth, s - 0.01, 0, plinth, -d / 2 + (s - 0.01) / 2, body),
    part(w, h - top, b, 0, top, -d / 2 + b / 2, body),
    soft(w - b * (side ? 1 : 0), pad, sit, (m * (side ? b : 0)) / 2, top, -d / 2 + b + sit / 2, cover, 0.025),
  );
  run(side ? w - s : w, (box, a, across) => { const front = across > b + 0.1; box.position.set(m * a, (front ? plinth + 0.03 : p.seatY + 0.04) + (front ? (top - plinth - 0.06) / 2 : ((h - p.seatY) * 0.72) / 2), -d / 2 + across - (front ? 0.01 : 0)); group.add(box); }, side ? -w / 2 + s : -w / 2);
  if (side) {
    const len = d - s;
    group.add(
      part(s - inset, plinth, len - inset, m * (-w / 2 + (s - inset) / 2), 0, s / 2 - inset / 2, matte(COLOR.plinth)),
      part(s - 0.01, top - plinth, len, m * (-w / 2 + (s - 0.01) / 2), plinth, s / 2, body),
      part(b, h - top, d - b, m * (-w / 2 + b / 2), top, b / 2, body),
      soft(sit, pad, len, m * (-w / 2 + b + sit / 2), top, s / 2, cover, 0.025),
    );
    run(len, (box, a, across) => { const front = across > b + 0.1; box.rotation.y = Math.PI / 2; box.position.set(m * (-w / 2 + across - (front ? 0.01 : 0)), (front ? plinth + 0.03 : p.seatY + 0.04) + (front ? (top - plinth - 0.06) / 2 : ((h - p.seatY) * 0.72) / 2), a); group.add(box); }, -d / 2 + s);
  }
  COLOR.benchPillows.forEach((color, k) => {
    const pillow = soft(0.34, 0.34, 0.1, m * (-w / 2 + (side ? s : 0) + 0.28 + (k * (w - (side ? s : 0) - 0.5)) / 2), p.seatY, -d / 2 + b + 0.13, fabric(color), 0.045);
    pillow.rotation.x = -0.22;
    group.add(pillow);
  });
  return group;
}
