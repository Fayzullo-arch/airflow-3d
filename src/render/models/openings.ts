import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Material, type Object3D } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Opening } from '../../contracts';
import { sashesOf } from '../../geometry/openings';
import { wood } from '../look/textiles';

const { frameM, sashM, sillOutM, swingDeg } = editor.render;
const COLOR = { door: 0x8a5a36, doorPanel: 0x74492a, doorFrame: 0x5e3a20, handle: 0xc9ccd1, windowFrame: 0xf4f4f1, glass: 0x8ec5ee };
const CASING = 0.01, HANDLE_Y = 1, PANE = 0.004, PANE_GAP = 0.02, SASH_SHARE = 0.8, PANES = { single: 1, double: 2, triple: 3 };
const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

function box(w: number, h: number, d: number, x: number, y: number, z: number, material: Material): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

const swing = (o: Opening): number => (o.openPercent / 100) * swingDeg * (Math.PI / 180);

function doorModel(o: Opening, th: number): Object3D[] {
  const frame = wood(hex(COLOR.doorFrame)), leafM = Math.min(th, o.depthM ?? editor.opening.door.depthM);
  const leafMat = wood(hex(COLOR.door));
  const panelMat = wood(hex(COLOR.doorPanel));
  const x0 = o.offset, x1 = o.offset + o.width, y0 = o.sill, y1 = o.sill + o.height;
  const depth = th + CASING * 2, lw = o.width - frameM * 2, lh = o.height - frameM;
  const hinge = new Group();
  hinge.position.set(x1 - frameM, y0, leafM);
  hinge.rotation.y = -swing(o);
  hinge.add(
    box(lw, lh, leafM, -lw / 2, lh / 2, 0, leafMat),
    box(lw * 0.68, lh * 0.36, leafM + 0.012, -lw / 2, lh * 0.27, 0, panelMat),
    box(lw * 0.68, lh * 0.36, leafM + 0.012, -lw / 2, lh * 0.73, 0, panelMat),
    box(0.12, 0.025, leafM + 0.1, -lw + 0.1, Math.min(HANDLE_Y, lh / 2), 0, new MeshStandardMaterial({ color: COLOR.handle, roughness: 0.3, metalness: 0.8 })),
  );
  return [
    box(frameM, o.height, depth, x0 + frameM / 2, (y0 + y1) / 2, th / 2, frame),
    box(frameM, o.height, depth, x1 - frameM / 2, (y0 + y1) / 2, th / 2, frame),
    box(o.width - frameM * 2, frameM, depth, (x0 + x1) / 2, y1 - frameM / 2, th / 2, frame),
    hinge,
  ];
}

function sash(w: number, h: number, d: number, panes: number, frame: Material, glass: Material): Group {
  const group = new Group();
  group.add(
    box(w, sashM, d, w / 2, sashM / 2, 0, frame),
    box(w, sashM, d, w / 2, h - sashM / 2, 0, frame),
    box(sashM, h - sashM * 2, d, sashM / 2, h / 2, 0, frame),
    box(sashM, h - sashM * 2, d, w - sashM / 2, h / 2, 0, frame),
    ...Array.from({ length: panes }, (_, k) => box(w - sashM * 2, h - sashM * 2, PANE, w / 2, h / 2, (k - (panes - 1) / 2) * Math.min(PANE_GAP, d / panes), glass)),
  );
  return group;
}

function windowModel(o: Opening, th: number): Object3D[] {
  const frame = new MeshStandardMaterial({ color: COLOR.windowFrame, roughness: 0.5 });
  const glass = new MeshStandardMaterial({ color: COLOR.glass, transparent: true, opacity: 0.3, roughness: 0.05 });
  const x0 = o.offset, x1 = o.offset + o.width, y0 = o.sill, y1 = o.sill + o.height;
  const depth = Math.min(th, o.depthM ?? editor.opening.window.depthM), z = th / 2;
  const iw = o.width - frameM * 2, ih = o.height - frameM * 2;
  const sashes = sashesOf(o), sw = iw / sashes.length;
  const out: Object3D[] = [
    box(o.width, frameM, depth, (x0 + x1) / 2, y0 + frameM / 2, z, frame),
    box(o.width, frameM, depth, (x0 + x1) / 2, y1 - frameM / 2, z, frame),
    box(frameM, ih, depth, x0 + frameM / 2, (y0 + y1) / 2, z, frame),
    box(frameM, ih, depth, x1 - frameM / 2, (y0 + y1) / 2, z, frame),
    box(o.width + sillOutM * 2, 0.03, z + sillOutM, (x0 + x1) / 2, y0 - 0.015, (z - sillOutM) / 2, frame),
  ];
  sashes.forEach((q, i) => {
    const part = sash(sw, ih, depth * SASH_SHARE, PANES[o.glazing], frame, glass), pivot = new Group();
    pivot.position.set(x0 + frameM + (q.hingeEnd ? i + 1 : i) * sw, y0 + frameM, z);
    part.position.x = q.hingeEnd ? -sw : 0;
    pivot.rotation.y = q.opens ? (q.hingeEnd ? -1 : 1) * swing(o) : 0;
    pivot.add(part);
    out.push(pivot);
  });
  return out;
}

export const openingModel = (o: Opening, th: number): Object3D[] => (o.kind === 'door' ? doorModel(o, th) : windowModel(o, th));
