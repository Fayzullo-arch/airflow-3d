import { specularColor, specularF90, vec3 } from 'three/tsl';
import { CanvasTexture, Color, DoubleSide, MeshStandardMaterial, MeshStandardNodeMaterial, RepeatWrapping, SRGBColorSpace, Vector2, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { FloorKind, Room } from '../../contracts';
import { picture } from '../outdoor/assets';
import { mirrorOn, reflection } from '../post/mirror';

export type Ctx = CanvasRenderingContext2D;
export type Rnd = () => number;
export interface Baked { map: CanvasTexture; normalMap: CanvasTexture }
export type Paint = (c: Ctx, h: Ctx, rnd: Rnd, w: number, hh: number) => void;
const look = editor.look, pbr = look.pbr, kept = new Map<string, Material>();

export function seeded(seed: number): Rnd {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function context(w: number, h: number, fill: string): Ctx {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas 2d is not available');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, w, h);
  return ctx;
}

function normalFrom(h: Ctx, strength: number): HTMLCanvasElement {
  const { width: w, height: hh } = h.canvas, src = h.getImageData(0, 0, w, hh).data, out = new ImageData(w, hh), d = out.data;
  const at = (x: number, y: number) => src[4 * (((y + hh) % hh) * w + ((x + w) % w))];
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const nx = (-(at(x + 1, y) - at(x - 1, y)) * strength) / 255, ny = ((at(x, y + 1) - at(x, y - 1)) * strength) / 255;
    const len = Math.hypot(nx, ny, 1), i = 4 * (y * w + x);
    d.set([128 + (127 * nx) / len, 128 + (127 * ny) / len, 128 + 127 / len, 255], i);
  }
  const ctx = context(w, hh, '#8080ff');
  ctx.putImageData(out, 0, 0);
  return ctx.canvas;
}

export function bake(w: number, h: number, seed: number, base: string, paint: Paint, strength: number): Baked {
  const color = context(w, h, base), height = context(w, h, '#808080');
  paint(color, height, seeded(seed), w, h);
  const map = new CanvasTexture(color.canvas), normalMap = new CanvasTexture(normalFrom(height, strength));
  map.colorSpace = SRGBColorSpace;
  for (const t of [map, normalMap]) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = look.anisotropy;
  }
  return { map, normalMap };
}

export function speckle(c: Ctx, rnd: Rnd, w: number, h: number, count: number, alpha: number, size = 2): void {
  for (let i = 0; i < count; i++) {
    c.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${(rnd() * alpha).toFixed(3)})`;
    c.fillRect(rnd() * w, rnd() * h, 0.6 + rnd() * size, 0.6 + rnd() * size);
  }
}

export function clouds(c: Ctx, rnd: Rnd, w: number, h: number, count: number, radius: number, rgb: string[], alpha: number): void {
  for (let i = 0; i < count; i++) {
    const x = rnd() * w, y = rnd() * h, r = radius * (0.4 + rnd()), col = rgb[Math.floor(rnd() * rgb.length)], a = (alpha * rnd()).toFixed(3);
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      if (x + ox + r < 0 || x + ox - r > w || y + oy + r < 0 || y + oy - r > h) continue;
      const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, `rgba(${col},${a})`);
      g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g;
      c.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
    }
  }
}

// Materials are created once and kept (userData.keep): shaders are not recompiled when the scene is rebuilt
export function keep<T extends Material>(key: string, make: () => T): T {
  let made = kept.get(key) as T | undefined;
  if (!made) { kept.set(key, (made = make())); made.userData.keep = true; }
  return made;
}

// A floor that draws its own reflection: the specular of lights and surroundings is not added, otherwise the reflection would count twice
class Polished extends MeshStandardNodeMaterial {
  setupSpecular(): void { specularColor.assign(vec3(0)); specularF90.assign(0); }
}

type Surface = keyof typeof pbr.surfaces;
// arm texture: R = AO, G = roughness, B = metalness; UV in meters, tile = how many meters the picture covers
function scanned(name: Surface, shiny = false): MeshStandardNodeMaterial {
  const c = pbr.surfaces[name], [map, normalMap, arm] = (['map', 'nor', 'arm'] as const).map((kind) => picture(`tex/${name}-${kind}.webp`, { srgb: kind === 'map', repeat: true, flip: true }).texture);
  for (const t of [map, normalMap, arm]) t.repeat.set(1 / c.tileM, 1 / c.tileM);
  const material = new (shiny ? Polished : MeshStandardNodeMaterial)({ map, normalMap, normalScale: new Vector2(c.bump, c.bump), roughnessMap: arm, roughness: c.rough, aoMap: arm });
  if (shiny) material.emissiveNode = reflection(c.gloss) as typeof material.emissiveNode;
  return material;
}

export const wallMaterial = (kind: Room['wallMaterial']): Material => keep(`wall ${kind}`, () => scanned(kind));

export function floorMaterial(kind: FloorKind | undefined): Material {
  if (!kind || kind === 'plain') return keep('plain', () => new MeshStandardMaterial({ color: new Color(editor.floor.plainColor), roughness: look.roughness.plain, side: DoubleSide }));
  const shiny = mirrorOn();
  return keep(`floor ${kind} ${shiny}`, () => { const material = scanned(kind === 'concrete' ? 'polished' : kind, shiny); material.side = DoubleSide; return material; });
}

export const ceilingMaterial = (color: string): Material => keep(`ceiling ${color}`, () => new MeshStandardMaterial({ color: new Color(color), roughness: look.roughness.ceiling, side: DoubleSide }));
