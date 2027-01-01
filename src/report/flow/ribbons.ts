import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import { attribute } from 'three/tsl';
import editor from '../../../config/editor.json';
import type { Stream } from './streams';

const cfg = editor.report.flow;
// Air flow lines as flat arrows that face the fixed direction of the picture: pale tail, bright head; cool air blue, warm air orange
export function createRibbons(order: number): { mesh: Mesh; set(list: Stream[], strength?: number): void } {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }), tint = attribute('tint', 'vec4'), mesh = new Mesh(new BufferGeometry(), material);
  material.colorNode = tint.rgb;
  material.opacityNode = tint.a;
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  const look = new Vector3(...(editor.report.dir as [number, number, number])).normalize(), [cool, even, warm] = cfg.colors.map((c) => new Color(c)), shade = new Color();
  return {
    mesh,
    set(list, strength = 1) {
      let sum = 0, points = 0;
      for (const line of list) for (let k = 3; k < line.length; k += 4) { sum += line[k]; points++; }
      const meanC = sum / Math.max(1, points); // drawn white
      const position: number[] = [], tints: number[] = [], index: number[] = [], a = new Vector3(), b = new Vector3(), dir = new Vector3(), side = new Vector3();
      const add = (p: Vector3, half: number, tempC: number, share: number) => {
        const k = Math.max(-1, Math.min(1, (tempC - meanC) / cfg.spanK));
        shade.copy(even).lerp(k < 0 ? cool : warm, Math.abs(k));
        for (const s of [-half, half]) { position.push(p.x + side.x * s, p.y + side.y * s, p.z + side.z * s); tints.push(shade.r, shade.g, shade.b, cfg.opacity * strength * share); }
      };
      for (const line of list) {
        const n = line.length / 4, first = position.length / 3;
        for (let k = 0; k < n; k++) {
          a.fromArray(line, 4 * Math.max(0, k - 1)); b.fromArray(line, 4 * Math.min(n - 1, k + 1));
          side.crossVectors(look, dir.subVectors(b, a)).normalize();
          a.fromArray(line, 4 * k);
          const share = 0.15 + (0.85 * k) / (n - 1);
          add(a, (cfg.widthM / 2) * share, line[4 * k + 3], share);
          if (k) { const o = first + 2 * k; index.push(o - 2, o - 1, o, o - 1, o + 1, o); }
        }
        const o = position.length / 3, t = line[4 * n - 1];
        add(a, cfg.widthM * 1.6, t, 1);
        add(a.addScaledVector(dir.normalize(), cfg.widthM * 4.5), 0, t, 1);
        index.push(o, o + 1, o + 2);
      }
      mesh.geometry.dispose();
      mesh.geometry = new BufferGeometry();
      mesh.geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3)).setAttribute('tint', new BufferAttribute(new Float32Array(tints), 4)).setIndex(index);
      mesh.visible = index.length > 0;
    },
  };
}
