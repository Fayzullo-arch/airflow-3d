import { uz } from './uz';

export type TParams = Record<string, number | string>;

export function t(key: string, params?: TParams): string {
  const text = uz[key] ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

const UNITS: [string, number][] = [['w', 604800], ['d', 86400], ['h', 3600], ['min', 60], ['s', 1]];
export function spanText(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds)), found = UNITS.findIndex(([, size]) => total >= size), first = found < 0 ? UNITS.length - 1 : found, [name, size] = UNITS[first], next = UNITS[first + 1];
  const head = t(`time.${name}`, { n: Math.floor(total / size) });
  return next ? `${head} ${t(`time.${next[0]}`, { n: Math.floor((total % size) / next[1]) })}` : head;
}
