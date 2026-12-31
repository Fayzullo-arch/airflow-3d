import { Color, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector2, Vector3 } from 'three/webgpu';
import type { SceneObject, Vec3 } from '../../contracts';
import editor from '../../../config/editor.json';
import { matte, wood } from '../look/textiles';
import { armchair, chair, rod } from './chairs';
import { coffeeTable, diningTable, dresser } from './cabinets';

const COLOR = { pot: 0xe9e4da, soil: 0x3b2a1f, stem: '#6d5a3c', leaves: ['#2f6b3a', '#3f8247', '#276036', '#559253'] };
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

// Bukilgan barg: uzunligi 1, eni ~0,42, dastasi (0, 0, 0) da, uchi +z tomonda
function leafGeometry(): PlaneGeometry {
  const geometry = new PlaneGeometry(1, 1, 4, 8).rotateX(-Math.PI / 2), at = geometry.getAttribute('position');
  for (let k = 0; k < at.count; k++) {
    const u = at.getZ(k) + 0.5, side = at.getX(k) * 2, half = 0.21 * Math.sin(Math.PI * Math.pow(u, 0.72)) ** 0.8;
    at.setXYZ(k, side * half, Math.abs(side) * half * 0.35 - u * u * 0.32, u * 0.96);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function plant([w, h, d]: Vec3): Group {
  const group = new Group(), p = editor.parts.plant, small = Math.min(w, d), pot = (small * p.potShare) / 2, potH = Math.min(p.potM, h / 2), bark = wood(COLOR.stem, 0.8);
  const profile = [[0, 0], [pot * 0.7, 0], [pot * 0.76, 0.015], [pot, potH - 0.03], [pot, potH], [pot * 0.92, potH], [pot * 0.9, potH - 0.035]].map(([r, y]) => new Vector2(r, y));
  const soil = new Mesh(new CylinderGeometry(pot * 0.9, pot * 0.9, 0.01, 28), matte(COLOR.soil, 1));
  soil.position.y = potH - 0.035;
  group.add(new Mesh(new LatheGeometry(profile, 36), matte(COLOR.pot, 0.35)), soil);
  const stems = 3, each = Math.max(8, Math.round((h - potH) * 13)), material = new MeshStandardMaterial({ roughness: 0.45, side: DoubleSide }), leaves = new InstancedMesh(leafGeometry(), material, stems * each);
  const m = new Matrix4(), q = new Quaternion(), e = new Euler(0, 0, 0, 'YXZ'), at = new Vector3(), scale = new Vector3(), color = new Color();
  for (let s = 0; s < stems; s++) {
    const a = (2 * Math.PI * s) / stems + 0.4, tall = (h - potH) * (0.9 - s * 0.17), lean = small * 0.13, root: Vec3 = [Math.cos(a) * pot * 0.3, potH - 0.04, Math.sin(a) * pot * 0.3], tip: Vec3 = [Math.cos(a) * lean, potH + tall, Math.sin(a) * lean];
    group.add(rod(root, tip, 0.012, 0.005, bark));
    for (let k = 0; k < each; k++) {
      const u = (k + 0.6) / each, yaw = k * GOLDEN + s, y = root[1] + (tip[1] - root[1]) * (0.18 + 0.82 * u), t = (y - root[1]) / (tip[1] - root[1]), x = root[0] + (tip[0] - root[0]) * t, z = root[2] + (tip[2] - root[2]) * t;
      const reach = small / 2 - Math.hypot(x, z) - 0.01, len = Math.min(0.3, reach) * (1 - 0.35 * u), up = 0.15 + 0.75 * u;
      e.set(-up, yaw, 0);
      leaves.setMatrixAt(s * each + k, m.compose(at.set(x, Math.min(y, h - len * Math.sin(up)), z), q.setFromEuler(e), scale.setScalar(len)));
      leaves.setColorAt(s * each + k, color.set(COLOR.leaves[(k * 7 + s) % COLOR.leaves.length]));
    }
  }
  group.add(leaves);
  return group;
}

export function decorModel(o: Pick<SceneObject, 'kind' | 'size' | 'catalogId'>): Group | null {
  if (o.kind === 'table') return o.catalogId === editor.styles.tableDining ? diningTable(o.size) : o.catalogId === editor.styles.tableCoffee ? coffeeTable(o.size) : null;
  if (o.kind === 'chair') return chair(o.size);
  if (o.kind === 'armchair') return armchair(o.size);
  return o.kind === 'dresser' ? dresser(o.size) : o.kind === 'plant' ? plant(o.size) : null;
}
