import editor from '../../config/editor.json';
import { en } from './en/en';
import { ru } from './ru/ru';
import { uz } from './uz';

export type TParams = Record<string, number | string>;
export type Lang = 'uz' | 'ru' | 'en';
export const LANGS: readonly Lang[] = ['en', 'ru', 'uz'];

const cfg = editor.lang, DICTS: Record<Lang, Record<string, string>> = { uz, ru, en };
const watchers = new Set<() => void>();
const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);

// The published site opens in cfg.site, the dev server (start.bat) in cfg.dev; a saved choice wins
function firstLang(): Lang {
  const fallback = (import.meta.env.PROD ? cfg.site : cfg.dev) as Lang;
  try {
    const saved = localStorage.getItem(cfg.key);
    return isLang(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}
let current = firstLang();

export const getLang = (): Lang => current;
export function onLang(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}
// Runs now and again after every language change; returns the unsubscribe function
export function live(apply: () => void): () => void {
  apply();
  return onLang(apply);
}
export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  try {
    localStorage.setItem(cfg.key, lang);
  } catch { /* private mode: the choice lasts until reload */ }
  watchers.forEach((watcher) => watcher());
}

const point = (text: string): string => (current === 'en' ? text : text.replace('.', ','));
// Number as text: dec keeps the digits together (input fields), num groups thousands
export const dec = (value: number, digits?: number): string => point(digits === undefined ? String(value) : value.toFixed(digits));
export const num = (value: number, digits = 0): string => {
  const [whole, part] = value.toFixed(digits).split('.');
  return point([whole.replace(/\B(?=(\d{3})+$)/g, current === 'en' ? ',' : ' '), part].filter(Boolean).join('.'));
};
// Typed number: "2,5" and "2.5" are the same; in English "1,200" is a thousand
export const toNumber = (text: string): number => {
  const clean = text.replace(/\s/g, '').replace('−', '-');
  return Number(current === 'en' && /^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(clean) ? clean.replace(/,/g, '') : clean.replace(',', '.'));
};

export function t(key: string, params?: TParams): string {
  const text = DICTS[current][key] ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : typeof value === 'number' ? dec(value) : value;
  });
}
// The same text in every language: the catalog search understands all of them
export const everyLang = (key: string): string => LANGS.map((lang) => DICTS[lang][key] ?? '').join(' ');

const UNITS: [string, number][] = [['w', 604800], ['d', 86400], ['h', 3600], ['min', 60], ['s', 1]];
export function spanText(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds)), found = UNITS.findIndex(([, size]) => total >= size), first = found < 0 ? UNITS.length - 1 : found, [name, size] = UNITS[first], next = UNITS[first + 1];
  const head = t(`time.${name}`, { n: Math.floor(total / size) });
  return next ? `${head} ${t(`time.${next[0]}`, { n: Math.floor((total % size) / next[1]) })}` : head;
}
