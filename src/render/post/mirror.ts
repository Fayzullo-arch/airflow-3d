import { float, normalView, positionViewDirection, reflector, vec3 } from 'three/tsl';
import type { Camera, Node, Object3D } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { CASTER_LAYER } from '../look/lighting';

const cfg = editor.look.effects.mirror;
type Base = { getVirtualCamera(camera: Camera): Camera; updateBefore(frame: unknown): unknown };
let on = true, made: ReturnType<typeof reflector> | null = null, group: Object3D | null = null;
export const mirrorOn = (): boolean => on;
export const setMirror = (next: boolean): void => { on = next; };

// Floor reflection: the scene is drawn at a lower resolution from a camera mirrored in the plane y = 0; hidden walls and the ceiling are visible too, field layers are not reflected
function mirror(): ReturnType<typeof reflector> {
  if (made) return made;
  made = reflector({ resolutionScale: cfg.scale, generateMipmaps: true, bounces: false });
  made.target.rotateX(-Math.PI / 2);
  made.target.updateMatrixWorld();
  const base = made.reflector as unknown as Base, run = base.updateBefore.bind(base);
  base.updateBefore = (frame) => {
    const hidden = (group?.children ?? []).filter((o) => o.visible && !o.userData.mirror && !(o as Object3D & { isLight?: boolean }).isLight);
    for (const o of hidden) o.visible = false;
    const out = run(frame);
    for (const o of hidden) o.visible = true;
    return out;
  };
  return made;
}
export function attachMirror(camera: Camera, overlay: Object3D): void {
  group = overlay;
  (mirror().reflector as unknown as Base).getVirtualCamera(camera).layers.enable(CASTER_LAYER);
}

// Fresnel (Schlick): F = f0 + (1 - f0)(1 - cos)^5; on a rough surface the reflection is blurred and weak
export function reflection(roughness: number): Node {
  const cos = normalView.dot(positionViewDirection).clamp(0, 1), fresnel = float(cfg.f0).add(cos.oneMinus().pow(5).mul(1 - cfg.f0));
  return vec3((mirror().blur(float(roughness * cfg.blur)) as unknown as ReturnType<typeof reflector>).rgb).mul(fresnel).mul(cfg.gain * (1 - roughness) ** 1.5 * 2) as unknown as Node;
}
