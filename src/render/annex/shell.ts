import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, ShapeGeometry, type Object3D } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { annexPlans, type AnnexPlan } from '../../annex/plan';
import { holeOutline } from '../../annex/stairs';
import type { Project, Selection, Vec2, Vec3 } from '../../contracts';
import { ceilingOf } from '../../geometry/shape';
import { matte } from '../look/textiles';
import { openingModel } from '../models/openings';
import { outlineShape, wallMatrix } from '../models/walls';

const cfg = editor.annex, look = cfg.look;
const sheet = (geometry: BufferGeometry, color: Color, opacity: number, order: number): Mesh => {
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide }));
  mesh.renderOrder = order;
  return mesh;
};

function lines(points: Vec3[], color: Color, opacity: number): LineSegments {
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points.flat(), 3)), line = new LineSegments(geometry, new LineBasicMaterial({ color, transparent: true, opacity }));
  line.raycast = () => undefined;
  return line;
}

// Neighboring room: a semi-transparent shell, because its calculation is approximate; the shared wall and slab belong to our room
function shellOf({ annex, room, walls, baseY, shared }: AnnexPlan, project: Project, hole: Vec2[] | null, on: boolean): Group {
  const group = new Group(), color = new Color(on ? look.select : look.color), high = room.room.height, points = walls.map((w) => w.a), floor = annex.place === 'below' || !hole ? outlineShape(points) : outlineShape(points, [hole]);
  group.add(sheet(new ShapeGeometry(floor).rotateX(Math.PI / 2), color, look.floor[annex.place], 1));
  const planes = walls.filter((w) => w.index !== shared).map((w) => {
    const own = room.openings.filter((o) => o.wall === w.index), matrix = wallMatrix(w), local = new Group(), box = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    local.matrixAutoUpdate = false;
    local.matrix.copy(matrix);
    own.forEach((o) => local.add(...openingModel(o, project.room.wallThickness)));
    group.add(local);
    return new ShapeGeometry(outlineShape(box(0, 0, w.length, high), own.map((o) => box(o.offset, o.sill, o.offset + o.width, o.sill + o.height)))).applyMatrix4(matrix);
  });
  group.add(sheet(mergeGeometries(planes), color, look.wall[annex.place], 2));
  const edges = walls.flatMap((w): Vec3[] => [...[0, high].flatMap((y): Vec3[] => [[w.a[0], y, w.a[1]], [w.b[0], y, w.b[1]]]), [w.a[0], 0, w.a[1]], [w.a[0], high, w.a[1]]]);
  group.add(lines(edges, color, on ? 1 : look.edge));
  group.position.y = baseY;
  group.userData.pick = { selection: { type: 'annex', id: annex.id }, drag: 'none' };
  return group;
}

// Side faces of the hole: from the ceiling of the lower room to the floor of the upper storey
function slabRing(hole: Vec2[], y0: number, y1: number): Mesh {
  const position = hole.flatMap(([ax, az], i) => { const [bx, bz] = hole[(i + 1) % hole.length]; return [ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az]; });
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(position, 3)), material = matte(look.slab, 0.9);
  geometry.computeVertexNormals();
  material.side = DoubleSide;
  return new Mesh(geometry, material);
}

export function annexModels(project: Project, selection: Selection): { group: Group; pickables: Object3D[] } {
  const group = new Group(), hole = holeOutline(project), plans = annexPlans(project), floor = plans.find((p) => p.annex.place !== 'side');
  const pickables = plans.map((plan) => shellOf(plan, project, plan === floor ? hole : null, selection.type === 'annex' && selection.id === plan.annex.id));
  if (pickables.length) group.add(...pickables);
  if (hole && floor) group.add(slabRing(hole, floor.annex.place === 'above' ? ceilingOf(project.room).peak : -cfg.slabM, floor.annex.place === 'above' ? floor.baseY : 0));
  return { group, pickables };
}
