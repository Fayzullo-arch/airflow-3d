import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Path, Shape, ShapeGeometry, Vector3, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Opening, Vec2 } from '../../contracts';
import { offsetPoints, wallsOf, type CeilingInfo, type Wall } from '../../geometry/shape';
import { ceilingMaterial } from '../look/surfaces';

export { floorMaterial, wallMaterial } from '../look/surfaces';
const { cutStubM } = editor.render;
const ceilingCfg = editor.ceiling;
const CUT_COLOR = 0x4a4f57, CEILING_COLOR = editor.ceiling.colors[0];
const EPS = 1e-4;

export const outerPoints = (walls: Wall[], th: number): Vec2[] => offsetPoints(walls, -th);

export function outlineShape(points: Vec2[], holes: Vec2[][] = []): Shape {
  const path = <T extends Path>(target: T, list: Vec2[]): T => {
    list.forEach(([x, z], i) => (i === 0 ? target.moveTo(x, z) : target.lineTo(x, z)));
    target.closePath();
    return target;
  };
  const shape = path(new Shape(), points);
  holes.forEach((hole) => shape.holes.push(path(new Path(), hole)));
  return shape;
}

const within = (list: Vec2[], outer: Vec2[]): boolean => { const w = wallsOf(outer); return list.every(([x, z]) => w.every(({ a, n }) => (x - a[0]) * n[0] + (z - a[1]) * n[1] > 0)); };
const flatAt = (shape: Shape, y: number): BufferGeometry => new ShapeGeometry(shape).rotateX(Math.PI / 2).translate(0, y, 0);

export function wallMatrix(wall: Wall): Matrix4 {
  const x = new Vector3(wall.t[0], 0, wall.t[1]), y = new Vector3(0, 1, 0), z = new Vector3(-wall.t[1], 0, wall.t[0]);
  return new Matrix4().makeBasis(x, y, z).setPosition(wall.a[0], 0, wall.a[1]);
}

// hole: the stair hole (in a flat ceiling or in the raised part of a tray ceiling)
export function ceilingMesh(points: Vec2[], info: CeilingInfo, color?: string, hole: Vec2[] | null = null): Mesh {
  const parts: BufferGeometry[] = [], H = info.base, rise = info.peak - info.base;
  if (info.inset) {
    const inset = info.inset;
    parts.push(flatAt(outlineShape(points, [inset]), H), flatAt(outlineShape(inset, hole && within(hole, inset) ? [hole] : []), info.peak));
    const band: number[] = [];
    inset.forEach(([x0, z0], i) => {
      const [x1, z1] = inset[(i + 1) % inset.length];
      band.push(x0, H, z0, x1, H, z1, x1, info.peak, z1, x0, H, z0, x1, info.peak, z1, x0, info.peak, z0);
    });
    parts.push(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(band, 3)));
  } else if (info.ellipse) {
    const e = info.ellipse, seg = ceilingCfg.segments, rings = ceilingCfg.rings, dome = info.shape.kind === 'dome';
    const rim: Vec2[] = Array.from({ length: seg }, (_, k) => [e.cx + e.a * Math.cos((2 * Math.PI * k) / seg), e.cz + e.b * Math.sin((2 * Math.PI * k) / seg)]);
    parts.push(flatAt(outlineShape(points, [rim]), H));
    const pos: number[] = [], index: number[] = [];
    for (let r = 0; r <= rings; r++) for (let k = 0; k < seg; k++) {
      const f = r / rings, th = (2 * Math.PI * k) / seg, y = H + rise * (dome ? Math.sqrt(1 - f * f) : 1 - f);
      pos.push(e.cx + e.a * f * Math.cos(th), y, e.cz + e.b * f * Math.sin(th));
      if (r < rings) {
        const a = r * seg + k, b = r * seg + ((k + 1) % seg);
        index.push(a, a + seg, b, b, a + seg, b + seg);
      }
    }
    parts.push(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3)).setIndex(index).toNonIndexed());
  } else parts.push(flatAt(outlineShape(points, hole ? [hole] : []), H));
  const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => {
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    return g;
  }));
  merged.computeVertexNormals();
  return new Mesh(merged, ceilingMaterial(color ?? CEILING_COLOR));
}

function prism(quad: Vec2[], y0: number, y1: number, material: Material): Mesh {
  const shape = new Shape();
  quad.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, z) : shape.lineTo(x, z)));
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y1, 0);
  return new Mesh(geometry, material);
}

export function wallSolids(wall: Wall, outerA: Vec2, outerB: Vec2, height: number, th: number, openings: Pick<Opening, 'offset' | 'width' | 'sill' | 'height'>[], material: Material): Mesh[] {
  const meshes: Mesh[] = [];
  const at = (s: number, out: number): Vec2 => [wall.a[0] + wall.t[0] * s - wall.n[0] * out, wall.a[1] + wall.t[1] * s - wall.n[1] * out];
  const outer = (s: number): Vec2 => (s <= EPS ? outerA : s >= wall.length - EPS ? outerB : at(s, th));
  const piece = (s0: number, s1: number, y0: number, y1: number) => {
    if (s1 - s0 > EPS && y1 - y0 > EPS) meshes.push(prism([at(s0, 0), at(s1, 0), outer(s1), outer(s0)], y0, y1, material));
  };
  let s = 0;
  for (const o of [...openings].sort((p, q) => p.offset - q.offset)) {
    const end = o.offset + o.width;
    piece(s, o.offset, 0, height);
    piece(o.offset, end, 0, o.sill);
    piece(o.offset, end, o.sill + o.height, height);
    s = end;
  }
  piece(s, wall.length, 0, height);
  return meshes;
}

export function wallStub(wall: Wall, outerA: Vec2, outerB: Vec2): Mesh {
  return prism([wall.a, wall.b, outerB, outerA], 0, cutStubM, new MeshStandardMaterial({ color: CUT_COLOR, roughness: 0.9 }));
}
