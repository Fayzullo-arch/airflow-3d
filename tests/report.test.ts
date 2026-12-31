import { describe, expect, it } from 'vitest';
import maps from '../config/colormaps.json';
import { CONTRACT_VERSION, type Vec2 } from '../src/contracts';
import { reportCsv } from '../src/project/io';
import { createStore } from '../src/project/store';
import { autoRange, lutIndex, lutOf, quantile } from '../src/render/colormaps';

describe('stage 5: layers, scale, report', () => {
  it('contract version 4+: scale, voxels and display mode', () => {
    expect(CONTRACT_VERSION).toBeGreaterThanOrEqual(4);
    const { bridge } = createStore();
    expect(bridge.getState().scale.temperature.auto).toBe(true);
    bridge.actions.setShowVoxels(true);
    expect(bridge.getState().settings.showVoxels).toBe(true);
    bridge.actions.setDisplay({ scalar: 'iso', isoTempC: 17.5 });
    expect(bridge.getState().display).toEqual({ scalar: 'iso', flow: 'arrows', isoTempC: 17.5, isoPm25: -1, isoHot: true, isoCold: true, deposit: 'off', depositSpan: 'now', depositHot: true, comfort: false, air: false });
  });

  it('dust isosurface: the automatic threshold is the dustiest 10 %, the range is not stretched', () => {
    const values = Float32Array.from({ length: 100 }, (_, i) => 25 + i * 0.02);
    expect(quantile(values.slice(), 100, 0.9)).toBeCloseTo(26.8, 5);
    const [min, max] = autoRange(values.slice(), 100, 'dust', 0.1);
    expect(max - min).toBeLessThan(2.5);
    expect(autoRange(values.slice(), 100, 'dust')[1] - autoRange(values.slice(), 100, 'dust')[0]).toBeCloseTo(10, 5);
  });

  it('the temperature and dust layers are never on together, arrows are independent', () => {
    const { bridge } = createStore();
    bridge.actions.setLayer('velocity', true);
    bridge.actions.setLayer('dust', true);
    expect(bridge.getState().layers).toEqual({ temperature: false, velocity: true, dust: true });
    bridge.actions.setLayer('temperature', true);
    expect(bridge.getState().layers).toEqual({ temperature: true, velocity: true, dust: false });
  });

  it('scale: a manual limit is corrected, in automatic mode the engine writes it', () => {
    const store = createStore(), { bridge } = store;
    store.setScaleRange('temperature', 12.5, 24);
    expect(bridge.getState().scale.temperature).toEqual({ auto: true, min: 12.5, max: 24 });
    bridge.actions.setScale('temperature', { auto: false, min: 30, max: 20 });
    expect(bridge.getState().scale.temperature).toEqual({ auto: false, min: 30, max: 31 });
    store.setScaleRange('temperature', 0, 1);
    expect(bridge.getState().scale.temperature.min).toBe(30);
  });

  it('probe: the screen point goes to the engine, null clears it', () => {
    const seen: Vec2[] = [];
    const store = createStore({ onProbe: (screen) => seen.push(screen) });
    store.bridge.actions.probeAt([10, 20]);
    expect(seen).toEqual([[10, 20]]);
    store.setProbe({ screen: [10, 20], tempC: 21, speed: 0.1, pm25: 12 });
    store.bridge.actions.probeAt(null);
    expect(store.bridge.getState().probe).toBeNull();
  });

  it('CSV: disclaimer, statistics and time series', () => {
    const store = createStore({ historyMax: 600 });
    store.setStats({ state: 'running', step: 100, simTimeS: 12, meanTempC: 19.5, meanPm25: 30.25, ach: 0.6 }, true);
    store.setStats({ step: 200, simTimeS: 24, meanTempC: 19.25, meanPm25: 31 }, true);
    const lines = reportCsv(store.bridge.getState()).replace('﻿', '').trim().split('\r\n');
    expect(lines[1]).toContain('dastlabki baholash, rasmiy loyiha o‘rnini bosmaydi');
    expect(lines).toContain('Havo almashinuvi (ACH);0,60;1/soat');
    expect(lines.slice(-2)).toEqual(['12,0;19,50;30,25', '24,0;19,25;31,00']);
    expect(lines.every((line) => line.split(';').length <= 3)).toBe(true);
  });

  it('color scale: its ends match the colors in config', () => {
    const lut = lutOf('temperature'), hex = (o: number) => `#${[0, 1, 2].map((c) => lut[o + c].toString(16).padStart(2, '0')).join('')}`;
    expect(hex(lutIndex(-100, 0, 1))).toBe(maps.temperature[0]);
    expect(hex(lutIndex(100, 0, 1))).toBe(maps.temperature[maps.temperature.length - 1]);
    expect(lutIndex(0.5, 0, 1)).toBe(3 * 128);
  });
});
