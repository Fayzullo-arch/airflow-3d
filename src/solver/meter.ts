import physics from '../../config/physics.json';
import type { CardLoad } from '../contracts';

const cfg = physics.run.card, MB = 1024 * 1024;
const TEXEL: [RegExp, number][] = [[/^rgba32/, 16], [/^(rgba16|rg32|depth32float-stencil8)/, 8], [/^(rg8|r16|depth16)/, 2], [/^(r8|stencil8)/, 1]];
type Sized = Pick<GPUTexture, 'width' | 'height' | 'depthOrArrayLayers' | 'mipLevelCount' | 'sampleCount' | 'format' | 'dimension'>;
const meters = new WeakMap<GPUDevice, { bytes: number }>();

export function textureBytes(t: Sized): number {
  const texel = TEXEL.find(([pattern]) => pattern.test(t.format))?.[1] ?? 4;
  let texels = 0;
  for (let k = 0; k < t.mipLevelCount; k++) texels += Math.max(1, t.width >> k) * Math.max(1, t.height >> k) * (t.dimension === '3d' ? Math.max(1, t.depthOrArrayLayers >> k) : t.depthOrArrayLayers);
  return texels * texel * t.sampleCount;
}

export function trackMemory(device: GPUDevice): void {
  const meter = { bytes: 0 };
  const freed = new FinalizationRegistry<number>((bytes) => { meter.bytes -= bytes; });
  const track = <T extends GPUBuffer | GPUTexture>(made: T, bytes: number): T => {
    const destroy = made.destroy.bind(made), token = {};
    let live = true;
    meter.bytes += bytes;
    freed.register(made, bytes, token);
    made.destroy = () => {
      if (live) { live = false; meter.bytes -= bytes; freed.unregister(token); }
      return destroy();
    };
    return made;
  };
  const buffer = device.createBuffer.bind(device), texture = device.createTexture.bind(device);
  device.createBuffer = (d) => track(buffer(d), d.size);
  device.createTexture = (d) => { const made = texture(d); return track(made, textureBytes(made)); };
  meters.set(device, meter);
}

export const memoryMB = (device: GPUDevice): number => Math.round((meters.get(device)?.bytes ?? 0) / MB);

export function watchCard(apply: (card: CardLoad | undefined) => void): void {
  let load = NaN, fails = 0;
  const poll = async () => {
    if (!document.hidden) {
      try {
        const reply = await fetch(cfg.route, { cache: 'no-store' }), raw = reply.ok ? ((await reply.json()) as CardLoad) : null;
        if (!raw || !(raw.totalMB > 0)) throw new Error('gpu');
        load = Number.isFinite(load) ? load + (raw.loadPct - load) * cfg.smooth : raw.loadPct;
        fails = 0;
        apply({ loadPct: Math.round(load), usedMB: raw.usedMB, totalMB: raw.totalMB });
      } catch {
        if (++fails >= cfg.maxFails) return apply(undefined);
      }
    }
    setTimeout(() => void poll(), cfg.pollMs);
  };
  void poll();
}
