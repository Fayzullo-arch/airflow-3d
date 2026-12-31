import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';
import { matte } from '../look/textiles';
import { part, soft } from '../models/furniture';

const COLOR = { body: 0xece9e2, panel: 0x2a2d31, dial: 0xd8d5ce, wheel: 0x17181a, mat: 0x3c4046, pipeOff: 0x8b9097, hot: 0xff5a1e, slot: 0x1c1e21, led: 0xff7a2a, white: 0xf4f3ef, warm: 0xd8432f };
const look = editor.heaterLook;

const hot = (on: boolean, strength = 1): Material =>
  new MeshStandardMaterial({ color: on ? COLOR.hot : COLOR.pipeOff, emissive: on ? COLOR.hot : 0x000000, emissiveIntensity: look.glow * strength, roughness: 0.5 });

function rod(radius: number, length: number, x: number, y: number, z: number, material: Material, axis: 'x' | 'z'): Mesh {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, length, 20), material);
  if (axis === 'x') mesh.rotation.z = Math.PI / 2; else mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}

function oilRadiator([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group(), body = matte(COLOR.body, 0.35, 0.15), dark = matte(COLOR.panel, 0.5);
  const wheel = Math.min(look.wheelM, h * 0.08), foot = 2 * wheel, panel = Math.min(0.08, w * 0.2), span = w - panel;
  const fins = Math.max(3, Math.round(span / look.finGapM)), pitch = span / fins, finH = h - foot, x0 = -w / 2 + pitch / 2;
  for (let k = 0; k < fins; k++) group.add(soft(pitch * 0.42, finH, d, x0 + k * pitch, foot, 0, body, 0.012));
  for (const y of [foot + finH * 0.1, foot + finH * 0.9]) group.add(rod(Math.min(d * 0.16, 0.022), span, -panel / 2, y, 0, body, 'x'));
  group.add(soft(panel, finH * 0.96, d * 0.8, w / 2 - panel / 2, foot + finH * 0.02, 0, dark, 0.01));
  group.add(rod(panel * 0.28, 0.012, w / 2 - panel / 2, foot + finH * 0.72, d * 0.4 + 0.004, matte(COLOR.dial, 0.4), 'z'));
  group.add(rod(0.006, 0.006, w / 2 - panel / 2, foot + finH * 0.5, d * 0.4 + 0.002, new MeshStandardMaterial({ color: COLOR.led, emissive: on ? COLOR.led : 0x000000, emissiveIntensity: look.glow }), 'z'));
  group.add(part(panel * 0.5, 0.02, d * 0.5, w / 2 - panel / 2, h, 0, dark));
  for (const x of [-w / 2 + pitch, w / 2 - panel - pitch]) {
    group.add(part(0.02, 0.012, d * 1.25, x, foot - 0.012, 0, dark));
    for (const z of [-d * 0.6, d * 0.6]) group.add(rod(wheel, 0.018, x, wheel, z, matte(COLOR.wheel, 0.7), 'x'));
  }
  return group;
}

// Seksiyali suv radiatori: old va orqa tomoni bir xil; termostat boshchasi yoqiqda qizil, o'chiqda kulrang
function sectional([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group(), white = matte(COLOR.white, 0.35, 0.1), n = Math.max(3, Math.round((w - 0.06) / look.sectionM)), span = w - 0.06, pitch = span / n, pipe = Math.min(0.016, d * 0.18), drop = editor.radiatorY;
  for (let k = 0; k < n; k++) {
    const x = -span / 2 + pitch * (k + 0.5) - 0.03;
    group.add(soft(pitch * 0.9, h - 0.03, d * 0.92, x, 0.01, 0, white, 0.016), part(pitch * 0.5, h * 0.72, d * 0.96, x, h * 0.13, 0, white));
  }
  for (const y of [h * 0.07, h * 0.9]) group.add(rod(Math.min(d * 0.26, 0.026), w - 0.05, -0.005, y, 0, white, 'x'));
  const x = w / 2 - 0.022, knob = new Mesh(new CylinderGeometry(0.02, 0.022, 0.05, 20), new MeshStandardMaterial({ color: on ? COLOR.warm : COLOR.pipeOff, roughness: 0.4 }));
  knob.position.set(x, h * 0.9 + 0.035, 0);
  const feed = new Mesh(new CylinderGeometry(pipe * 0.7, pipe * 0.7, h * 0.9 + drop, 16), white);
  feed.position.set(x, (h * 0.9 - drop) / 2, 0);
  group.add(knob, feed);
  return group;
}

function floorHeat([w, , d]: Vec3, on: boolean): Group {
  const group = new Group(), pipe = look.pipeM, edge = Math.min(look.pipePitchM / 2, w / 4, d / 4), tube = hot(on, 0.7);
  const mat = part(w, 0.004, d, 0, 0.001, 0, new MeshStandardMaterial({ color: COLOR.mat, roughness: 0.8, transparent: true, opacity: 0.6 }));
  const runs = Math.max(2, Math.floor((d - 2 * edge) / look.pipePitchM) + 1), pitch = (d - 2 * edge) / (runs - 1), z0 = -d / 2 + edge, len = w - 2 * edge;
  group.add(mat);
  for (let k = 0; k < runs; k++) {
    group.add(part(len, pipe, pipe, 0, 0.004, z0 + k * pitch, tube));
    if (k < runs - 1) group.add(part(pipe, pipe, pitch + pipe, (k % 2 ? -1 : 1) * (len / 2 - pipe / 2), 0.004, z0 + (k + 0.5) * pitch, tube));
  }
  return group;
}

function baseboard([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group(), lift = Math.min(0.015, h * 0.12), slot = look.slotM, dark = matte(COLOR.slot, 0.7);
  group.add(part(w, lift, d * 0.6, 0, 0, 0, dark), soft(w, h - lift, d, 0, lift, 0, matte(COLOR.body, 0.4, 0.1), 0.008));
  group.add(part(w - 0.02, 0.003, d * 0.45, 0, h, 0, on ? hot(true, 0.5) : dark));
  for (const z of [-1, 1]) for (const y of [lift + slot, h - 2.5 * slot]) group.add(part(w - 0.04, slot, 0.002, 0, y, z * (d / 2 + 0.0005), dark));
  return group;
}

function vent([w, h, d]: Vec3): Group {
  const group = new Group(), flat = h <= d, r = w / 2, t = flat ? h : d, white = matte(COLOR.body, 0.4);
  const disc = (radius: number, length: number, material: Material): Mesh => {
    const mesh = new Mesh(new CylinderGeometry(radius, radius, length, 32), material);
    if (!flat) mesh.rotation.x = Math.PI / 2;
    mesh.position.y = flat ? t / 2 : r;
    return mesh;
  };
  group.add(disc(r, t, white), disc(r * 0.78, t + 0.006, matte(COLOR.slot, 0.8)));
  for (let k = -2; k <= 2; k++) group.add(flat ? part(1.4 * r, 0.004, look.slotM, 0, -0.004, k * r * 0.3, white) : part(1.4 * r, look.slotM, t + 0.01, 0, r + k * r * 0.3 - look.slotM / 2, 0, white));
  return group;
}

export function heaterModel(kind: string, size: Vec3, on: boolean): Group | null {
  if (kind === 'vent') return vent(size);
  if (kind === 'electric') return oilRadiator(size, on);
  if (kind === 'radiator') return sectional(size, on);
  if (kind === 'floor') return floorHeat(size, on);
  return kind === 'baseboard' ? baseboard(size, on) : null;
}
