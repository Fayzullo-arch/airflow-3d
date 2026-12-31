import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { ObjectKind, Vec3 } from '../../contracts';
import { isShelf, shelfParts } from '../../geometry/objects';
import { fabric, leather, matte, rug, wood } from '../look/textiles';

const COLOR = {
  leg: '#3a2f28', oakLeg: '#c89a64', plinth: 0x141517, bedWood: '#8a6a4a', mattress: 0xf3f1ea, blanket: '#7d8fb3', pillow: '#f1eee6',
  tableTop: '#8f6034', tableEdge: '#7a5029', tableLeg: '#6e5233',
  cabinet: '#a07a52', cabinetDoor: '#b48a5e', cabinetDark: 0x5a4330, handle: 0xc9ccd1, shelf: '#c9a273', shelfBack: '#b08b5f',
};
const SOFA = {
  leather: { cover: '#8a4a24', pillows: ['#a9a8a2', '#4c5868', '#bdb7ab'] },
  fabric: { cover: '#34373c', pillows: ['leather', '#c9c5bc', '#1f2124'] },
};
const BOOKS = [0x8c2f39, 0x2f5d8c, 0x3d7a4f, 0xc49a3a, 0x6b4c8a, 0xe8e2d4, 0x444b55];
const RUG_SIDE = { persian: 0x6e2024, modern: 0x77756f };

export function part(w: number, h: number, d: number, x: number, y: number, z: number, material: Material | Material[]): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

export function soft(w: number, h: number, d: number, x: number, y: number, z: number, material: Material, r: number): Mesh {
  const radius = Math.max(1e-3, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
  const mesh = new Mesh(new RoundedBoxGeometry(w, h, d, 3, radius), material);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

function legs(group: Group, w: number, d: number, h: number, s: number, material = wood(COLOR.leg)): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) group.add(part(s, h, s, sx * (w / 2 - s), 0, sz * (d / 2 - s), material));
}

function sofa([w, h, d]: Vec3, style: keyof typeof SOFA): Group {
  const group = new Group(), s = SOFA[style], cover = style === 'fabric' ? fabric(s.cover) : leather(s.cover);
  const arm = Math.min(0.2, w * 0.12), back = Math.min(0.2, d * 0.24), leg = style === 'fabric' ? Math.min(0.05, h * 0.07) : Math.min(0.14, h * 0.17);
  const baseTop = h * 0.4, seatTop = h * 0.55, armTop = h * (style === 'fabric' ? 0.62 : 0.74), seatD = d - back, seatZ = back / 2;
  if (style === 'fabric') group.add(part(w - 0.12, leg, d - 0.12, 0, 0, 0, matte(COLOR.plinth, 0.6)));
  else for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = new Mesh(new CylinderGeometry(0.022, 0.013, leg, 12), wood(COLOR.oakLeg));
    foot.position.set(sx * (w / 2 - 0.08), leg / 2, sz * (d / 2 - 0.08));
    foot.rotation.set(sz * 0.12, 0, -sx * 0.12);
    group.add(foot);
  }
  group.add(
    soft(w, baseTop - leg, d, 0, leg, 0, cover, 0.03),
    soft(w, h - leg, back, 0, leg, -d / 2 + back / 2, cover, 0.05),
    soft(arm, armTop - leg, seatD, -w / 2 + arm / 2, leg, seatZ, cover, 0.05),
    soft(arm, armTop - leg, seatD, w / 2 - arm / 2, leg, seatZ, cover, 0.05),
  );
  const inner = w - arm * 2, count = Math.max(1, Math.round(inner / 0.7)), cw = inner / count;
  for (let i = 0; i < count; i++) {
    const x = -inner / 2 + cw * (i + 0.5), rest = soft(cw - 0.02, (h - seatTop) * 0.92, 0.16, x, seatTop, -d / 2 + back + 0.07, cover, 0.07);
    rest.rotation.x = -0.12;
    group.add(soft(cw - 0.015, seatTop - baseTop, seatD - 0.03, x, baseTop, seatZ + 0.015, cover, 0.05), rest);
  }
  const pillows = Math.min(3, count + 1), ps = Math.min(0.45, (inner / pillows) * 0.8);
  for (let i = 0; i < pillows; i++) {
    const color = s.pillows[i % s.pillows.length], pillow = soft(ps, ps, 0.13, -inner / 2 + (inner / pillows) * (i + 0.5), seatTop - 0.02, -d / 2 + back + 0.22, color === 'leather' ? leather(SOFA.leather.cover) : fabric(color), 0.06);
    pillow.rotation.set(-0.28, 0, (i - (pillows - 1) / 2) * 0.08);
    group.add(pillow);
  }
  return group;
}

function bed([w, h, d]: Vec3): Group {
  const group = new Group();
  const frame = wood(COLOR.bedWood), pillow = fabric(COLOR.pillow);
  const leg = h * 0.15, frameTop = h * 0.5, top = h * 0.8, head = 0.06, lie = d - head - 0.04;
  legs(group, w, d, leg, 0.07);
  group.add(
    part(w, frameTop - leg, d, 0, leg, 0, frame),
    part(w, h * 1.7, head, 0, 0, -d / 2 + head / 2, frame),
    part(w, h * 0.7, 0.04, 0, 0, d / 2 - 0.02, frame),
    soft(w - 0.06, top - frameTop, lie, 0, frameTop, head / 2, matte(COLOR.mattress, 0.9), 0.04),
    soft(w - 0.04, top - frameTop + 0.02, lie * 0.62, 0, frameTop, d / 2 - 0.04 - lie * 0.31, fabric(COLOR.blanket), 0.03),
  );
  const count = w > 1.2 ? 2 : 1, pw = Math.min(0.6, w / count - 0.12);
  for (let i = 0; i < count; i++) group.add(soft(pw, 0.12, 0.36, (i - (count - 1) / 2) * (w / count), top, -d / 2 + head + 0.24, pillow, 0.05));
  return group;
}

function table([w, h, d]: Vec3): Group {
  const group = new Group();
  const top = wood(COLOR.tableTop, 0.35), edge = wood(COLOR.tableEdge), legWood = wood(COLOR.tableLeg);
  const slab = Math.min(0.035, h * 0.06), bevel = 0.012, apron = Math.min(0.09, h * 0.14), inset = Math.min(0.07, Math.min(w, d) * 0.1);
  const leg = Math.min(0.055, Math.min(w, d) * 0.12), legTop = h - slab - bevel, foot = legTop * 0.7, board = 0.022;
  group.add(
    part(w, slab, d, 0, h - slab, 0, top),
    part(w - 2 * bevel, bevel, d - 2 * bevel, 0, legTop, 0, edge),
    part(w - 2 * inset, apron, board, 0, legTop - apron, -d / 2 + inset + leg / 2, edge),
    part(w - 2 * inset, apron, board, 0, legTop - apron, d / 2 - inset - leg / 2, edge),
    part(board, apron, d - 2 * inset, -w / 2 + inset + leg / 2, legTop - apron, 0, edge),
    part(board, apron, d - 2 * inset, w / 2 - inset - leg / 2, legTop - apron, 0, edge),
  );
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - inset), z = sz * (d / 2 - inset);
    group.add(part(leg, legTop - foot, leg, x, foot, z, legWood), part(leg * 0.75, foot, leg * 0.75, x, 0, z, legWood));
  }
  return group;
}

function wardrobe([w, h, d]: Vec3): Group {
  const group = new Group();
  const body = wood(COLOR.cabinet), front = wood(COLOR.cabinetDoor, 0.4), dark = matte(COLOR.cabinetDark), handle = matte(COLOR.handle, 0.3, 0.8);
  const plinth = Math.min(0.08, h * 0.05), cornice = Math.min(0.05, h * 0.03), gap = 0.006, doorT = 0.02;
  const doors = w > 1.6 ? 3 : w > 0.7 ? 2 : 1, dw = (w - gap * (doors + 1)) / doors, dh = h - plinth - cornice - 2 * gap;
  group.add(
    part(w - 0.04, plinth, d - 0.06, 0, 0, -0.03, dark),
    part(w, h - plinth - cornice, d - doorT, 0, plinth, -doorT / 2, body),
    part(w + 0.02, cornice, d + 0.01, 0, h - cornice, 0, body),
  );
  for (let k = 0; k < doors; k++) {
    const x = -w / 2 + gap + dw / 2 + k * (dw + gap), side = k % 2 === 0 ? 1 : -1;
    group.add(
      part(dw, dh, doorT, x, plinth + gap, d / 2 - doorT / 2, front),
      part(dw - 0.08, dh - 0.12, 0.004, x, plinth + gap + 0.06, d / 2 + 0.002, body),
      part(0.016, Math.min(0.3, dh * 0.2), 0.025, x + side * (dw / 2 - 0.05), plinth + dh * 0.45, d / 2 + 0.012, handle),
    );
  }
  return group;
}

function shelf(size: Vec3): Group {
  const group = new Group(), board = wood(COLOR.shelf), back = wood(COLOR.shelfBack);
  const [w, , d] = size, { boardM: b, backM } = editor.shelf;
  shelfParts(size).forEach((p, k) => group.add(part(...p.size, ...p.at, k === 4 ? back : board)));
  const levels = shelfParts(size).filter((_, k) => k === 2 || k > 4).map((p) => p.at[1] + b);
  const tops = [...levels.slice(1).map((y) => y - b), size[1] - b];
  const covers = BOOKS.map((c) => matte(c, 0.8));
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  levels.forEach((y0, level) => {
    const room = tops[level] - y0;
    for (let x = -w / 2 + b + 0.02; x < w / 2 - b - 0.06 && room > 0.12;) {
      const bw = 0.02 + rnd() * 0.035, bh = room * (0.55 + rnd() * 0.3);
      if (rnd() < 0.18) { x += 0.08 + rnd() * 0.12; continue; }
      group.add(part(bw, bh, (d - backM) * (0.6 + rnd() * 0.2), x + bw / 2, y0, backM / 2, covers[Math.floor(rnd() * covers.length)]));
      x += bw + 0.003;
    }
  });
  return group;
}

function carpet([w, h, d]: Vec3, style: 'persian' | 'modern'): Group {
  const group = new Group(), side = matte(RUG_SIDE[style], 1);
  group.add(part(w, h, d, 0, 0, 0, [side, side, rug(style, w, d), side, side, side]));
  if (style === 'modern') return group;
  const long = w >= d, span = long ? d : w, count = Math.max(4, Math.round(span / 0.025)), len = 0.06, t = 0.006;
  const strands = new InstancedMesh(long ? new BoxGeometry(len, t, t) : new BoxGeometry(t, t, len), matte(0xe9dfc8, 1), count * 2), m = new Matrix4();
  for (const [i, s] of [-1, 1].entries()) for (let k = 0; k < count; k++) {
    const u = -span / 2 + (k + 0.5) * (span / count);
    strands.setMatrixAt(i * count + k, long ? m.makeTranslation(s * (w / 2 + len / 2), t / 2, u) : m.makeTranslation(u, t / 2, s * (d / 2 + len / 2)));
  }
  group.add(strands);
  return group;
}

export function furnitureModel(o: { kind: ObjectKind; size: Vec3; catalogId?: string }): Group | null {
  const { kind, size, catalogId } = o, styles = editor.styles;
  if (kind === 'wardrobe') return isShelf(o) ? shelf(size) : wardrobe(size);
  if (kind === 'carpet') return carpet(size, catalogId === styles.carpetModern ? 'modern' : 'persian');
  if (kind === 'sofa') return sofa(size, catalogId === styles.sofaFabric ? 'fabric' : 'leather');
  return kind === 'bed' ? bed(size) : kind === 'table' ? table(size) : null;
}
