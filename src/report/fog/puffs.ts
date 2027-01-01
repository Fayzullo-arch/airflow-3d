import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import { attribute, smoothstep, uv } from 'three/tsl';
import editor from '../../../config/editor.json';
import type { Puffs } from './harm';

const cfg = editor.report.fog;
export interface PuffLayer { mesh: Mesh; set(list: { color: string; puffs: Puffs }[], cellM: number): boolean }

// Fog of many soft round clouds that face the fixed direction of the picture, the farthest drawn first; a stronger harm = a denser cloud
export function createPuffs(order: number): PuffLayer {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }), tint = attribute('tint', 'vec4'), mesh = new Mesh(new BufferGeometry(), material);
  material.colorNode = tint.rgb;
  material.opacityNode = tint.a.mul(smoothstep(0.5, 0, uv().sub(0.5).length()));
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  const look = new Vector3(...(editor.report.dir as [number, number, number])).normalize(), side = new Vector3(0, 1, 0).cross(look).normalize(), up = look.clone().cross(side);
  return {
    mesh,
    set(list, cellM) {
      const all = list.flatMap(({ color, puffs }) => { const c = new Color(color); return Array.from({ length: puffs.length / 4 }, (_, k) => ({ at: new Vector3().fromArray(puffs, 4 * k), strength: puffs[4 * k + 3], c })); }).map((p) => ({ ...p, depth: p.at.dot(look) })).sort((a, b) => a.depth - b.depth);
      const r = cellM * cfg.radius, n = all.length, position = new Float32Array(12 * n), tints = new Float32Array(16 * n), uvs = new Float32Array(8 * n), index = new Uint32Array(6 * n), corner = new Vector3();
      all.forEach(({ at, strength, c }, k) => {
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], q) => {
          corner.copy(at).addScaledVector(side, a * r).addScaledVector(up, b * r).toArray(position, 12 * k + 3 * q);
          tints.set([c.r, c.g, c.b, cfg.alpha[0] + (cfg.alpha[1] - cfg.alpha[0]) * strength], 16 * k + 4 * q);
          uvs.set([(a + 1) / 2, (b + 1) / 2], 8 * k + 2 * q);
        });
        index.set([0, 1, 2, 0, 2, 3].map((q) => 4 * k + q), 6 * k);
      });
      mesh.geometry.dispose();
      mesh.geometry = new BufferGeometry();
      mesh.geometry.setAttribute('position', new BufferAttribute(position, 3)).setAttribute('tint', new BufferAttribute(tints, 4)).setAttribute('uv', new BufferAttribute(uvs, 2)).setIndex(new BufferAttribute(index, 1));
      return (mesh.visible = n > 0);
    },
  };
}
