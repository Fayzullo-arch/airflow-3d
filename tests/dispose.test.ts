import { Texture, type Object3D, type WebGPURenderer } from 'three/webgpu';
import { texture } from 'three/tsl';
import { NodeSampledTexture } from 'three/src/renderers/common/nodes/NodeSampledTexture.js';
import { describe, expect, it } from 'vitest';
import { createBin } from '../src/render/shell/dispose';

function fake() {
  const gone: string[] = [], seen: unknown[] = [], links = { _init: (group: { bindings: { texture?: unknown }[] }) => { seen.push(...group.bindings.map((b) => b.texture)); } }, data = new Map<object, { buffer?: { destroy(): void } }>();
  const buffer = (name: string) => { const b = { isUniformBuffer: true, groupNode: { shared: name === 'umumiy' } }; data.set(b, { buffer: { destroy: () => gone.push(name) } }); return b; };
  const list = { createRenderObject: (...args: unknown[]) => { const made = { _bindings: [{ bindings: [buffer(`${(args[3] as { name: string }).name} uniform`)] }, { bindings: [buffer('umumiy')] }], onDispose: () => { gone.push(`${(args[3] as { name: string }).name} yozuv`); }, dispose() { made.onDispose(); } }; return made; } };
  const renderer = { backend: { has: (o: object) => data.has(o), get: (o: object) => data.get(o) ?? {}, delete: (o: object) => data.delete(o), destroyAttribute: () => undefined }, _objects: list, _bindings: links };
  const node = (name: string) => { const o = { name, material: { userData: { keep: true }, dispose: () => gone.push('material') }, removeFromParent: () => undefined, traverse: (f: (o: object) => void) => f(o) }; return o as unknown as Object3D; };
  return { gone, seen, links, list, node, bin: createBin(renderer as unknown as WebGPURenderer) };
}

describe('GPU xotirasini bo‘shatish', () => {
  it('umumiy materialli eski ob‘ekt yozuvi va uniform buferi bo‘shaydi, umumiy bufer va material qoladi', () => {
    const { gone, list, node, bin } = fake(), a = node('a');
    list.createRenderObject(0, 0, 0, a);
    list.createRenderObject(0, 0, 0, a);
    bin.drop(a);
    expect(gone).toEqual([]);
    bin.flush();
    expect(gone.filter((x) => x === 'a yozuv')).toHaveLength(2);
    expect(gone.filter((x) => x === 'a uniform')).toHaveLength(2);
    expect(gone).not.toContain('umumiy');
    expect(gone).not.toContain('material');
    bin.flush();
    expect(gone).toHaveLength(4);
  });

  it('umumiy shablonning birinchi rasmi o‘chirilsa ham yangi yozuv o‘z rasmi bilan chiziladi (o‘pka tugmasidagi qora ekran)', () => {
    const { seen, links } = fake(), first = new Texture(), second = new Texture(), node = texture(first), shared = new NodeSampledTexture('map', node as never, null as never);
    first.dispose();
    node.value = second;
    const copy = shared.clone() as unknown as { texture: Texture | null };
    expect(copy.texture).toBeNull();
    links._init({ bindings: [copy] });
    expect(seen).toEqual([second]);
  });

  it('kadr chizilmasa ham eng ko‘pi bilan 3 ta eski sahna kutib turadi', () => {
    const { gone, list, node, bin } = fake();
    for (const name of ['a', 'b', 'c', 'd', 'e']) { const o = node(name); list.createRenderObject(0, 0, 0, o); bin.drop(o); }
    expect(gone.filter((x) => x.endsWith('yozuv'))).toEqual(['a yozuv', 'b yozuv']);
  });
});
