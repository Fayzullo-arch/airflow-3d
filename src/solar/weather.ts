import editor from '../../config/editor.json';
import type { Environment } from '../contracts';
import { fullEnv, sunOf } from './sun';

const cfg = editor.weather, RAD = Math.PI / 180;
// snow, cover, haze, gust, day: 0..1; wind: havo harakati yo'nalishi (x, z), birlik vektor
export interface Weather { snow: number; cover: number; haze: number; gust: number; day: number; wind: [number, number]; speedMs: number }

export const ramp = (a: number, b: number, v: number): number => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export function weatherOf(e: Environment): Weather {
  const env = fullEnv(e), from = (env.windDirDeg - env.northDeg) * RAD;
  return {
    snow: (1 - ramp(cfg.snowC[0], cfg.snowC[1], env.outdoorTempC)) * ramp(cfg.snowCloud[0], cfg.snowCloud[1], env.cloud),
    cover: 1 - ramp(cfg.coverC[0], cfg.coverC[1], env.outdoorTempC),
    haze: ramp(cfg.hazePm[0], cfg.hazePm[1], env.pm25),
    gust: ramp(cfg.gustMs[0], cfg.gustMs[1], env.windSpeed),
    day: ramp(editor.sky.duskDeg[0], editor.sky.duskDeg[1], sunOf(env).elevationDeg),
    wind: [-Math.sin(from), Math.cos(from)],
    speedMs: env.windSpeed,
  };
}
