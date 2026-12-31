import { ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry, type Material, type Object3D } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';
import { matte } from '../look/textiles';
import { part, soft } from '../models/furniture';

const cfg = editor.kitchen, C = { steel: 0xc9cdd1, dark: 0x1a1c1f, glass: 0x0d0f12, flame: 0x3f86ff, led: 0xfff0cf, seam: 0x6d7277 };
const steel = (): Material => matte(C.steel, 0.32, 0.8);
const round = (r0: number, r1: number, h: number, x: number, y: number, z: number, material: Material): Mesh => { const mesh = new Mesh(new CylinderGeometry(r1, r0, h, 20), material); mesh.position.set(x, y + h / 2, z); return mesh; };
const lit = (color: number, on: boolean, off: number, strength = 1.2): Material => new MeshStandardMaterial({ color: on ? color : off, emissive: on ? color : 0x000000, emissiveIntensity: on ? strength : 0, roughness: 0.4 });

export function fridge([w, h, d]: Vec3): Group {
  const group = new Group(), body = steel(), seam = matte(C.seam, 0.6), handle = matte(0xe6e8ea, 0.2, 0.9), low = h * 0.36, z = d / 2 - 0.03;
  group.add(part(w - 0.01, h - 0.04, d - 0.06, 0, 0.04, -0.03, matte(0x9da2a7, 0.5, 0.5)), part(w - 0.04, 0.04, d - 0.1, 0, 0, -0.02, matte(C.dark, 0.7)));
  group.add(soft(w - 0.008, low - 0.05, 0.05, 0, 0.045, z, body, 0.012), soft(w - 0.008, h - low - 0.008, 0.05, 0, low + 0.004, z, body, 0.012), part(w - 0.02, 0.01, 0.03, 0, low - 0.006, z - 0.005, seam));
  group.add(soft(0.018, 0.42, 0.03, -w / 2 + 0.06, low + 0.06, d / 2 + 0.01, handle, 0.007), soft(0.018, 0.3, 0.03, -w / 2 + 0.06, low - 0.38, d / 2 + 0.01, handle, 0.007), part(0.1, 0.035, 0.002, 0, h * 0.78, d / 2 - 0.004, matte(C.glass, 0.2)));
  return group;
}

export function sink(w: number, d: number, counter: number, slab: number, top: Material): Object3D[] {
  const bw = Math.min(0.5, w - 0.12), bd = 0.38, y = counter - slab, side = (w - bw) / 2, back = (d - bd) / 2 + 0.03, front = d - bd - back + 0.015, metal = matte(0xd3d7da, 0.25, 0.85), deep = 0.16, t = 0.008, zc = -d / 2 + back + bd / 2;
  const tops = [part(side, slab, d + 0.015, -w / 2 + side / 2, y, 0.0075, top), part(side, slab, d + 0.015, w / 2 - side / 2, y, 0.0075, top), part(bw, slab, back, 0, y, -d / 2 + back / 2, top), part(bw, slab, front, 0, y, d / 2 + 0.015 - front / 2, top)];
  const bowl = [part(bw, t, bd, 0, counter - deep, zc, metal), part(t, deep, bd, -bw / 2 + t / 2, counter - deep, zc, metal), part(t, deep, bd, bw / 2 - t / 2, counter - deep, zc, metal), part(bw, deep, t, 0, counter - deep, zc - bd / 2 + t / 2, metal), part(bw, deep, t, 0, counter - deep, zc + bd / 2 - t / 2, metal), round(0.03, 0.03, 0.004, 0, counter - deep + t, zc, matte(0x7d8286, 0.4, 0.8))];
  const rim = 0.012;
  return [...tops, ...bowl, part(bw + 2 * rim, 0.004, rim, 0, counter, zc - bd / 2 - rim / 2, metal), part(bw + 2 * rim, 0.004, rim, 0, counter, zc + bd / 2 + rim / 2, metal), part(rim, 0.004, bd, -bw / 2 - rim / 2, counter, zc, metal), part(rim, 0.004, bd, bw / 2 + rim / 2, counter, zc, metal)];
}

export function faucet(counter: number, z: number): Group {
  const group = new Group(), metal = matte(0xd9dcdf, 0.15, 0.95), arc = new Mesh(new TorusGeometry(0.08, 0.011, 10, 24, Math.PI), metal);
  arc.rotation.y = -Math.PI / 2;
  arc.position.set(0, counter + 0.26, z + 0.08);
  group.add(round(0.024, 0.02, 0.03, 0, counter, z, metal), round(0.011, 0.011, 0.24, 0, counter + 0.02, z, metal), arc, round(0.012, 0.012, 0.05, 0, counter + 0.215, z + 0.16, metal), part(0.07, 0.01, 0.014, 0.045, counter + 0.05, z, metal));
  return group;
}

export function hob(w: number, d: number, counter: number, plinth: number, baseH: number, on: boolean): Group {
  const group = new Group(), glass = matte(C.glass, 0.12, 0.2), iron = matte(C.dark, 0.7), body = steel(), z = d / 2 - 0.01, flame = lit(C.flame, on, C.dark, 2);
  group.add(soft(w - 0.05, 0.012, d - 0.12, 0, counter, 0.015, glass, 0.004));
  const spots: [number, number, number][] = [[-0.25, -0.2, 0.05], [0.25, -0.2, 0.038], [-0.25, 0.22, 0.038], [0.25, 0.22, 0.055]];
  for (const [u, v, r] of spots) {
    const x = u * w, zz = 0.015 + v * (d - 0.12), y = counter + 0.012;
    group.add(round(r, r, 0.012, x, y, zz, iron), round(r * 0.62, r * 0.55, 0.008, x, y + 0.012, zz, body));
    for (const a of [0, 1]) group.add(part(a ? 0.008 : r * 2.9, 0.008, a ? r * 2.9 : 0.008, x, y + 0.03, zz, iron));
    if (on) for (let k = 0; k < 10; k++) { const a = (k / 10) * 2 * Math.PI, tip = new Mesh(new ConeGeometry(0.006, 0.022, 6), flame); tip.position.set(x + Math.cos(a) * r * 1.02, y + 0.022, zz + Math.sin(a) * r * 1.02); group.add(tip); }
  }
  if (on) for (const [u, v, r, h] of [[-0.25, -0.2, 0.095, 0.12], [0.25, 0.22, 0.105, 0.075]]) { const p = pot(r, h); p.position.set(u * w, counter + 0.05, 0.015 + v * (d - 0.12)); group.add(p); }
  group.add(soft(w - 0.006, 0.09, 0.022, 0, plinth + baseH - 0.092, z, body, 0.004), soft(w - 0.006, baseH - 0.1, 0.022, 0, plinth + 0.002, z, glass, 0.006), part(w * 0.7, 0.014, 0.022, 0, plinth + baseH - 0.15, z + 0.022, body));
  for (let k = 0; k < 5; k++) { const knob = round(0.016, 0.014, 0.02, (k - 2) * w * 0.15, 0, 0, iron); knob.rotation.x = Math.PI / 2; knob.position.set((k - 2) * w * 0.15, plinth + baseH - 0.047, z + 0.02); group.add(knob); }
  return group;
}

function pot(r: number, h: number): Group {
  const group = new Group(), body = matte(0xb9bec3, 0.25, 0.85), dark = matte(C.dark, 0.5);
  group.add(round(r, r, h, 0, 0, 0, body), round(r * 1.03, r * 0.9, 0.012, 0, h, 0, body), round(0.012, 0.016, 0.02, 0, h + 0.012, 0, dark), part(r * 2 + 0.07, 0.012, 0.025, 0, h * 0.75, 0, dark));
  return group;
}

export function hood(w: number, d: number, roomH: number, on: boolean): Group {
  const group = new Group(), { y, h, d: hd, flueM } = cfg.hood, body = steel(), zc = -d / 2 + hd / 2, lip = 0.05, cone = new Mesh(new CylinderGeometry(flueM / Math.SQRT2, w / Math.SQRT2, h - lip + 0.1, 4, 1), body);
  group.add(soft(w, lip, hd, 0, y, zc, body, 0.006), part(w - 0.08, 0.004, hd - 0.08, 0, y - 0.003, zc, matte(0x5f656a, 0.5, 0.6)));
  cone.geometry.rotateY(Math.PI / 4);
  cone.scale.z = hd / w;
  cone.position.set(0, y + lip + (h - lip + 0.1) / 2, zc);
  group.add(cone);
  const y1 = y + h + 0.1, z1 = -d / 2 + flueM / 2;
  if (roomH - y1 > 0.02) group.add(part(flueM, roomH - y1, flueM, 0, y1, (z1 + zc) / 2, body));
  for (const x of [-1, 1]) group.add(part(0.07, 0.004, 0.04, x * w * 0.3, y - 0.006, zc + hd * 0.3, lit(C.led, on, 0xb9bdc0, 1.6)));
  group.add(part(0.12, 0.012, 0.003, 0, y + 0.02, zc + hd / 2 + 0.001, lit(0x37c98b, on, C.dark, 1)));
  return group;
}
