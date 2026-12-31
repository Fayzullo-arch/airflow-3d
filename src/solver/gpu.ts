import physics from '../../config/physics.json';
import type { Notice } from '../contracts';
import { trackMemory } from './meter';

export const WANTED_LIMITS = [
  'maxBufferSize',
  'maxStorageBufferBindingSize',
  'maxStorageBuffersPerShaderStage',
  'maxComputeWorkgroupStorageSize',
  'maxComputeInvocationsPerWorkgroup',
] as const;
export type LimitName = (typeof WANTED_LIMITS)[number];
export type AdapterLike = Pick<GPUAdapter, 'info' | 'features' | 'limits'>;

export interface AdapterReport {
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  nvidia: boolean;
  f16: boolean;
  limits: Record<LimitName, number>;
}

export type GpuInit =
  | { ok: true; adapter: GPUAdapter; device: GPUDevice; report: AdapterReport; notices: Notice[] }
  | { ok: false; notices: Notice[] };

export function isNvidia(vendor: string, description = ''): boolean {
  return /nvidia/i.test(vendor) || /nvidia|geforce/i.test(description);
}

export function pickLimits(adapter: AdapterLike): Record<LimitName, number> {
  const out = {} as Record<LimitName, number>;
  for (const name of WANTED_LIMITS) out[name] = adapter.limits[name];
  return out;
}

export function describeAdapter(adapter: AdapterLike): AdapterReport {
  const { vendor, architecture, device, description } = adapter.info;
  return {
    vendor,
    architecture,
    device,
    description,
    nvidia: isNvidia(vendor, description),
    f16: adapter.features.has('shader-f16'),
    limits: pickLimits(adapter),
  };
}

export function adapterNotices(report: AdapterReport): Notice[] {
  if (report.nvidia) return [];
  return [{ code: 'gpuNotDiscrete', level: 'warn', params: { vendor: report.vendor || report.description || '?', exe: /\bEdg\//.test(globalThis.navigator?.userAgent ?? '') ? 'msedge.exe' : 'chrome.exe' } }];
}

export async function requestAdapter(power: GPUPowerPreference): Promise<GPUAdapter | null> {
  if (typeof navigator === 'undefined' || !navigator.gpu) return null;
  return navigator.gpu.requestAdapter({ powerPreference: power });
}

async function openDevice(power: GPUPowerPreference): Promise<{ adapter: GPUAdapter; device: GPUDevice; report: AdapterReport } | null> {
  const adapter = await requestAdapter(power);
  if (!adapter) return null;
  const report = describeAdapter(adapter);
  try {
    const device = await adapter.requestDevice({ requiredLimits: report.limits, requiredFeatures: report.f16 ? ['shader-f16'] : [] });
    trackMemory(device);
    return { adapter, device, report };
  } catch {
    return null;
  }
}

export async function initGpu(power: GPUPowerPreference = 'high-performance'): Promise<GpuInit> {
  const { tries, ms } = physics.run.adapterRetry;
  let opened = await openDevice(power);
  for (let k = 1; !opened && k < tries && typeof navigator !== 'undefined' && navigator.gpu; k++) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    opened = await openDevice(power);
  }
  if (!opened) return { ok: false, notices: [{ code: 'webgpuMissing', level: 'error' }] };
  return { ok: true, ...opened, notices: adapterNotices(opened.report) };
}

export function watchDeviceLost(device: GPUDevice, notify: (notice: Notice) => void): void {
  void device.lost.then((info) => {
    notify({ code: 'deviceLost', level: 'error', params: { reason: info.reason ?? 'unknown' } });
  });
}
