import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture, type DataTexture } from 'three/webgpu';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import editor from '../../../config/editor.json';

export interface PictureOptions { srgb?: boolean; repeat?: boolean; mips?: boolean; flip?: boolean }
export interface Picture { texture: Texture; ready: Promise<boolean> }
const url = (path: string): string => `${import.meta.env.BASE_URL}assets/${path}`, cache = new Map<string, Picture>();
let drawn: (() => void) | null = null;
export const onPicture = (done: () => void): void => { drawn = done; };

// The picture is decoded asynchronously (createImageBitmap): the main thread does not stop; it is attached to the material only when loaded (ready)
export function picture(path: string, { srgb = false, repeat = false, mips = true, flip = false }: PictureOptions = {}): Picture {
  const held = cache.get(path);
  if (held) return held;
  const texture = new Texture();
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  texture.generateMipmaps = mips;
  texture.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter;
  texture.anisotropy = mips ? editor.look.anisotropy : 1;
  texture.flipY = flip;
  const ready = fetch(url(path)).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(path)))).then((blob) => createImageBitmap(blob, { colorSpaceConversion: 'none' })).then((bitmap) => {
    texture.image = bitmap;
    texture.needsUpdate = true;
    drawn?.();
    return true;
  }).catch((error: unknown) => { console.warn('picture not loaded', path, error); cache.delete(path); return false; });
  const made = { texture, ready };
  cache.set(path, made);
  return made;
}

export function forget(path: string): void {
  const held = cache.get(path);
  cache.delete(path);
  void held?.ready.then(() => { held.texture.dispose(); (held.texture.image as ImageBitmap | undefined)?.close?.(); });
}

export const hdr = (path: string): Promise<DataTexture> => new HDRLoader().loadAsync(url(path));
export const bytes = (path: string): Promise<ArrayBuffer> => fetch(url(path)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(path))));
