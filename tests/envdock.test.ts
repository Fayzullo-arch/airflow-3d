import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import { LIMITS, type Environment } from '../src/contracts';
import { createStore } from '../src/project/store';
import { dustPatch, dustToSlider, hourToDeg, nearestTurn, parseAmount, parseClock, pointToCompass, pointToHour, seasonOf, shareToTemp, sliderToDust, tempShare, type Scene } from '../src/ui/env/dial';

describe('outdoor panel', () => {
  it('sun arc: top 12, right 18, bottom 0, left 6; angle and point agree', () => {
    expect([pointToHour(0, -1), pointToHour(1, 0), pointToHour(0, 1), pointToHour(-1, 0)]).toEqual([12, 18, 0, 6]);
    for (let h = 0; h < 24; h += 0.25) {
      const a = (hourToDeg(h) * Math.PI) / 180;
      expect(pointToHour(Math.sin(a), -Math.cos(a))).toBe(h);
    }
  });
  it('wind ring: north 0, east 90, south 180, west 270, step 15', () => {
    expect([pointToCompass(0, -1), pointToCompass(1, 0), pointToCompass(0, 1), pointToCompass(-1, 0)]).toEqual([0, 90, 180, 270]);
    expect(pointToCompass(-0.02, -1)).toBe(0);
  });
  it('the rotation takes the shortest way', () => {
    expect([nearestTurn(350, 10), nearestTurn(10, 350), nearestTurn(-730, 0), nearestTurn(370, 20)]).toEqual([370, -10, -720, 380]);
  });
  it('the temperature slider stays in range and agrees with its inverse', () => {
    expect([shareToTemp(-1), shareToTemp(2)]).toEqual([...LIMITS.outdoorTempC]);
    for (let c = -40; c <= 50; c++) expect(shareToTemp(tempShare(c))).toBe(c);
  });
  it('dust: every step gives a new value, the PM10 ratio is kept and stays in range', () => {
    expect([sliderToDust(0), sliderToDust(100)]).toEqual([0, editor.envDock.pm25Max]);
    for (let s = 0; s <= 100; s++) expect(dustToSlider(sliderToDust(s))).toBe(s);
    expect(dustPatch(70, { pm25: 35, pm10: 50 })).toEqual({ pm25: 70, pm10: 100 });
    expect(dustPatch(100, { pm25: 0, pm10: 0 }).pm10).toBe(170);
    expect(dustPatch(500, { pm25: 10, pm10: 60 }).pm10).toBe(LIMITS.pm[1]);
  });
  it('typed number: comma, minus, limits and step', () => {
    const temp = (text: string) => parseAmount(text, LIMITS.outdoorTempC, editor.envDock.typeStep.temp);
    expect([temp('-19'), temp('−7,5'), temp('+38')].map((r) => r?.value)).toEqual([-19, -7.5, 38]);
    expect([temp('99'), temp('-99')]).toEqual([{ value: 50, clamped: true }, { value: -40, clamped: true }]);
    expect([temp(''), temp('issiq'), temp('1-2')]).toEqual([null, null, null]);
    expect(parseAmount('13,37', LIMITS.windSpeed, editor.envDock.typeStep.wind)).toEqual({ value: 13.4, clamped: false });
    expect(parseAmount('800', LIMITS.pm, 1)?.value).toBe(800);
  });
  it('typed time: 7, 7:5, 13:30, 13.30, 1330, 24:00', () => {
    expect(['7', '7:5', '13:30', '13.30', '1330', '24:00'].map((s) => parseClock(s)?.value)).toEqual([7, 7 + 5 / 60, 13.5, 13.5, 13.5, 0]);
    expect([parseClock('25:00')?.clamped, parseClock('12:75')?.value, parseClock('tong'), parseClock('')]).toEqual([true, 12 + 59 / 60, null, null]);
  });
  it('the time is kept to the minute', () => {
    const store = createStore();
    store.bridge.actions.setEnv({ hour: 17 + 40 / 60 });
    expect(store.bridge.getState().project.env.hour).toBeCloseTo(17 + 40 / 60, 9);
  });
  it('season from the month', () => {
    expect([12, 1, 2, 3, 5, 6, 8, 9, 11].map(seasonOf)).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3]);
    expect(editor.envDock.seasonMonth.map(seasonOf)).toEqual([0, 1, 2, 3]);
  });
  it('scene: all values are applied unchanged and undone in one step', () => {
    for (const name of Object.keys(editor.envDock.scenes) as Scene[]) {
      const store = createStore(), env = () => store.bridge.getState().project.env, before = env(), scene: Partial<Environment> = editor.envDock.scenes[name];
      store.bridge.actions.setEnv(scene);
      expect(env()).toMatchObject(scene);
      store.bridge.actions.undo();
      expect(env()).toEqual(before);
    }
  });
});
