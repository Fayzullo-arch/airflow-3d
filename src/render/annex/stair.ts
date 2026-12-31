import { BoxGeometry, CylinderGeometry, Group, Mesh, Quaternion, Vector3, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { isAbove, storeyM } from '../../annex/plan';
import { holeParts, poleOf, stepsOf, unionOutline } from '../../annex/stairs';
import type { Project, SceneObject, Vec2, Vec3 } from '../../contracts';
import { shapeToPoints, wallsOf } from '../../geometry/shape';
import { partBox } from '../../placement/parts';
import { keep } from '../look/surfaces';
import { matte, wood } from '../look/textiles';

const cfg = editor.annex.stair, look = editor.annex.look, X = new Vector3(1, 0, 0);
const beam = (a: Vector3, b: Vector3, wide: number, material: Material): Mesh => {
  const mesh = new Mesh(new BoxGeometry(Math.max(1e-3, a.distanceTo(b)), wide, wide), material);
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.quaternion.copy(new Quaternion().setFromUnitVectors(X, b.clone().sub(a).normalize()));
  return mesh;
};

// Stair railing on the open side: a point at the open edge of every step
function openSide(o: SceneObject, at: Vec3, yaw: number): Vec2 {
  const [w, , d] = o.size, m = o.flip ? -1 : 1, s = cfg.legM, e = look.railIn;
  if (o.stair === 'spiral') return [(w / 2 - e) * Math.cos(-yaw), (w / 2 - e) * Math.sin(-yaw)];
  if (o.stair !== 'turn') return [at[0], d / 2 - e];
  const x = s - w / 2 - e, z = s - d / 2 - e;
  return at[2] > z + e ? [m * x, at[2]] : m * at[0] > x + e ? [at[0], z] : [m * x, z];
}

function hedge(o: SceneObject, project: Project, y: number, steel: Material): Mesh[] {
  const m = o.flip ? -1 : 1, outline = unionOutline(holeParts(o, project).map(({ size, at }) => ({ x0: at[0] - size[0] / 2, x1: at[0] + size[0] / 2, z0: at[2] - size[2] / 2, z1: at[2] + size[2] / 2 }))), out = o.stair === 'spiral' ? 1 : m;
  const end = Math.max(...outline.map(([x]) => out * x)), walls = wallsOf(shapeToPoints(project.room.shape));
  return outline.flatMap(([ax, az], i): Mesh[] => {
    const [bx, bz] = outline[(i + 1) % outline.length], [x, , z] = partBox(o, { size: [0, 0, 0], at: [(ax + bx) / 2, 0, (az + bz) / 2] }).min;
    const exit = Math.min(out * ax, out * bx) > end - 1e-6, byWall = walls.some((w) => (x - w.a[0]) * w.n[0] + (z - w.a[1]) * w.n[1] < look.nearWallM);
    if (exit || byWall) return [];
    const a = new Vector3(ax, y, az), b = new Vector3(bx, y, bz), n = Math.max(1, Math.round(a.distanceTo(b) / look.postM)), up = new Vector3(0, cfg.railM, 0);
    const posts = Array.from({ length: n + 1 }, (_, k) => { const p = a.clone().lerp(b, k / n); return beam(p, p.clone().add(up), look.postWide, steel); });
    return [...posts, ...[1, 0.5].map((k) => beam(a.clone().addScaledVector(up, k), b.clone().addScaledVector(up, k), k === 1 ? look.railWide : look.postWide, steel))];
  });
}

// Stair model relative to its own center; stairs to the lower storey are below the floor
export function stairModel(o: SceneObject, project: Project): Group {
  const group = new Group(), rise = storeyM(project), base = isAbove(project) ? 0 : -rise, steel = keep('stair steel', () => matte(look.steel, 0.35, 0.8)), oak = wood(look.step), steps = stepsOf(o, rise);
  for (const { size, at, yaw } of steps) {
    const mesh = new Mesh(new BoxGeometry(...size), oak);
    mesh.position.set(at[0], base + at[1] + size[1] / 2, at[2]);
    mesh.rotation.y = yaw;
    const proxy = new Mesh(new BoxGeometry(size[0], look.pickM, size[2]), oak); // the stairs are also picked through the space between the steps
    proxy.position.copy(mesh.position).setY(base + at[1] + size[1] - look.pickM / 2);
    proxy.rotation.y = yaw;
    proxy.visible = false;
    proxy.userData.proxy = true;
    group.add(mesh, proxy);
  }
  const rail = steps.map(({ size, at, yaw }) => { const [x, z] = openSide(o, at, yaw); return new Vector3(x, base + at[1] + size[1], z); }), up = new Vector3(0, cfg.railM, 0);
  rail.forEach((p, i) => {
    group.add(beam(p, p.clone().add(up), look.postWide, steel));
    if (i) group.add(beam(rail[i - 1].clone().add(up), p.clone().add(up), look.railWide, steel));
  });
  const pole = poleOf(o, rise + cfg.railM);
  if (pole) {
    const mesh = new Mesh(new CylinderGeometry(cfg.poleM / 2, cfg.poleM / 2, pole.size[1], 20), steel);
    mesh.position.y = base + pole.size[1] / 2;
    group.add(mesh);
  }
  if (!pole) for (const side of o.stair === 'turn' ? [] : [-1, 1]) { // straight stairs: the two side stringers
    const z = side * (o.size[2] / 2 - look.railIn), [a, b] = [steps[0], steps[steps.length - 1]].map((q) => new Vector3(q.at[0], base + q.at[1] - look.beamWide / 2, z));
    group.add(beam(a, b, look.beamWide, steel));
  }
  group.add(...hedge(o, project, base + rise, steel));
  return group;
}
