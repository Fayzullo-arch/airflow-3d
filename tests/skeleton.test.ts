import { describe, expect, it } from 'vitest';
import { catalog } from '../src/catalog';
import { createMockBridge } from '../src/dev/mockBridge';
import { spanText, t } from '../src/i18n';
import { uz } from '../src/i18n/uz';
import { adapterNotices, describeAdapter, initGpu, isNvidia, WANTED_LIMITS, type AdapterLike } from '../src/solver/gpu';

function fakeAdapter(vendor: string, description: string, features: string[] = []): AdapterLike {
  const limits = Object.fromEntries(WANTED_LIMITS.map((name, i) => [name, 1000 + i]));
  return { info: { vendor, architecture: 'x', device: 'd', description }, features: new Set(features), limits } as unknown as AdapterLike;
}

describe('i18n', () => {
  it('no notice key is empty', () => {
    const keys = Object.keys(uz).filter((key) => key.startsWith('notice.'));
    expect(keys.length).toBe(28);
    keys.forEach((key) => expect(uz[key].length).toBeGreaterThan(0));
  });
  it('fills in parameters and returns an unknown key as it is', () => {
    expect(t('notice.gpuNotDiscrete', { vendor: 'intel' })).toContain('intel');
    expect(t('yoq.kalit')).toBe('yoq.kalit');
  });
  it('every name key of the catalog is in the dictionary', () => {
    catalog.forEach((item) => expect(uz[item.nameKey], item.nameKey).toBeTruthy());
  });
  it('clock text: the two largest units', () => {
    expect(spanText(0)).toBe('0 s');
    expect([spanText(42), spanText(125), spanText(3 * 3600 + 59), spanText(2 * 86400 + 5 * 3600), spanText(15 * 86400)]).toEqual(['42 s', '2 daq 5 s', '3 soat 0 daq', '2 kun 5 soat', '2 hafta 1 kun']);
  });
});

describe('gpu', () => {
  it('recognizes an NVIDIA adapter', () => {
    expect(isNvidia('nvidia')).toBe(true);
    expect(isNvidia('', 'NVIDIA GeForce RTX 3070 Laptop GPU')).toBe(true);
    expect(isNvidia('intel', 'Intel(R) UHD Graphics')).toBe(false);
  });
  it('gives gpuNotDiscrete for an iGPU', () => {
    const report = describeAdapter(fakeAdapter('intel', 'Intel(R) UHD Graphics'));
    expect(adapterNotices(report)).toEqual([{ code: 'gpuNotDiscrete', level: 'warn', params: { vendor: 'intel', exe: 'chrome.exe' } }]);
    expect(adapterNotices(describeAdapter(fakeAdapter('nvidia', '')))).toEqual([]);
  });
  it('reads the limits and shader-f16', () => {
    const report = describeAdapter(fakeAdapter('nvidia', '', ['shader-f16']));
    expect(report.f16).toBe(true);
    expect(report.limits.maxBufferSize).toBe(1000);
    expect(Object.keys(report.limits)).toEqual([...WANTED_LIMITS]);
  });
  it('webgpuMissing without WebGPU', async () => {
    const result = await initGpu();
    expect(result.ok).toBe(false);
    expect(result.notices[0].code).toBe('webgpuMissing');
  });
});

describe('mockBridge', () => {
  it('patch notifies subscribers, clearNotice clears it', () => {
    const bridge = createMockBridge();
    let calls = 0;
    const off = bridge.subscribe(() => { calls++; });
    bridge.patch({ notice: { code: 'deviceLost', level: 'error' } });
    expect(bridge.getState().notice?.code).toBe('deviceLost');
    bridge.actions.clearNotice();
    expect(bridge.getState().notice).toBeNull();
    bridge.actions.undo();
    off();
    bridge.patch({ canUndo: true });
    expect(calls).toBe(2);
  });
});
