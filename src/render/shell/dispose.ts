import type { Material, Mesh, Object3D, Texture, WebGPURenderer } from 'three/webgpu';

type Binding = { isUniformBuffer?: boolean; groupNode?: { shared?: boolean } };
type Drawn = { dispose(): void; onDispose(): void; _bindings: { bindings: Binding[] }[] | null };
type Sampled = Binding & { isSampler?: boolean; texture?: Texture | null; textureNode?: { value: Texture } | null };
type Internals = { backend: { has(o: object): boolean; get(o: object): { buffer?: GPUBuffer }; delete(o: object): void; destroyAttribute(o: object): void }; _objects: { createRenderObject(...args: unknown[]): Drawn }; _bindings: { _init(group: { bindings: Sampled[] }): void } };
const KEEP_ROOTS = 3;
export interface Bin { drop(root: Object3D): void; flush(): void; clear(root: Object3D): void }

// three r180: chizish yozuvi (RenderObject) faqat material o'chirilganda bo'shatiladi, umumiy (keep) material va soya / aks o'tishlarida oqib qoladi: ob'ekt bo'yicha ro'yxat yuritiladi.
// Eski sahna yangisi chizilgandan keyin (flush) bo'shatiladi: umumiy shaderlar qayta kompilyatsiya qilinmaydi. renderer.init() dan keyin chaqiriladi
export function createBin(renderer: WebGPURenderer): Bin {
  const { backend, _objects: list, _bindings: links } = renderer as unknown as Internals, make = list.createRenderObject.bind(list), drawn = new WeakMap<object, Set<Drawn>>(), waiting: Object3D[] = [];
  list.createRenderObject = (...args) => {
    const made = make(...args), object = args[3] as object, all = drawn.get(object) ?? new Set<Drawn>(), free = made.onDispose;
    drawn.set(object, all.add(made));
    made.onDispose = () => {
      all.delete(made);
      // shu ob'ektning o'z uniform buferlari (D3D12 da har biri kamida 64 KB); guruhi umumiy bo'lganlariga tegilmaydi
      const own = (made._bindings ?? []).flatMap((group) => group.bindings).filter((b) => b.isUniformBuffer && b.groupNode?.shared !== true && backend.has(b));
      free();
      for (const b of own) { backend.get(b).buffer?.destroy(); backend.delete(b); }
    };
    return made;
  };
  // Bir xil materiallar umumiy shablondan nusxa oladi; shablonning birinchi rasmi o'chirilgan bo'lsa nusxada rasm null bo'lib, har kadr xato bilan to'xtaydi (qora ekran): o'z rasmi qaytariladi
  const init = links._init.bind(links);
  links._init = (group) => {
    for (const b of group.bindings) if (b.isSampler && !b.texture && b.textureNode) b.texture = b.textureNode.value;
    init(group);
  };
  const clear = (root: Object3D) => root.traverse((node) => {
    const mesh = node as Mesh, material = mesh.material as Material | Material[] | undefined;
    mesh.geometry?.dispose();
    // geometriya avval soyada chizilsa, dispose() faqat position buferini bo'shatadi; qolgan atributlar shu yerda
    for (const attribute of Object.values(mesh.geometry?.attributes ?? {})) if (backend.has(attribute)) backend.destroyAttribute(attribute);
    for (const one of [...(drawn.get(node) ?? [])]) one.dispose();
    (Array.isArray(material) ? material : material ? [material] : []).forEach((m) => { if (!m.userData.keep) m.dispose(); });
  });
  return {
    clear,
    drop(root) { root.removeFromParent(); waiting.push(root); while (waiting.length > KEEP_ROOTS) clear(waiting.shift() as Object3D); },
    flush() { while (waiting.length) clear(waiting.shift() as Object3D); },
  };
}
