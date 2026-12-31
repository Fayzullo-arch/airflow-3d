import { CapsuleGeometry, Group, Mesh, Quaternion, SphereGeometry, Vector3, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { SceneObject, Vec3 } from '../../contracts';
import { bodyOf, poseOf } from '../../people/body';
import { fabric, matte, wood } from '../look/textiles';
import { part, soft } from '../models/furniture';

const cfg = editor.person, UP = new Vector3(0, 1, 0);

function limb(a: Vec3, b: Vec3, r: number, material: Material): Mesh {
  const from = new Vector3(...a), to = new Vector3(...b), dir = to.clone().sub(from), len = dir.length();
  const mesh = new Mesh(new CapsuleGeometry(r, Math.max(1e-3, len), 6, 16), material);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.copy(new Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return mesh;
}
const ball = (at: Vec3, scale: Vec3, material: Material): Mesh => {
  const mesh = new Mesh(new SphereGeometry(1, 24, 18), material);
  mesh.position.set(...at);
  mesh.scale.set(...scale);
  return mesh;
};
const shirtOf = (id: string): string => cfg.clothes[(Number(id.replace(/\D/g, '')) || 0) % cfg.clothes.length];

// Head: face at +z; when lying the whole group is laid on its back
function head(at: Vec3, skin: Material, hair: Material): Group {
  const group = new Group();
  group.add(ball([0, 0, 0], [0.085, 0.115, 0.1], skin), ball([0, 0.03, -0.018], [0.092, 0.1, 0.098], hair), ball([0, -0.015, 0.1], [0.012, 0.02, 0.016], skin));
  for (const x of [-1, 1]) group.add(ball([x * 0.032, 0.012, 0.09], [0.009, 0.009, 0.007], matte(cfg.shoes)), ball([x * 0.085, 0, 0], [0.012, 0.026, 0.018], skin));
  group.position.set(...at);
  return group;
}

function chair(): Group {
  const group = new Group(), oak = wood(cfg.chair), y = cfg.seatY;
  group.add(part(0.42, 0.03, 0.42, 0, y - 0.03, -0.16, oak), part(0.4, 0.26, 0.025, 0, y + 0.26, -0.41, oak));
  for (const x of [-1, 1]) { group.add(part(0.035, y - 0.03, 0.035, x * 0.185, 0, 0.03, oak), part(0.035, y + 0.52, 0.035, x * 0.185, 0, -0.41, oak)); }
  return group;
}

export function personModel(o: Pick<SceneObject, 'id' | 'pose' | 'attachTo'>): Group {
  const group = new Group(), skin = matte(cfg.skin, 0.65), hair = matte(cfg.hair, 0.9), shirt = fabric(shirtOf(o.id)), trousers = fabric(cfg.legs), shoe = matte(cfg.shoes, 0.5), pose = poseOf(o);
  if (pose === 'sleep') {
    const y = bodyOf(o).lift, sheet = fabric(cfg.blanket);
    if (y > 0) group.add(soft(0.72, y, 1.9, 0, 0, 0, fabric(cfg.mat), 0.025), soft(0.5, 0.09, 0.3, 0, y - 0.02, -0.74, matte('#f1eee6', 0.9), 0.04));
    const face = head([0, y + 0.15, -0.72], skin, hair);
    face.rotation.x = -Math.PI / 2;
    group.add(face, limb([-0.12, y + 0.12, -0.5], [0.12, y + 0.12, -0.5], 0.075, shirt), limb([0, y + 0.11, -0.44], [0, y + 0.11, -0.2], 0.12, shirt), limb([0, y + 0.1, -0.6], [0, y + 0.1, -0.55], 0.05, skin));
    for (const x of [-1, 1]) group.add(limb([x * 0.21, y + 0.09, -0.46], [x * 0.24, y + 0.1, -0.16], 0.04, shirt), limb([x * 0.23, y + 0.15, -0.14], [x * 0.08, y + 0.24, -0.02], 0.034, skin));
    group.add(soft(0.56, 0.2, 1.05, 0, y + 0.01, 0.34, sheet, 0.09), soft(0.58, 0.05, 0.16, 0, y + 0.18, -0.13, matte('#e9edf5', 0.9), 0.025), soft(0.3, 0.27, 0.2, 0, y, 0.74, sheet, 0.09));
    return group;
  }
  const sit = pose === 'sit', z = sit ? -0.24 : 0, hip = sit ? cfg.seatY + 0.1 : 0.88, neck = hip + 0.55, crown = neck + 0.2;
  if (sit && !o.attachTo) group.add(chair());
  group.add(head([0, crown, z + 0.01], skin, hair), limb([0, neck - 0.02, z], [0, neck + 0.08, z], 0.05, skin));
  group.add(limb([-0.13, neck - 0.09, z], [0.13, neck - 0.09, z], 0.075, shirt), limb([0, neck - 0.14, z], [0, hip + 0.1, z], 0.125, shirt), limb([-0.06, hip, z], [0.06, hip, z], 0.11, trousers));
  for (const x of [-1, 1]) {
    const shoulder: Vec3 = [x * 0.2, neck - 0.1, z], elbow: Vec3 = sit ? [x * 0.24, hip + 0.18, z + 0.04] : [x * 0.245, neck - 0.36, z - 0.02], hand: Vec3 = sit ? [x * 0.11, hip + 0.1, z + 0.3] : [x * 0.25, neck - 0.6, z + 0.05];
    group.add(limb(shoulder, elbow, 0.045, shirt), limb(elbow, hand, 0.036, skin), ball(hand, [0.04, 0.05, 0.04], skin));
    const thigh: Vec3 = [x * 0.09, hip - 0.02, z], knee: Vec3 = sit ? [x * 0.1, cfg.seatY + 0.07, 0.24] : [x * 0.1, 0.48, 0.015], ankle: Vec3 = sit ? [x * 0.1, 0.1, 0.27] : [x * 0.1, 0.1, 0];
    group.add(limb(thigh, knee, 0.075, trousers), limb(knee, ankle, 0.055, trousers), limb([ankle[0], 0.045, ankle[2] - 0.01], [ankle[0], 0.045, ankle[2] + 0.12], 0.044, shoe));
  }
  return group;
}
