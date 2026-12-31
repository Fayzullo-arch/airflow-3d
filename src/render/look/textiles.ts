import { materialColor, materialReference, normalGeometry, normalMap, positionGeometry, texture, uniform, vec2, wgslFn, type uv } from 'three/tsl';
import { Color, MeshPhysicalNodeMaterial, MeshStandardMaterial, MeshStandardNodeMaterial, Vector2, Vector3, type Box3, type Material, type Mesh } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { picture } from '../outdoor/assets';
import { bake, clouds, keep, speckle, type Baked, type Ctx, type Rnd } from './surfaces';

export type RugStyle = 'persian' | 'modern';
const bump = editor.look.bump, pbr = editor.look.pbr, size = new Vector3(), cache = new Map<string, Baked>();
const RUG = { field: '#8e2a2e', border: '#1f2e4a', gold: '#d2a556', cream: '#efe4cc' };

function once(key: string, make: () => Baked): Baked {
  let baked = cache.get(key);
  if (!baked) cache.set(key, (baked = make()));
  return baked;
}

export const matte = (color: number | string, roughness = 0.7, metalness = 0): Material => new MeshStandardMaterial({ color: new Color(color), roughness, metalness });

// Box projection: UVs come from the size of the object (m), the picture is not stretched; with turn = 1 the wood grain lies along the horizontal axis of the face
const boxUv = wgslFn(`fn boxUv(p: vec3f, n: vec3f, long: vec3f) -> vec2f {
  let a = abs(n);
  if (a.x >= a.y && a.x >= a.z) { return select(vec2f(p.z, p.y), vec2f(p.y, p.z), long.z > 0.5); }
  if (a.y >= a.z) { return select(vec2f(p.x, p.z), vec2f(p.z, p.x), long.x > 0.5); }
  return select(vec2f(p.x, p.y), vec2f(p.y, p.x), long.x > 0.5);
}`);
const axis = new Vector3(0, 1, 0), longest = uniform(axis).onObjectUpdate((frame) => {
  const { geometry } = frame.object as Mesh;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const s = (geometry.boundingBox as Box3).getSize(size), top = Math.max(s.x, s.y, s.z);
  return axis.set(s.x === top ? 1 : 0, s.x !== top && s.y === top ? 1 : 0, s.x !== top && s.y !== top ? 1 : 0);
});

// A colorless texture (mean 0.75) is tinted by material.color; the nodes are shared by all colors of one kind: the shader is compiled once
function dyeNodes(name: keyof typeof pbr.dyed) {
  const c = pbr.dyed[name], [map, nor, arm] = (['map', 'nor', 'arm'] as const).map((kind) => picture(`tex/${name}-${kind}.webp`, { srgb: kind === 'map', repeat: true, flip: true }).texture), at = (boxUv({ p: positionGeometry, n: normalGeometry, long: longest }) as unknown as ReturnType<typeof uv>).div(c.tileM);
  return {
    color: texture(map, at).rgb.mul(1 / 0.75).mul(materialColor),
    rough: texture(arm, at).g.mul(materialReference('roughness', 'float')),
    normal: normalMap(texture(nor, at), vec2(c.bump, c.bump)) as unknown as MeshStandardNodeMaterial['normalNode'],
  };
}
const dyes = new Map<string, ReturnType<typeof dyeNodes>>();
function dyed<T extends MeshStandardNodeMaterial>(material: T, name: keyof typeof pbr.dyed, color: string, rough = 1): T {
  const nodes = dyes.get(name) ?? dyeNodes(name);
  dyes.set(name, nodes);
  material.color = new Color(color);
  material.roughness = pbr.dyed[name].rough * rough;
  [material.colorNode, material.roughnessNode, material.normalNode] = [nodes.color, nodes.rough, nodes.normal];
  return material;
}

export const leather = (color: string): Material => keep(`leather ${color}`, () => dyed(new MeshStandardNodeMaterial(), 'leather', color));
export const wood = (color: string, roughness = 0.5): Material => keep(`wood ${color} ${roughness}`, () => dyed(new MeshStandardNodeMaterial(), 'oak', color, roughness / 0.5));
export const fabric = (color: string): Material => keep(`fabric ${color}`, () => {
  const material = dyed(new MeshPhysicalNodeMaterial({ sheen: 0.6, sheenRoughness: 0.7 }), 'fabric', color);
  material.sheenColor = new Color(color).offsetHSL(0, 0, 0.25);
  return material;
});

function diamond(c: Ctx, x: number, y: number, rx: number, ry: number): void {
  c.beginPath();
  c.moveTo(x, y - ry); c.lineTo(x + rx, y); c.lineTo(x, y + ry); c.lineTo(x - rx, y);
  c.closePath();
  c.fill();
}

function persian(c: Ctx, W: number, H: number): void {
  const b = Math.min(W, H) * 0.12, fill = (col: string, x: number, y: number, w: number, h: number) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  fill(RUG.border, 0, 0, W, H);
  fill(RUG.gold, b * 0.25, b * 0.25, W - b * 0.5, H - b * 0.5);
  fill(RUG.border, b * 0.32, b * 0.32, W - b * 0.64, H - b * 0.64);
  fill(RUG.cream, b, b, W - 2 * b, H - 2 * b);
  fill(RUG.field, b * 1.12, b * 1.12, W - 2.24 * b, H - 2.24 * b);
  c.fillStyle = RUG.gold;
  for (let x = b * 0.6; x < W - b * 0.4; x += b * 0.55) for (const y of [b * 0.62, H - b * 0.62]) diamond(c, x, y, b * 0.14, b * 0.14);
  for (let y = b * 1.2; y < H - b * 0.8; y += b * 0.55) for (const x of [b * 0.62, W - b * 0.62]) diamond(c, x, y, b * 0.14, b * 0.14);
  c.fillStyle = 'rgba(210,165,86,0.35)';
  for (let x = b * 1.6; x < W - b * 1.3; x += b * 0.7) for (let y = b * 1.6; y < H - b * 1.3; y += b * 0.7) diamond(c, x, y, b * 0.08, b * 0.08);
  const cx = W / 2, cy = H / 2, rx = (W - 2 * b) * 0.28, ry = (H - 2 * b) * 0.28;
  ([[RUG.border, 1], [RUG.gold, 0.8], [RUG.cream, 0.62], [RUG.field, 0.45], [RUG.border, 0.18]] as const).forEach(([col, k]) => { c.fillStyle = col; diamond(c, cx, cy, rx * k, ry * k); });
  c.fillStyle = RUG.border;
  for (const [x, y] of [[b, b], [W - b, b], [b, H - b], [W - b, H - b]]) diamond(c, x, y, rx * 0.35, ry * 0.35);
}

function modern(c: Ctx, rnd: Rnd, W: number, H: number): void {
  clouds(c, rnd, W, H, 50, W * 0.2, ['70,68,64', '200,197,190'], 0.25);
  for (let i = 0; i < (W * H) / 180; i++) {
    c.fillStyle = `rgba(${rnd() < 0.55 ? '205,202,194' : '88,86,81'},${(0.12 + rnd() * 0.35).toFixed(2)})`;
    c.fillRect(rnd() * W, rnd() * H, W * (0.03 + rnd() * 0.3), 1 + rnd() * 3);
  }
  const edge = Math.min(W, H) * 0.025;
  c.strokeStyle = 'rgba(70,68,64,0.6)';
  c.lineWidth = edge;
  c.strokeRect(edge / 2, edge / 2, W - edge, H - edge);
}

export function rug(style: RugStyle, w: number, d: number): Material {
  const W = 512, H = Math.max(128, Math.min(2048, Math.round((W * d) / w)));
  const base = style === 'modern' ? '#8f8d87' : RUG.border;
  const baked = once(`rug${style}${(w / d).toFixed(1)}`, () => bake(W, H, 3, base, (c, h, rnd) => {
    if (style === 'modern') modern(c, rnd, W, H);
    else persian(c, W, H);
    speckle(c, rnd, W, H, (W * H) / 5, 0.12, 1.5);
    speckle(h, rnd, W, H, (W * H) / 2, 0.6, 1.5);
  }, bump.rug));
  return new MeshStandardMaterial({ map: baked.map, normalMap: baked.normalMap, normalScale: new Vector2(0.8, 0.8), roughness: 1 });
}
