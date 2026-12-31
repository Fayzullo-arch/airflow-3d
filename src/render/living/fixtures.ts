import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Heater, Vec3 } from '../../contracts';
import { tvLayout } from '../../placement/parts';
import { matte, wood } from '../look/textiles';
import { part, soft } from '../models/furniture';

const COLOR = { console: '#8a6745', front: '#a37c54', dark: 0x17181b, metal: 0xb08d4a, screenOff: 0x07090c, screenOn: 0x2d5f9e, stand: '#8a6a4a', standFront: '#a3835f', knob: 0xc9ccd1, plate: 0xd9d6cd };
const lamp = editor.lamp;

const tube = (r0: number, r1: number, h: number, x: number, y: number, z: number, material: Material): Mesh => {
  const mesh = new Mesh(new CylinderGeometry(r1, r0, h, 24), material);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
};
const glowing = (on: boolean): Material => new MeshStandardMaterial({ color: on ? lamp.color : 0xe9e6df, emissive: on ? lamp.color : 0x000000, emissiveIntensity: on ? lamp.glow : 0, roughness: 0.4 });

export function tv(h: Heater): Group {
  const group = new Group(), layout = tvLayout(h.tvInch ?? 55, h.stand !== false), [w, ph] = layout.panel, dark = matte(COLOR.dark, 0.4, 0.3), y = layout.panelY, thin = 0.035, z = layout.stand ? 0 : -h.size[2] / 2 + 0.045;
  const screen = new MeshStandardMaterial({ color: h.on ? COLOR.screenOn : COLOR.screenOff, emissive: h.on ? COLOR.screenOn : 0x000000, emissiveIntensity: h.on ? 0.9 : 0, roughness: 0.15, metalness: 0.2 });
  group.add(soft(w, ph, thin, 0, y, z, dark, 0.006), part(w - 0.02, ph - 0.03, 0.002, 0, y + 0.02, z + thin / 2 + 0.001, screen));
  if (!layout.stand) { group.add(part(w * 0.3, ph * 0.4, 0.03, 0, y + ph * 0.3, -h.size[2] / 2 + 0.015, dark)); return group; }
  const [sw, sh, sd] = layout.stand, leg = 0.1, doors = Math.max(2, Math.round(sw / 0.6)), dw = (sw - 0.03) / doors, front = wood(COLOR.front, 0.45);
  group.add(part(sw, sh - leg, sd, 0, leg, 0, wood(COLOR.console)));
  for (const x of [-1, 1]) for (const k of [-1, 1]) group.add(tube(0.012, 0.018, leg, x * (sw / 2 - 0.08), 0, k * (sd / 2 - 0.07), dark));
  for (let k = 0; k < doors; k++) {
    const x = -sw / 2 + 0.015 + dw * (k + 0.5);
    group.add(part(dw - 0.008, sh - leg - 0.05, 0.014, x, leg + 0.02, sd / 2 + 0.002, front), part(0.1, 0.01, 0.014, x, sh - 0.075, sd / 2 + 0.014, matte(COLOR.knob, 0.3, 0.8)));
  }
  for (const x of [-1, 1]) group.add(part(0.03, y - sh + 0.02, 0.03, x * w * 0.32, sh, 0, dark), part(0.05, 0.012, sd * 0.6, x * w * 0.32, sh, 0, dark));
  return group;
}

export function chandelier([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group(), metal = matte(COLOR.metal, 0.3, 0.8), glass = glowing(on), low = h * lamp.bodyShare, r = Math.min(w, d) / 2, bulb = Math.min(0.06, r * 0.2), ringY = low * 0.4;
  group.add(tube(0.05, 0.065, 0.03, 0, h - 0.03, 0, metal), tube(0.008, 0.008, h - ringY, 0, ringY, 0, metal), tube(0.02, 0.035, low * 0.5, 0, ringY - low * 0.15, 0, metal));
  const ring = new Mesh(new TorusGeometry(r - bulb, 0.008, 10, 48), metal);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = ringY;
  group.add(ring);
  for (let k = 0; k < lamp.arms; k++) {
    const a = (2 * Math.PI * k) / lamp.arms, x = Math.cos(a) * (r - bulb), z = Math.sin(a) * (r - bulb), arm = part(r - bulb, 0.01, 0.01, x / 2, ringY, z / 2, metal), ball = new Mesh(new SphereGeometry(bulb, 20, 14), glass);
    arm.rotation.y = -a;
    ball.position.set(x, ringY + bulb + 0.02, z);
    group.add(arm, tube(0.018, 0.026, 0.03, x, ringY, z, metal), ball);
  }
  return group;
}

export function sconce([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group(), metal = matte(COLOR.metal, 0.3, 0.8), r = Math.min(w, d * 1.3) / 2, z = d / 2 - r;
  group.add(part(w * 0.5, h * 0.5, 0.012, 0, h * 0.2, -d / 2 + 0.006, metal), part(0.014, 0.014, d * 0.55, 0, h * 0.4, -d * 0.2, metal), tube(r, r * 0.7, h * 0.62, 0, h * 0.34, z, glowing(on)), tube(r * 1.02, r * 1.02, 0.01, 0, h * 0.335, z, metal));
  return group;
}

export function nightstand([w, h, d]: Vec3): Group {
  const group = new Group(), body = wood(COLOR.stand), front = wood(COLOR.standFront, 0.45), knob = matte(COLOR.knob, 0.3, 0.8), leg = Math.min(0.1, h * 0.2), drawer = (h - leg - 0.05) / 2;
  for (const x of [-1, 1]) for (const z of [-1, 1]) group.add(tube(0.012, 0.018, leg, x * (w / 2 - 0.05), 0, z * (d / 2 - 0.05), matte(COLOR.dark, 0.5)));
  group.add(part(w, h - leg, d - 0.016, 0, leg, -0.008, body), part(w + 0.01, 0.018, d + 0.005, 0, h - 0.018, 0, front));
  for (const k of [0, 1]) group.add(part(w - 0.03, drawer - 0.012, 0.016, 0, leg + 0.014 + k * drawer, d / 2 - 0.008, front), part(0.1, 0.01, 0.016, 0, leg + 0.01 + (k + 0.6) * drawer, d / 2 + 0.006, knob));
  return group;
}
