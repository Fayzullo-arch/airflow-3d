import type { Material, Mesh, Object3D } from 'three/webgpu';
import { CASTER_LAYER } from '../look/lighting';

// Devor, shift, rom va eshik nusxasi: kamera ko'rmaydi, quyosh soyasi va pol aksi ko'radi; shaffof oyna nurni to'smaydi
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
