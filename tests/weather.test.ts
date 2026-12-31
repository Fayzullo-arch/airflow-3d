import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import type { Environment } from '../src/contracts';
import { newProject } from '../src/project/edits';
import { weatherOf } from '../src/solar/weather';

const base = newProject().env;
const at = (patch: Partial<Environment>) => weatherOf({ ...base, northDeg: 0, ...patch });

describe('3D ob-havo', () => {
  it('qor faqat sovuqda va bulutda, qor qoplami sovuqda', () => {
    expect(at({ outdoorTempC: -10, cloud: 100 }).snow).toBe(1);
    expect(at({ outdoorTempC: -10, cloud: 20 }).snow).toBe(0);
    expect(at({ outdoorTempC: 10, cloud: 100 }).snow).toBe(0);
    expect([at({ outdoorTempC: -5, cloud: 0 }).cover, at({ outdoorTempC: 5 }).cover]).toEqual([1, 0]);
  });
  it('chang va shamol kuchi qiymat bilan o‘sadi', () => {
    const haze = [20, 80, 200, 500].map((pm25) => at({ pm25 }).haze), gust = [0, 4, 10, 20].map((windSpeed) => at({ windSpeed }).gust);
    expect(haze[0]).toBe(0);
    expect(haze[3]).toBe(1);
    expect(haze[1] < haze[2] && gust[1] < gust[2]).toBe(true);
    expect([gust[0], gust[3]]).toEqual([0, 1]);
  });
  it('shimoldan esgan shamol janubga, g‘arbdan esgani sharqqa olib boradi; shimol burchagi hisobga olinadi', () => {
    const near = (v: number[], to: number[]) => v.forEach((x, k) => expect(x).toBeCloseTo(to[k], 9));
    near(at({ windDirDeg: 0 }).wind, [0, 1]);
    near(at({ windDirDeg: 270 }).wind, [1, 0]);
    near(at({ windDirDeg: 90, northDeg: 90 }).wind, [0, 1]);
  });
  it('manzaralar: bo‘ronda qor, chang bo‘ronida tuman, jazirama va sokin tunda ikkalasi ham yo‘q', () => {
    const { blizzard, heat, calm, dust } = editor.envDock.scenes;
    expect(at(blizzard).snow).toBeGreaterThan(0.9);
    expect([at(dust).haze, at(dust).snow]).toEqual([1, 0]);
    expect([at(heat).snow, at(calm).snow, at(calm).haze, at(calm).day]).toEqual([0, 0, 0, 0]);
  });
});
