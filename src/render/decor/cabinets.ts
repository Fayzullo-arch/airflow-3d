import { CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, SphereGeometry, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';
import { objectParts } from '../../placement/parts';
import { matte, wood } from '../look/textiles';
import { part, soft } from '../models/furniture';
import { rod } from './chairs';

const COLOR = { oak: '#c79c69', walnut: '#7b5434', metal: 0x1d1e21, body: '#e4ddd0', front: '#efe9de', knob: 0xb08d4a, glass: 0xdde6ec, books: [0x8c2f39, 0x2f5d8c, 0xe8e2d4], bottles: [0xd9b7a0, 0x8fb0a6, 0xcfa24a] };

// Board with rounded corners; its top face is at y + t
function slab(w: number, d: number, t: number, r: number, y: number, material: Material): Mesh {
  const x = w / 2, z = d / 2, s = new Shape(), b = 0.006;
  s.moveTo(-x + r, -z).lineTo(x - r, -z).quadraticCurveTo(x, -z, x, -z + r).lineTo(x, z - r).quadraticCurveTo(x, z, x - r, z).lineTo(-x + r, z).quadraticCurveTo(-x, z, -x, z - r).lineTo(-x, -z + r).quadraticCurveTo(-x, -z, -x + r, -z);
  const geometry = new ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 8 }).rotateX(-Math.PI / 2), mesh = new Mesh(geometry, material);
  mesh.position.y = y + b;
  return mesh;
}

export function diningTable([w, h, d]: Vec3): Group {
  const group = new Group(), oak = wood(COLOR.oak, 0.35), t = Math.min(0.036, h * 0.06), small = Math.min(w, d), foot = Math.min(0.05, small * 0.08), hip = Math.min(0.12, small * 0.18), top = h - t;
  group.add(slab(w, d, t, Math.min(0.07, small * 0.12), top, oak));
  for (const s of [-1, 1]) {
    group.add(part(w - 2 * hip, 0.055, 0.022, 0, top - 0.055, s * (d / 2 - hip), oak), part(0.022, 0.055, d - 2 * hip, s * (w / 2 - hip), top - 0.055, 0, oak));
    for (const z of [-1, 1]) group.add(rod([s * (w / 2 - foot), 0, z * (d / 2 - foot)], [s * (w / 2 - hip), top, z * (d / 2 - hip)], 0.014, 0.028, oak));
  }
  return group;
}

export function coffeeTable(size: Vec3): Group {
  const group = new Group(), [w, h, d] = size, walnut = wood(COLOR.walnut, 0.35), metal = matte(COLOR.metal, 0.4, 0.6), t = Math.min(0.03, h * 0.1), p = 0.018, x = w / 2 - 0.07, z = d / 2 - 0.07;
  group.add(slab(w, d, t, Math.min(0.09, Math.min(w, d) * 0.2), h - t, walnut));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) group.add(part(p, h - t, p, sx * x, 0, sz * z, metal));
  for (const s of [-1, 1]) group.add(part(2 * x, p, p, 0, h - t - p, s * z, metal), part(p, p, 2 * z, s * x, h - t - p, 0, metal));
  const low = objectParts({ kind: 'table', catalogId: editor.styles.tableCoffee, size })?.[5];
  if (!low) return group;
  const [sw, st, sd] = low.size, y = low.at[1];
  group.add(part(sw, st, sd, 0, y, 0, walnut));
  COLOR.books.forEach((color, k) => {
    const book = part(0.26 - k * 0.02, 0.028, 0.19 - k * 0.015, -sw * 0.24, y + st + k * 0.029, 0, matte(color, 0.8));
    book.rotation.y = 0.12 - k * 0.16;
    group.add(book);
  });
  return group;
}

export function dresser(size: Vec3): Group {
  const group = new Group(), [w, h, d] = size, [base, glass] = objectParts({ kind: 'dresser', size }) ?? [], body = base?.size[1] ?? h, leg = 0.12, front = matte(COLOR.front, 0.45), oak = wood(COLOR.oak, 0.45), knob = matte(COLOR.knob, 0.3, 0.8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) group.add(rod([sx * (w / 2 - 0.04), 0, sz * (d / 2 - 0.04)], [sx * (w / 2 - 0.08), leg, sz * (d / 2 - 0.08)], 0.011, 0.019, oak));
  group.add(part(w - 0.01, body - leg - 0.022, d - 0.02, 0, leg, -0.01, matte(COLOR.body, 0.5)), part(w, 0.022, d, 0, body - 0.022, 0, oak));
  const rows = 3, cols = w > 0.75 ? 2 : 1, dw = (w - 0.03) / cols, dh = (body - leg - 0.04) / rows;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const x = -w / 2 + 0.015 + dw * (c + 0.5), y = leg + 0.01 + dh * r, ball = new Mesh(new SphereGeometry(0.013, 14, 10), knob);
    ball.position.set(x, y + dh / 2, d / 2 - 0.006);
    group.add(part(dw - 0.01, dh - 0.01, 0.016, x, y, d / 2 - 0.018, front), ball);
  }
  if (!glass) return group;
  const [gw, gh] = glass.size, z = -d / 2 + 0.02, mirror = new MeshStandardMaterial({ color: COLOR.glass, roughness: 0.22, metalness: 0.9 });
  group.add(soft(gw, gh - 0.03, 0.028, 0, body + 0.03, z, oak, 0.012), part(gw - 0.06, gh - 0.09, 0.004, 0, body + 0.06, z + 0.0145, mirror));
  for (const s of [-1, 1]) group.add(part(0.03, 0.04, 0.03, s * gw * 0.32, body, z, oak));
  COLOR.bottles.forEach((color, k) => {
    const tall = 0.13 - k * 0.025, bottle = new Mesh(new CylinderGeometry(0.02 + k * 0.004, 0.024 + k * 0.004, tall, 18), matte(color, 0.15, 0.1)), cap = new Mesh(new CylinderGeometry(0.01, 0.01, 0.025, 12), knob);
    bottle.position.set(w * 0.36 - k * 0.07, body + tall / 2, 0.02 + (k % 2) * 0.05);
    cap.position.set(bottle.position.x, body + tall + 0.0125, bottle.position.z);
    group.add(bottle, cap);
  });
  return group;
}
