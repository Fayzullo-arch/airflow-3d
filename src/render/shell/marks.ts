import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BoxGeometry, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Opening, Vec2 } from '../../contracts';
import type { WallCrack } from '../../leaks/cracks';

const cfg = editor.marks;

function bar(a: Vec2, b: Vec2, z: number): BufferGeometry {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return new BoxGeometry(len + cfg.lineM, cfg.lineM, cfg.lineM).rotateZ(Math.atan2(b[1] - a[1], b[0] - a[0])).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z);
}
function run(a: Vec2, b: Vec2, z: number, dashed: boolean): BufferGeometry[] {
  if (!dashed) return [bar(a, b, z)];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round((len + cfg.gapM) / (cfg.dashM + cfg.gapM))), on = (len - (n - 1) * cfg.gapM) / n, at = (s: number): Vec2 => [a[0] + ((b[0] - a[0]) * s) / len, a[1] + ((b[1] - a[1]) * s) / len];
  return Array.from({ length: n }, (_, k) => bar(at(k * (on + cfg.gapM)), at(k * (on + cfg.gapM) + on), z));
}

// Ramka va ichki belgi (deraza: xoch, eshik: ochilish burchagi); devor koordinatasida, ko'rinmaydigan tomonda shtrix
export function openingMark(o: Opening, z: number, dashed: boolean): Mesh {
  const x0 = o.offset, x1 = o.offset + o.width, y0 = o.sill, y1 = o.sill + o.height, lines: [Vec2, Vec2][] = [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]];
  if (dashed && o.kind === 'window') lines.push([[x0, y0], [x1, y1]], [[x0, y1], [x1, y0]]);
  if (dashed && o.kind === 'door') lines.push([[x0, y0], [x1, (y0 + y1) / 2]], [[x1, (y0 + y1) / 2], [x0, y1]]);
  const mesh = new Mesh(mergeGeometries(lines.flatMap(([a, b]) => run(a, b, z, dashed))), new MeshBasicMaterial({ color: dashed ? cfg.hidden : cfg.shown }));
  mesh.userData.proxy = true;
  return mesh;
}

// Devor yoriqlari: ichki yuzaga yopishgan, uchlari ingichka qora chiziqlar
export function crackMesh(cracks: WallCrack[]): Mesh | null {
  if (!cracks.length) return null;
  const pos: number[] = [], z = -cfg.crackLiftM;
  for (const { pts } of cracks) {
    const side = pts.map((_, k): Vec2 => {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, half = (cfg.crackM / 2) * Math.sin((Math.PI * (k + 0.35)) / (pts.length - 0.3));
      return [(-(b[1] - a[1]) / len) * half, ((b[0] - a[0]) / len) * half];
    });
    for (let k = 1; k < pts.length; k++) {
      const [p, q, u, v] = [pts[k - 1], pts[k], side[k - 1], side[k]];
      pos.push(p[0] - u[0], p[1] - u[1], z, q[0] - v[0], q[1] - v[1], z, q[0] + v[0], q[1] + v[1], z, p[0] - u[0], p[1] - u[1], z, q[0] + v[0], q[1] + v[1], z, p[0] + u[0], p[1] + u[1], z);
    }
  }
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: cfg.crack, roughness: 1, side: DoubleSide }));
  mesh.userData.proxy = true;
  return mesh;
}
