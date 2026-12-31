import type { Material, Mesh, Object3D } from 'three/webgpu';
import { CASTER_LAYER } from '../look/lighting';

// Copy of walls, ceiling, frame and door: not seen by the camera, seen by the sun shadow and the floor reflection; transparent glass does not block the light
export function casterOf(source: Object3D): Object3D {
  const copy = source.clone();
  copy.traverse((node) => {
    node.layers.set(CASTER_LAYER);
    const material = (node as Mesh).material as Material | undefined;
    if (material) node.castShadow = !material.transparent;
    node.receiveShadow = true;
  });
  return copy;
}
