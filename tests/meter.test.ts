import { describe, expect, it } from 'vitest';
import { parseGpuLine } from '../scripts/gpu-plugin.mjs';
import { memoryMB, textureBytes, trackMemory } from '../src/solver/meter';

const MB = 1024 * 1024;
const texture = (format: GPUTextureFormat, width: number, height: number, mipLevelCount = 1, sampleCount = 1) => ({ format, width, height, mipLevelCount, sampleCount, depthOrArrayLayers: 1, dimension: '2d' as const });

describe('GPU xotirasi va yuklamasi', () => {
  it('tekstura hajmi: format, mip va namunalar', () => {
    expect(textureBytes(texture('rgba8unorm', 2048, 2048))).toBe(16 * MB);
    expect(textureBytes(texture('rgba16float', 100, 10, 1, 4))).toBe(100 * 10 * 8 * 4);
    expect(textureBytes(texture('r8unorm', 4, 4, 3))).toBe(16 + 4 + 1);
  });
  it('ajratilgan va bo‘shatilgan xotira sanaladi, ikki marta bo‘shatish bir marta hisoblanadi', () => {
    const device = { createBuffer: (d: GPUBufferDescriptor) => ({ size: d.size, destroy: () => undefined }), createTexture: () => ({ ...texture('rgba8unorm', 1024, 1024), destroy: () => undefined }) } as unknown as GPUDevice;
    trackMemory(device);
    const a = device.createBuffer({ size: 10 * MB, usage: 0 });
    device.createTexture({ size: [1024, 1024], format: 'rgba8unorm', usage: 0 });
    expect(memoryMB(device)).toBe(14);
    a.destroy();
    a.destroy();
    expect(memoryMB(device)).toBe(4);
  });
  it('nvidia-smi satri', () => {
    expect(parseGpuLine('34, 531, 8192')).toEqual({ loadPct: 34, usedMB: 531, totalMB: 8192 });
    expect([parseGpuLine('[N/A], 531, 8192'), parseGpuLine(''), parseGpuLine('1, 2')]).toEqual([null, null, null]);
  });
});
