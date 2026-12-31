import { CanvasTexture, CircleGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three/webgpu';
import editor from '../../../config/editor.json';
import physics from '../../../config/physics.json';
import type { Project, Vec3 } from '../../contracts';
import { leakOutlets, type Outlet } from '../../leaks/outlets';
import { matte } from '../look/textiles';
import { part, soft } from '../models/furniture';
import { heaterModel } from './heaters';

const COLOR = {
  plinth: 0x141517, purifier: 0xf3f4f2, purifierTop: '#dfe1e3', grille: '#3b3e42', dots: '#2a2c30', screen: '#050607', ok: '#35c46a',
  laptop: 0x2b2e34, keys: '#15171b', key: '#2c3038', pc: 0x121316, ac: 0xf4f5f3, slot: 0x1b1d20,
};
const look = editor.devices;

const textures = new Map<string, CanvasTexture>();
function painted(key: string, w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  let map = textures.get(key);
  if (!map) {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: w, height: h });
    paint(canvas.getContext('2d') as CanvasRenderingContext2D);
    map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    textures.set(key, map);
  }
  return map;
}

function decal(w: number, h: number, map: CanvasTexture): Mesh {
  return new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map, roughness: 0.4 }));
}

function purifier([w, h, d]: Vec3): Group {
  const group = new Group(), base = Math.min(0.03, h * 0.04), edge = Math.min(0.025, w * 0.08), pitch = 0.0085;
  const grill = physics.room.purifier.intake.map((f) => Math.max(base + 0.01, f * h));
  group.add(part(w - 0.03, base, d - 0.03, 0, 0, 0, matte(COLOR.plinth, 0.6)), soft(w, h - base, d, 0, base, 0, matte(COLOR.purifier, 0.32), edge));
  const holes = (span: number) => {
    const cols = Math.round((span - 2 * edge) / pitch), rows = Math.round((grill[1] - grill[0]) / pitch), px = 12;
    return decal(cols * pitch, rows * pitch, painted(`dots-${cols}x${rows}`, cols * px, rows * px, (c) => {
      c.fillStyle = `#${COLOR.purifier.toString(16)}`;
      c.fillRect(0, 0, cols * px, rows * px);
      c.fillStyle = COLOR.dots;
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols - (r % 2); k++) {
        c.beginPath();
        c.arc((k + 0.5 + (r % 2) / 2) * px, (r + 0.5) * px, px * 0.32, 0, Math.PI * 2);
        c.fill();
      }
    }));
  };
  const y = (grill[0] + grill[1]) / 2, gap = 0.0015;
  [[0, 0, d / 2 + gap, w], [Math.PI, 0, -d / 2 - gap, w], [Math.PI / 2, w / 2 + gap, 0, d], [-Math.PI / 2, -w / 2 - gap, 0, d]].forEach(([turn, x, z, span]) => {
    const panel = holes(span);
    panel.rotation.y = turn;
    panel.position.set(x, y, z);
    group.add(panel);
  });
  const size = 256, top = decal(w - 2 * edge, d - 2 * edge, painted('purifier-top', size, size, (c) => {
    c.fillStyle = COLOR.purifierTop;
    c.fillRect(0, 0, size, size);
    const r = size * 0.47;
    c.translate(size / 2, size / 2);
    c.fillStyle = COLOR.grille;
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = COLOR.purifierTop;
    c.lineWidth = 2;
    for (let k = 1; k <= 6; k++) { c.beginPath(); c.arc(0, 0, (r * k) / 6.5, 0, Math.PI * 2); c.stroke(); }
    for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2; c.beginPath(); c.moveTo(Math.cos(a) * r * 0.16, Math.sin(a) * r * 0.16); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); c.stroke(); }
    c.fillStyle = COLOR.purifierTop;
    c.beginPath(); c.arc(0, 0, r * 0.14, 0, Math.PI * 2); c.fill();
  }));
  top.rotation.x = -Math.PI / 2;
  top.position.y = h + 0.0015;
  const radius = Math.min(w, h) * 0.13, screen = new Mesh(new CircleGeometry(radius, 48), new MeshStandardMaterial({ roughness: 0.15, map: painted('purifier-screen', size, size, (c) => {
    c.fillStyle = COLOR.screen;
    c.fillRect(0, 0, size, size);
    c.translate(size / 2, size / 2);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 9;
    c.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 - Math.PI / 2;
      c.beginPath(); c.arc(Math.cos(a) * 26, Math.sin(a) * 26 - 18, 26, a, a + Math.PI * 0.9); c.stroke();
    }
    c.strokeStyle = COLOR.ok;
    c.lineWidth = 6;
    c.beginPath(); c.arc(0, 66, 14, 0, Math.PI * 2); c.stroke();
  }) }));
  screen.position.set(0, h * 0.8, d / 2 + 0.002);
  group.add(top, screen);
  return group;
}


function grille(key: string, w: number, h: number, base: string, line: string): Mesh {
  const px = 128, rows = Math.max(4, Math.round(h / look.slotM));
  return decal(w, h, painted(`${key}-${rows}`, px, rows * 8, (c) => {
    c.fillStyle = base;
    c.fillRect(0, 0, px, rows * 8);
    c.fillStyle = line;
    for (let r = 0; r < rows; r++) c.fillRect(4, r * 8 + 2, px - 8, 4);
  }));
}

function glow(key: string, w: number, h: number, on: boolean, paint: (c: CanvasRenderingContext2D) => void): Mesh {
  const map = painted(key, 256, Math.max(16, Math.round((256 * h) / w)), paint);
  return new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map, emissiveMap: map, emissive: on ? 0xffffff : 0x000000, emissiveIntensity: look.glow, roughness: 0.2 }));
}

function laptop([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group(), body = matte(COLOR.laptop, 0.35, 0.5), lidH = d * 0.92, t = 0.008;
  group.add(soft(w, h, d, 0, 0, 0, body, Math.min(0.006, h / 2 - 1e-3)));
  const keys = decal(w * 0.86, d * 0.5, painted('laptop-keys', 448, 160, (c) => {
    c.fillStyle = COLOR.keys;
    c.fillRect(0, 0, 448, 160);
    c.fillStyle = COLOR.key;
    for (let r = 0; r < 5; r++) for (let k = 0; k < 14; k++) c.fillRect(4 + k * 31.6, 4 + r * 31, 27, 27);
  }));
  keys.rotation.x = -Math.PI / 2;
  keys.position.set(0, h + 0.001, -d * 0.1);
  const pad = decal(w * 0.3, d * 0.22, painted('laptop-pad', 64, 48, (c) => { c.fillStyle = '#34383f'; c.fillRect(0, 0, 64, 48); }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, h + 0.001, d * 0.3);
  const vent = grille('laptop-vent', w * 0.7, h * 0.7, '#111214', '#b8262b');
  vent.rotation.y = Math.PI;
  vent.position.set(0, h / 2, -d / 2 - 0.001);
  const hinge = new Group(), screen = glow('laptop-screen', w * 0.92, lidH * 0.86, on, (c) => {
    const g = c.createLinearGradient(0, 0, 256, 160);
    g.addColorStop(0, '#1d3d78'); g.addColorStop(1, '#0b1630');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });
  screen.position.set(0, lidH / 2, t / 2 + 0.001);
  hinge.add(soft(w, lidH, t, 0, 0, 0, body, 0.004), screen);
  hinge.position.set(0, h, -d / 2 + t / 2);
  hinge.rotation.x = -look.lidTilt;
  group.add(keys, pad, vent, hinge);
  return group;
}

function pc([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group();
  group.add(soft(w, h, d, 0, 0, 0, matte(COLOR.pc, 0.45, 0.3), 0.01));
  const front = grille('pc-front', w * 0.8, h * 0.86, '#1a1b1f', '#2c2e34');
  front.position.set(0, h * 0.5, d / 2 + 0.001);
  const led = new Mesh(new CircleGeometry(0.008, 24), new MeshStandardMaterial({ color: 0x2f8cff, emissive: on ? 0x2f8cff : 0x000000, emissiveIntensity: look.glow }));
  led.position.set(0, h * 0.95, d / 2 + 0.002);
  const side = glow('pc-side', d * 0.86, h * 0.86, on, (c) => {
    c.fillStyle = '#0c0d10';
    c.fillRect(0, 0, 256, 512);
    ['#ff3b6b', '#3bd1ff', '#9b5cff'].forEach((col, k) => {
      c.strokeStyle = col;
      c.lineWidth = 10;
      c.beginPath(); c.arc(170, 110 + k * 150, 62, 0, Math.PI * 2); c.stroke();
    });
  });
  side.rotation.y = Math.PI / 2;
  side.position.set(w / 2 + 0.001, h * 0.5, 0);
  const back = grille('pc-back', w * 0.7, h * 0.5, '#0d0e10', '#2a2c31');
  back.rotation.y = Math.PI;
  back.position.set(0, h * 0.68, -d / 2 - 0.001);
  group.add(front, led, side, back);
  return group;
}

function ac([w, h, d]: Vec3, on: boolean): Group {
  const group = new Group();
  group.add(soft(w, h, d, 0, 0, 0, matte(COLOR.ac, 0.3), Math.min(0.04, h / 3)));
  const top = grille('ac-top', w * 0.9, d * 0.7, '#e3e5e7', '#c3c7cb');
  top.rotation.x = -Math.PI / 2;
  top.position.set(0, h + 0.001, -d * 0.05);
  const slot = part(w * 0.86, 0.004, d * 0.55, 0, -0.002, d * 0.12, matte(COLOR.slot, 0.6));
  const flap = part(w * 0.84, 0.006, d * 0.4, 0, 0, 0, matte(COLOR.ac, 0.3));
  flap.position.set(0, 0, d * 0.42);
  flap.rotation.x = look.flapTilt;
  const led = new Mesh(new CircleGeometry(0.006, 20), new MeshStandardMaterial({ color: 0x35c46a, emissive: on ? 0x35c46a : 0x000000, emissiveIntensity: look.glow }));
  led.position.set(w * 0.38, h * 0.35, d / 2 + 0.002);
  group.add(top, slot, flap, led);
  return group;
}

export function tulle(w: number, h: number): Mesh {
  const segments = Math.max(16, Math.round(w / look.tulle.segM)), geometry = new PlaneGeometry(w, h, segments, 4), pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), gather = 1 + look.tulle.gather * (y / h + 0.5);
    pos.setZ(i, Math.sin(((x + w / 2) / look.tulle.pleatM) * Math.PI * 2) * look.tulle.depthM * gather);
  }
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: look.tulle.color, transparent: true, opacity: look.tulle.opacity, side: DoubleSide, roughness: 0.95, depthWrite: false }));
  mesh.renderOrder = 2;
  return mesh;
}

export function deviceModel(kind: string, size: Vec3, on = true): Group | null {
  if (kind === 'purifier') return purifier(size);
  if (kind === 'laptop') return laptop(size, on);
  if (kind === 'pc') return pc(size, on);
  return kind === 'ac' ? ac(size, on) : heaterModel(kind, size, on);
}


export function deviceOutlets(project: Project): Outlet[] {
  const local: [string, (s: Vec3) => [Vec3, Vec3, Vec3]][] = [
    ['purifier', ([w, h, d]) => [[0, h + look.outletLiftM, 0], [w * 0.3, 0, 0], [0, 0, d * 0.3]]],
    ['laptop', ([w, h, d]) => [[0, h + look.outletLiftM, -d / 2 + 0.03], [w * 0.35, 0, 0], [0, 0, 0.02]]],
    ['pc', ([w, h, d]) => [[0, h * 0.68, -d / 2 - look.outletLiftM], [w * 0.3, 0, 0], [0, h * 0.2, 0]]],
    ['ac', ([w, , d]) => [[0, -look.outletLiftM, d * 0.25], [w * 0.42, 0, 0], [0, 0, d * 0.15]]],
  ];
  const items = [
    ...project.objects.filter((o) => o.kind === 'purifier' && (o.flowM3h ?? 0) > 0),
    ...project.heaters.filter((h) => (h.kind === 'ac' || ((h.kind === 'laptop' || h.kind === 'pc') && h.on)) && (h.flowM3h ?? 0) > 0),
  ];
  return [...leakOutlets(project), ...items.flatMap((it) => {
    const shape = local.find(([k]) => k === it.kind);
    if (!shape) return [];
    const turn = (v: Vec3): Vec3 => (it.rotY === 90 ? [v[2], v[1], -v[0]] : it.rotY === 180 ? [-v[0], v[1], -v[2]] : it.rotY === 270 ? [-v[2], v[1], v[0]] : v);
    const [c, a, b] = shape[1](it.size).map(turn);
    return [{ c: [it.pos[0] + c[0], it.pos[1] + c[1], it.pos[2] + c[2]] as Vec3, a, b }];
  })];
}
