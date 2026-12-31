import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import type { Environment } from '../src/contracts';
import { newProject } from '../src/project/edits';
import { weatherOf } from '../src/solar/weather';

const base = newProject().env;
const at = (patch: Partial<Environment>) => weatherOf({ ...base, northDeg: 0, ...patch });

describe('3D weather', () => {
  it('snow only when cold and cloudy, snow cover when cold', () => {
    expect(at({ outdoorTempC: -10, cloud: 100 }).snow).toBe(1);
    expect(at({ outdoorTempC: -10, cloud: 20 }).snow).toBe(0);
    expect(at({ outdoorTempC: 10, cloud: 100 }).snow).toBe(0);
    expect([at({ outdoorTempC: -5, cloud: 0 }).cover, at({ outdoorTempC: 5 }).cover]).toEqual([1, 0]);
  });
  it('dust and wind strength grow with the value', () => {
    const haze = [20, 80, 200, 500].map((pm25) => at({ pm25 }).haze), gust = [0, 4, 10, 20].map((windSpeed) => at({ windSpeed }).gust);
    expect(haze[0]).toBe(0);
    expect(haze[3]).toBe(1);
    expect(haze[1] < haze[2] && gust[1] < gust[2]).toBe(true);
    expect([gust[0], gust[3]]).toEqual([0, 1]);
  });
  it('wind from the north blows to the south, from the west to the east; the north angle is taken into account', () => {
    const near = (v: number[], to: number[]) => v.forEach((x, k) => expect(x).toBeCloseTo(to[k], 9));
    near(at({ windDirDeg: 0 }).wind, [0, 1]);
    near(at({ windDirDeg: 270 }).wind, [1, 0]);
    near(at({ windDirDeg: 90, northDeg: 90 }).wind, [0, 1]);
  });
  it('scenes: snow in a blizzard, haze in a dust storm, neither in a heat wave or a calm night', () => {
    const { blizzard, heat, calm, dust } = editor.envDock.scenes;
    expect(at(blizzard).snow).toBeGreaterThan(0.9);
    expect([at(dust).haze, at(dust).snow]).toEqual([1, 0]);
    expect([at(heat).snow, at(calm).snow, at(calm).haze, at(calm).day]).toEqual([0, 0, 0, 0]);
  });
});
