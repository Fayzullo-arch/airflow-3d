import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import { parseProject, serialize, type FileIo } from '../src/project/io';
import { createStore } from '../src/project/store';

function memory() {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('store', () => {
  it('an invalid change is rejected and gives a message', () => {
    const { bridge } = createStore();
    const before = bridge.getState().project;
    bridge.actions.setShape({ kind: 'rect', w: 10, d: 6 });
    expect(bridge.getState().project).toBe(before);
    expect(bridge.getState().notice?.code).toBe('areaTooLarge');
    bridge.actions.setShape({ kind: 'rect', w: 0.8, d: 1 });
    expect(bridge.getState().notice?.code).toBe('areaTooSmall');
    expect(bridge.getState().canUndo).toBe(false);
  });

  it('undo/redo 50 steps', () => {
    const { bridge } = createStore();
    const a = bridge.actions;
    for (let i = 1; i <= 60; i++) a.setShape({ kind: 'rect', w: 3 + i * 0.01, d: 5 });
    expect(bridge.getState().project.room.shape.w).toBeCloseTo(3.6, 9);
    let steps = 0;
    while (bridge.getState().canUndo) { a.undo(); steps++; }
    expect(steps).toBe(50);
    expect(bridge.getState().project.room.shape.w).toBeCloseTo(3.1, 9);
    while (bridge.getState().canRedo) a.redo();
    expect(bridge.getState().project.room.shape.w).toBeCloseTo(3.6, 9);
    a.undo();
    a.setShape({ kind: 'rect', w: 4.5, d: 5 });
    expect(bridge.getState().canRedo).toBe(false);
  });

  it('dragging is one undo step', () => {
    const store = createStore();
    const a = store.bridge.actions;
    a.addObject('box');
    const id = store.bridge.getState().project.objects[0].id;
    const start = store.bridge.getState().project.objects[0].pos;
    store.beginGesture();
    for (let i = 1; i <= 5; i++) a.updateObject(id, { pos: [start[0] + i * 0.05, 0, start[2]] });
    store.endGesture();
    expect(store.bridge.getState().project.objects[0].pos[0]).toBeCloseTo(start[0] + 0.25, 9);
    a.undo();
    expect(store.bridge.getState().project.objects[0].pos).toEqual(start);
    a.undo();
    expect(store.bridge.getState().project.objects).toEqual([]);
  });

  it('L-shaped room, window, door, radiator, sofa; an opening that no longer fits is removed when the shape changes', () => {
    const { bridge } = createStore();
    const a = bridge.actions;
    a.setShapeKind('L');
    a.addOpening('window');
    a.addOpening('door');
    a.addHeater('radiator', 'radiator-m');
    a.addObject('sofa', 'sofa');
    a.addObject('curtain');
    const p = bridge.getState().project;
    expect([p.room.shape.kind, p.openings.length, p.heaters.length, p.objects.length]).toEqual(['L', 2, 1, 2]);
    expect(bridge.getState().notice).toBeNull();
    expect(bridge.getState().walls.length).toBe(6);
    a.updateOpening(p.openings[0].id, { wall: 5 });
    a.setShapeKind('rect');
    const q = bridge.getState().project;
    expect(q.openings.map((o) => o.id)).toEqual([p.openings[1].id]);
    expect(q.objects.some((o) => o.kind === 'curtain')).toBe(false);
    expect(bridge.getState().notice?.code).toBe('openingsRemoved');
    a.undo();
    expect(bridge.getState().project.openings.length).toBe(2);
    expect(bridge.getState().project.room.shape.kind).toBe('L');
  });

  it('an opening does not leave the wall when the room shrinks (rejected)', () => {
    const { bridge } = createStore();
    const a = bridge.actions;
    a.addOpening('window');
    const id = bridge.getState().project.openings[0].id;
    a.updateOpening(id, { offset: 3.5 });
    expect(bridge.getState().project.openings[0].offset).toBe(3.5);
    a.setShape({ kind: 'rect', w: 4, d: 3 });
    expect(bridge.getState().project.room.shape.d).toBe(5);
    expect(bridge.getState().notice?.code).toBe('openingNoRoom');
    a.updateOpening(id, { offset: 99 });
    expect(bridge.getState().project.openings[0].offset).toBe(3.8);
  });

  it('a radiator snaps to the nearest wall; on a collision it stays where it was', () => {
    const { bridge } = createStore();
    const a = bridge.actions;
    a.addHeater('radiator');
    const id = bridge.getState().project.heaters[0].id;
    a.updateHeater(id, { pos: [3.6, 0.1, 2.5] });
    const h = bridge.getState().project.heaters[0];
    expect([h.pos[0], h.pos[2], h.rotY]).toEqual([3.95, 2.5, 90]);
    a.addObject('box');
    const box = bridge.getState().project.objects[0];
    a.updateObject(box.id, { pos: [3.8, 0, 2.5] });
    expect(bridge.getState().project.objects[0].pos).toEqual(box.pos);
    expect(bridge.getState().notice?.code).toBe('collision');
  });

  it('baseboard heating runs around the whole room except the door; a heated floor spreads over the room', () => {
    const { bridge } = createStore();
    const a = bridge.actions, base = () => bridge.getState().project.heaters.filter((h) => h.catalogId === 'baseboard');
    const sum = (key: 'powerW' | 'len') => base().reduce((s, h) => s + (key === 'len' ? h.size[0] : h.powerW), 0);
    a.addHeater('radiator', 'baseboard');
    expect(base().length).toBe(4);
    expect(sum('len')).toBeCloseTo(18 - 8 * editor.baseboard.depthM, 1);
    expect(sum('powerW')).toBeCloseTo(sum('len') * editor.baseboard.wPerM, -1);
    expect(base().every((h) => h.pos[1] === 0 && h.size[1] === editor.baseboard.heightM)).toBe(true);
    a.addOpening('door');
    expect(base().length).toBe(5);
    expect(sum('len')).toBeCloseTo(18 - 8 * editor.baseboard.depthM - editor.opening.door.width, 1);
    a.addObject('wardrobe');
    const o = bridge.getState().project.objects[0];
    a.updateObject(o.id, { pos: [0.6, 0, 0.3] });
    expect(bridge.getState().project.objects[0].pos).toEqual([0.6, 0, 0.3]);
    a.updateHeater(base()[2].id, { powerW: 1800, thermostatC: 22 });
    expect(sum('powerW')).toBeCloseTo(1800, -1);
    expect(base().every((h) => h.thermostatC === 22)).toBe(true);
    a.addHeater('ac');
    a.addHeater('electric');
    a.addHeater('lamp');
    const setOf = () => bridge.getState().project.heaters.map((h) => `${h.kind} ${h.thermostatC} ${h.on}`), before = setOf(), all = bridge.getState().project.heaters.length;
    a.updateHeaters('heating', { thermostatC: 45, on: false });
    expect(bridge.getState().project.heaters.length).toBe(all);
    expect(setOf().sort()).toEqual([...Array(5).fill('radiator 30 false'), 'ac 24 true', 'electric 30 false', 'lamp undefined true'].sort());
    a.updateHeaters('cooling', { thermostatC: 18 });
    expect(setOf()).toContain('ac 18 true');
    a.undo();
    a.undo();
    expect(setOf()).toEqual(before);
    for (const h of bridge.getState().project.heaters.filter((h) => h.catalogId !== 'baseboard')) a.remove({ type: 'heater', id: h.id });
    a.setShape({ kind: 'rect', w: 3.5, d: 5 });
    expect(bridge.getState().notice?.code).not.toBe('collision');
    expect(sum('len')).toBeCloseTo(17 - 8 * editor.baseboard.depthM - editor.opening.door.width, 1);
    a.remove({ type: 'heater', id: base()[0].id });
    expect(base().length).toBe(0);
    a.addHeater('floor', 'floor-heat');
    const id = bridge.getState().project.heaters[0].id;
    a.updateHeater(id, { size: [6, 0.05, 6] });
    const f = bridge.getState().project.heaters[0];
    expect([f.size[0], f.size[2], f.pos[0], f.pos[2]]).toEqual([3.46, 4.96, 1.75, 2.5]);
    expect(f.powerW).toBe(Math.round((600 * 3.46 * 4.96) / 4));
  });

  it('time scale: in sec the clock = simulated time, in day it is a forecast; speed and chart follow this clock', () => {
    let now = 0;
    const store = createStore({ now: () => now }), a = store.bridge.actions, s = () => store.bridge.getState();
    store.setStats({ state: 'running', step: 1, simTimeS: 1 }, true);
    now = 1000; store.setStats({ state: 'running', step: 100, simTimeS: 3 }, true);
    expect([s().clockS, s().stats.speed, s().settings.timeScale]).toEqual([3, '1x', 'sec']);
    a.setTimeScale('hour');
    expect(s().stats.speed).toBe('10x');
    a.setTimeScale('day');
    expect(s().stats.speed).toBe('max');
    now = 3000; store.setStats({ state: 'running', step: 900, simTimeS: 60 }, true);
    expect(s().clockS).toBe(3 + 2 * 86400);
    expect(s().history.map((p) => p.t)).toEqual([1, 3, 3 + 2 * 86400]);
    now = 9000; store.setStats({ state: 'paused' });
    now = 20000; store.setStats({ state: 'running' });
    expect(s().clockS).toBe(3 + 2 * 86400);
    a.setTimeScale('sec');
    expect(s().stats.speed).toBe('1x');
    expect(s().settings.cleaning).toEqual({ on: false, everyWeeks: 2 });
    a.setLayer('dust', true);
    expect([s().layers.temperature, s().display.deposit, s().display.depositHot]).toEqual([false, 'coat', true]);
    a.setDisplay({ deposit: 'map' });
    a.setLayer('velocity', true);
    expect(s().display.deposit).toBe('map');
    a.setLayer('temperature', true);
    expect([s().layers.dust, s().display.deposit, s().display.depositHot]).toEqual([false, 'off', false]);
    a.setLayer('dust', true);
    expect([s().display.deposit, s().display.depositHot]).toEqual(['coat', true]);
    a.setCleaning({ on: true });
    a.setCleaning({ everyWeeks: 4 });
    expect(s().settings.cleaning).toEqual({ on: true, everyWeeks: 4 });
    store.setStats({ state: 'idle', step: 0, simTimeS: 0 });
    expect([s().clockS, s().history.length]).toEqual([0, 0]);
  });

  it('save/open restores exactly; autosave and restore', async () => {
    let file = '';
    const files: FileIo = { save: async (_name, text) => { file = text; }, open: async () => file };
    const storage = memory();
    const store = createStore({ files, storage });
    const a = store.bridge.actions;
    expect(store.autosave()).toBe(false);
    a.setShapeKind('T');
    a.addOpening('window');
    a.addHeater('electric', 'electric');
    const saved = store.bridge.getState().project;
    a.save();
    await tick();
    expect(store.bridge.getState().notice?.code).toBe('saveOk');
    expect(parseProject(file)).toEqual(saved);
    expect(store.autosave()).toBe(true);
    expect(store.autosave()).toBe(false);
    expect(storage.data.get(editor.autosaveKey)).toBe(serialize(saved));

    const second = createStore({ files, storage });
    expect(second.restore()).toBe(true);
    expect(second.bridge.getState().project).toEqual(saved);
    expect(second.bridge.getState().notice?.code).toBe('autosaveRestored');
    second.bridge.actions.newProject('octagon');
    second.bridge.actions.load();
    await tick();
    expect(second.bridge.getState().project).toEqual(saved);
    file = '{"version":1}';
    second.bridge.actions.load();
    await tick();
    expect(second.bridge.getState().notice?.code).toBe('loadFailed');
    expect(second.bridge.getState().project).toEqual(saved);
  });
});

describe('recovery from NaN', () => {
  it('chart points are cut when the time goes back', () => {
    const store = createStore();
    [1, 2, 3].forEach((t) => store.setStats({ step: t, simTimeS: t, meanTempC: 20, meanPm25: 10 }, true));
    store.setStats({ step: 4, simTimeS: 1.5 });
    expect(store.bridge.getState().history.map((p) => p.t)).toEqual([1]);
  });
});

describe('automatic quality', () => {
  it('goes up nearby, down far away, stays in between (hysteresis)', async () => {
    const { pickQuality } = await import('../src/app/autoQuality');
    expect(pickQuality(113, 'medium', 'high')).toBe('medium');
    expect(pickQuality(300, 'medium', 'high')).toBe('high');
    expect(pickQuality(57, 'medium', 'high')).toBe('low');
    expect(pickQuality(300, 'high', 'high')).toBe('high');
    expect(pickQuality(200, 'high', 'high')).toBe('high');
    expect(pickQuality(100, 'low', 'high')).toBe('medium');
    expect(pickQuality(1000, 'low', 'medium')).toBe('medium');
    expect(pickQuality(500, 'high', 'medium')).toBe('medium');
  });
  it('Eco and the cell budget limit the highest quality', async () => {
    const { maxQuality } = await import('../src/app/autoQuality');
    expect(maxQuality(100000, 'medium', false)).toBe('high');
    expect(maxQuality(100000, 'medium', true)).toBe('medium');
    expect(maxQuality(60000, 'low', false)).toBe('low');
  });
  it('quick start: in a forecast low quality first, the chosen quality once settled or after the time runs out', async () => {
    const { createWarmStart } = await import('../src/app/autoQuality');
    const base = createStore().bridge.getState();
    const at = (state: typeof base.stats.state, simTimeS: number, timeScale: typeof base.settings.timeScale = 'day', quality: typeof base.settings.quality = 'medium') =>
      ({ ...base, settings: { ...base.settings, timeScale, quality }, stats: { ...base.stats, state, simTimeS } });
    const warm = createWarmStart();
    expect(warm.quality(at('idle', 0))).toBe('medium');
    expect(warm.quality(at('running', 0))).toBe('low');
    expect(warm.active()).toBe(true);
    expect(warm.quality(at('running', 600))).toBe('low');
    expect(warm.quality(at('converged', 900))).toBe('medium');
    expect(warm.quality(at('running', 901))).toBe('medium');
    expect(warm.quality(at('idle', 0))).toBe('medium');
    expect(warm.quality(at('running', 0))).toBe('low');
    expect(warm.quality(at('running', editor.warmStart.maxSimS))).toBe('medium');
    const sec = createWarmStart(), hour = createWarmStart(), high = createWarmStart(), resumed = createWarmStart();
    expect(sec.quality(at('running', 0, 'sec'))).toBe('medium');
    expect(hour.quality(at('running', 0, 'hour'))).toBe('medium');
    expect(high.quality(at('running', 0, 'hour', 'high'))).toBe('low');
    expect(high.quality(at('running', 10, 'sec', 'high'))).toBe('high');
    expect(resumed.quality(at('running', 500))).toBe('medium');
  });
  it('ultra quality: volume <= 90 m3 and no Eco; otherwise high quality + a message', () => {
    const { bridge } = createStore(), a = bridge.actions;
    a.setQuality('ultra');
    expect(bridge.getState().settings).toMatchObject({ quality: 'ultra', autoQuality: false });
    a.setEco(true);
    expect(bridge.getState().settings.quality).toBe('high');
    expect(bridge.getState().notice?.code).toBe('ultraEco');
    a.setQuality('ultra');
    expect(bridge.getState().settings.quality).toBe('high');
    a.setEco(false);
    a.setQuality('ultra');
    a.setShape({ kind: 'rect', w: 5, d: 6.6 });
    expect(bridge.getState().settings.quality).toBe('ultra');
    a.setShape({ kind: 'rect', w: 5, d: 7 });
    expect(bridge.getState().settings.quality).toBe('high');
    expect(bridge.getState().notice).toMatchObject({ code: 'ultraTooBig', params: { max: 90, volume: 95 } });
  });
  it('quick start at ultra quality: low -> high -> 2 cm in every mode', async () => {
    const { createWarmStart } = await import('../src/app/autoQuality');
    const base = createStore().bridge.getState(), warm = createWarmStart();
    const at = (state: typeof base.stats.state, simTimeS: number) => ({ ...base, settings: { ...base.settings, timeScale: 'sec' as const, quality: 'ultra' as const }, stats: { ...base.stats, state, simTimeS } });
    expect(warm.quality(at('running', 0))).toBe('low');
    expect(warm.quality(at('converged', 900))).toBe('high');
    expect(warm.quality(at('converged', 902))).toBe('high');
    expect(warm.quality(at('converged', 1500))).toBe('high');
    expect(warm.quality(at('idle', 1501))).toBe('high');
    expect(warm.quality(at('running', 1502))).toBe('high');
    expect(warm.quality(at('converged', 1510))).toBe('ultra');
    expect(warm.active()).toBe(false);
    expect(warm.quality(at('idle', 0))).toBe('ultra');
    expect(warm.quality(at('running', 0))).toBe('low');
    expect(warm.quality(at('running', editor.warmStart.maxSimS))).toBe('high');
    expect(warm.quality(at('idle', editor.warmStart.maxSimS + 50))).toBe('high');
    expect(warm.quality(at('running', editor.warmStart.maxSimS + 50 + editor.warmStart.viaMaxSimS))).toBe('ultra');
  });
});
