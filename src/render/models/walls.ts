import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Path, Shape, ShapeGeometry, Vector3, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Opening, Vec2 } from '../../contracts';
import { wallsOf, type CeilingInfo, type Corner, type Wall } from '../../geometry/shape';
import { ceilingMaterial } from '../look/surfaces';

export { floorMaterial, wallMaterial } from '../look/surfaces';
const { cutStubM } = editor.render;
const ceilingCfg = editor.ceiling;
const CUT_COLOR = 0x4a4f57, CEILING_COLOR = editor.ceiling.colors[0];
const EPS = 1e-4;

// Outer face of a corner, one point per point of its arc; where a corner sticks into the room and is rounder than the wall is thick, the outer face stays sharp
export function outerArc(c: Corner, prev: Wall, next: Wall, th: number): Vec2[] {
  const k = -th / Math.max(0.2, 1 + prev.n[0] * next.n[0] + prev.n[1] * next.n[1]), tip: Vec2 = [c.at[0] + (prev.n[0] + next.n[0]) * k, c.at[1] + (prev.n[1] + next.n[1]) * k];
  return c.arc.map(([x, z], i): Vec2 => (c.r <= 0 || (c.bend < 0 && c.r < th) ? tip : [x - c.normals[i][0] * th, z - c.normals[i][1] * th]));
}
export interface CornerFace { corner: Corner; outer: Vec2[] }
// Half of the corner that belongs to a wall: from the middle of the arc to the start of the wall, or from its end to the middle
function halfOf({ corner: c, outer }: CornerFace, side: 'start' | 'end') {
  const mid = (c.arc.length - 1) / 2, cut = <T>(list: T[]): T[] => (side === 'start' ? list.slice(mid) : list.slice(0, mid + 1));
  return { inner: cut(c.arc), outer: cut(outer), normals: cut(c.normals) };
}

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

// Curved piece of the wall; the picture continues from the straight part (same u as ExtrudeGeometry: the x or z of the plan)
function arcSolid(wall: Wall, face: CornerFace, side: 'start' | 'end', height: number, material: Material): Mesh | null {
  const { inner, outer, normals } = halfOf(face, side), last = inner.length - 1;
  if (last < 1) return null;
  const position: number[] = [], normal: number[] = [], uv: number[] = [], axis = Math.abs(wall.t[0]) > Math.abs(wall.t[1]) ? 0 : 1, step = Math.hypot(inner[1][0] - inner[0][0], inner[1][1] - inner[0][1]);
  const u = inner.map((_, i) => wall.a[axis] + wall.t[axis] * (side === 'start' ? wall.from - (last - i) * step : wall.to + i * step));
  type Corner3 = { p: [number, number, number]; n: [number, number, number]; t: Vec2 };
  const put = (...list: Corner3[]) => list.forEach((q) => { position.push(...q.p); normal.push(...q.n); uv.push(...q.t); });
  const quad = (a: Corner3, b: Corner3, c: Corner3, d: Corner3) => {
    const [e, f] = [b, d].map((q) => q.p.map((v, k) => v - a.p[k])), g = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    if (g[0] * a.n[0] + g[1] * a.n[1] + g[2] * a.n[2] > 0) put(a, b, c, a, c, d); else put(a, c, b, a, d, c);
  };
  const at = ([x, z]: Vec2, y: number, nx: number, ny: number, nz: number, s: number): Corner3 => ({ p: [x, y, z], n: [nx, ny, nz], t: [s, y + 1 - height] });
  const flat = ([x, z]: Vec2, y: number, ny: 1 | -1): Corner3 => ({ p: [x, y, z], n: [0, ny, 0], t: [x, z] });
  for (let i = 0; i < last; i++) {
    const [a, b, c, d] = [inner[i], inner[i + 1], outer[i + 1], outer[i]], [[ax, az], [bx, bz]] = [normals[i], normals[i + 1]];
    quad(at(a, 0, ax, 0, az, u[i]), at(b, 0, bx, 0, bz, u[i + 1]), at(b, height, bx, 0, bz, u[i + 1]), at(a, height, ax, 0, az, u[i]));
    if (Math.hypot(c[0] - d[0], c[1] - d[1]) > EPS) quad(at(d, 0, -ax, 0, -az, u[i]), at(c, 0, -bx, 0, -bz, u[i + 1]), at(c, height, -bx, 0, -bz, u[i + 1]), at(d, height, -ax, 0, -az, u[i]));
    for (const [y, ny] of [[height, 1], [0, -1]] as const) quad(flat(a, y, ny), flat(b, y, ny), flat(c, y, ny), flat(d, y, ny));
  }
  const m = side === 'start' ? 0 : last, k = side === 'start' ? -1 : 1, across = [normals[m][1] * k, -normals[m][0] * k], th = Math.hypot(outer[m][0] - inner[m][0], outer[m][1] - inner[m][1]); // the cut in the middle of the corner is seen when the next wall is hidden
  quad(at(inner[m], 0, across[0], 0, across[1], 0), at(outer[m], 0, across[0], 0, across[1], th), at(outer[m], height, across[0], 0, across[1], th), at(inner[m], height, across[0], 0, across[1], 0));
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(position, 3)).setAttribute('normal', new Float32BufferAttribute(normal, 3)).setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return new Mesh(geometry, material);
}

export function wallSolids(wall: Wall, start: CornerFace, end: CornerFace, height: number, th: number, openings: Pick<Opening, 'offset' | 'width' | 'sill' | 'height'>[], material: Material): Mesh[] {
  const meshes = [arcSolid(wall, start, 'start', height, material), arcSolid(wall, end, 'end', height, material)].filter((m) => m !== null), outerA = start.outer[start.outer.length - 1], outerB = end.outer[0];
  const at = (s: number, out: number): Vec2 => [wall.a[0] + wall.t[0] * s - wall.n[0] * out, wall.a[1] + wall.t[1] * s - wall.n[1] * out];
  const outer = (s: number): Vec2 => (s <= wall.from + EPS ? outerA : s >= wall.to - EPS ? outerB : at(s, th));
  const piece = (s0: number, s1: number, y0: number, y1: number) => {
    if (s1 - s0 > EPS && y1 - y0 > EPS) meshes.push(prism([at(s0, 0), at(s1, 0), outer(s1), outer(s0)], y0, y1, material));
  };
  let s = wall.from;
  for (const o of [...openings].sort((p, q) => p.offset - q.offset)) {
    const end = o.offset + o.width;
    piece(s, o.offset, 0, height);
    piece(o.offset, end, 0, o.sill);
    piece(o.offset, end, o.sill + o.height, height);
    s = end;
  }
  piece(s, wall.to, 0, height);
  return meshes;
}

export function wallStub(start: CornerFace, end: CornerFace): Mesh {
  const a = halfOf(start, 'start'), b = halfOf(end, 'end'), plan = [...a.inner, ...b.inner, ...[...a.outer, ...b.outer].reverse()].filter((p, i, all) => i === 0 || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > EPS);
  return prism(plan, 0, cutStubM, new MeshStandardMaterial({ color: CUT_COLOR, roughness: 0.9 }));
}
