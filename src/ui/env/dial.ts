import { useEffect, useRef, useState, type RefObject } from 'react';
import editor from '../../../config/editor.json';
import { LIMITS, type Environment } from '../../contracts';

const cfg = editor.envDock;
export type EnvValues = Required<Environment>;
export type Scene = keyof typeof cfg.scenes;
export const clampTo = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

export const hourToDeg = (hour: number) => (hour - 12) * 15;
export const pointToDeg = (x: number, y: number) => (Math.atan2(x, -y) * 180) / Math.PI;
export const pointToHour = (x: number, y: number) => (((Math.round((12 + pointToDeg(x, y) / 15) * 4) / 4) % 24) + 24) % 24;
export const pointToCompass = (x: number, y: number) => ((Math.round(pointToDeg(x, y) / cfg.dirStep) * cfg.dirStep) % 360 + 360) % 360;
export const nearestTurn = (from: number, to: number) => from + ((((to - from + 180) % 360) + 360) % 360) - 180;

export const tempShare = (c: number) => (clampTo(c, LIMITS.outdoorTempC) - LIMITS.outdoorTempC[0]) / (LIMITS.outdoorTempC[1] - LIMITS.outdoorTempC[0]);
export const shareToTemp = (share: number) => Math.round(LIMITS.outdoorTempC[0] + clampTo(share, [0, 1]) * (LIMITS.outdoorTempC[1] - LIMITS.outdoorTempC[0]));

const curve = (cfg.pm25Max - 100) / 1e4;
export const dustToSlider = (pm25: number) => Math.round((Math.sqrt(1 + 4 * curve * clampTo(pm25, [0, cfg.pm25Max])) - 1) / (2 * curve));
export const sliderToDust = (slider: number) => Math.round(slider + curve * slider * slider);
export function dustPatch(pm25: number, env: Pick<Environment, 'pm25' | 'pm10'>): Pick<Environment, 'pm25' | 'pm10'> {
  const ratio = env.pm25 > 0 && env.pm10 >= env.pm25 ? env.pm10 / env.pm25 : cfg.pm10Ratio;
  return { pm25, pm10: Math.round(clampTo(pm25 * ratio, LIMITS.pm)) };
}

export interface Typed { value: number; clamped: boolean }
export function parseAmount(text: string, range: readonly [number, number], step: number): Typed | null {
  const raw = text.replace(/\s/g, '').replace(',', '.').replace('−', '-'), parsed = Number(raw);
  if (raw === '' || !Number.isFinite(parsed)) return null;
  const inside = clampTo(parsed, range);
  return { value: Number(clampTo(Math.round(inside / step) * step, range).toFixed(6)), clamped: inside !== parsed };
}
export function parseClock(text: string): Typed | null {
  const m = /^(\d{1,2})(?:[:., ]?(\d{2})|[:., ](\d))?$/.exec(text.trim());
  if (!m) return null;
  const hour = Number(m[1]), minute = Number(m[2] ?? m[3] ?? 0);
  if (hour === 24 && minute === 0) return { value: 0, clamped: false };
  return { value: hour > 23 ? 23 + 59 / 60 : hour + Math.min(59, minute) / 60, clamped: hour > 23 || minute > 59 };
}

export { seasonOf } from '../../tree/crown';

export function useDraft<T>(stored: T, commit: (value: T) => void): { value: T; set(value: T): void; flush(): void } {
  const [draft, setDraft] = useState<{ value: T } | null>(null), live = useRef<{ value: T } | null>(null);
  useEffect(() => { live.current = null; setDraft(null); }, [stored]);
  return {
    value: draft ? draft.value : stored,
    set(value) { live.current = { value }; setDraft(live.current); },
    flush() {
      const held = live.current;
      live.current = null;
      if (held && held.value !== stored) commit(held.value);
      else setDraft(null);
    },
  };
}

export function useTurn(deg: number): number {
  const turn = useRef(deg);
  turn.current = nearestTurn(turn.current, deg);
  return turn.current;
}

export function useSpin(ref: RefObject<Element>, turnsPerS: number, play: boolean): void {
  const spin = useRef<Animation | null>(null);
  useEffect(() => {
    if (!ref.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const made = ref.current.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 1000, iterations: Infinity });
    made.pause();
    spin.current = made;
    return () => { made.cancel(); spin.current = null; };
  }, [ref]);
  useEffect(() => {
    const anim = spin.current;
    if (!anim) return;
    if (!play || turnsPerS <= 0) return anim.pause();
    anim.updatePlaybackRate(turnsPerS);
    anim.play();
  }, [turnsPerS, play]);
}
