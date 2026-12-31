import { afterEach, describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en/en';
import { ru } from '../src/i18n/ru/ru';
import { uz } from '../src/i18n/uz';
import { dec, everyLang, getLang, live, num, onLang, setLang, spanText, t, toNumber } from '../src/i18n';
import { searchItems } from '../src/catalog/search';
import { newProject } from '../src/project/edits';
import { reportCsv } from '../src/project/io';
import { createStore } from '../src/project/store';

const keys = Object.keys(uz), params = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
const own = keys.filter((key) => !key.startsWith('lang.'));

afterEach(() => setLang('uz'));

describe('languages', () => {
  it('all three dictionaries have the same keys, parameters and no empty text', () => {
    for (const dict of [en, ru]) {
      expect(Object.keys(dict).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(dict[key].trim(), key).not.toBe('');
        expect(params(dict[key]), key).toBe(params(uz[key]));
      }
    }
  });
  it('no letters of another language slip into a dictionary', () => {
    expect(own.filter((key) => /[а-яё‘]/i.test(en[key]))).toEqual([]);
    expect(own.filter((key) => /[‘ўқғҳ]/i.test(ru[key]) || (uz[key].length > 12 && !/[а-яё]/i.test(ru[key]) && ru[key] !== en[key] && !key.startsWith('file.')))).toEqual([]);
  });
  it('switches at once, tells the listeners and can be stopped', () => {
    const seen: string[] = [], off = live(() => seen.push(t('object.sofa')));
    setLang('en');
    setLang('en');
    setLang('ru');
    off();
    setLang('uz');
    expect(seen).toEqual(['Divan', 'Sofa', 'Диван']);
    expect(getLang()).toBe('uz');
    let calls = 0;
    onLang(() => { calls++; })();
    setLang('en');
    expect(calls).toBe(0);
  });
  it('writes and reads numbers the way each language does', () => {
    expect([dec(2.5), dec(1200), dec(0.126, 2), num(12345), num(2.25, 1)]).toEqual(['2,5', '1200', '0,13', '12 345', '2,3']);
    expect([toNumber('2,5'), toNumber('2.5'), toNumber('−3'), toNumber('1 200')]).toEqual([2.5, 2.5, -3, 1200]);
    expect(t('dims.value', { v: 0.5 })).toBe('0,5 m');
    setLang('en');
    expect([dec(2.5), num(12345), num(-1234567), num(2.25, 1), num(123)]).toEqual(['2.5', '12,345', '-1,234,567', '2.3', '123']);
    expect([toNumber('2,5'), toNumber('1,200'), toNumber('1,200.5'), toNumber('0,200')]).toEqual([2.5, 1200, 1200.5, 0.2]);
    expect(spanText(90061)).toBe('1 d 1 h');
    setLang('ru');
    expect(spanText(3660)).toBe('1 ч 1 мин');
  });
  it('the report opens in Excel in every language: separators and quotes', () => {
    const state = { ...createStore({ files: null, storage: null, historyMax: 10 } as never).bridge.getState(), project: newProject(), history: [{ t: 1.5, tempC: 20.25, pm25: 7 }] };
    expect(reportCsv(state as never)).toContain('Vaqt, s;O‘rtacha harorat, °C;O‘rtacha PM2.5, mkg/m³\r\n1,5;20,25;7,00');
    setLang('en');
    const text = reportCsv(state as never);
    expect(text).toContain('"Time, s","Average temperature, °C","Average PM2.5, µg/m³"\r\n1.5,20.25,7.00');
    expect(text).not.toContain(';');
  });
  it('the catalog search also understands the other languages, but the current one comes first', () => {
    const items = ['sofa', 'table', 'chair'].map((id) => ({ id, name: t(`object.${id}`), also: t(`find.${id}`), other: everyLang(`object.${id}`) + everyLang(`find.${id}`) })), find = (query: string) => searchItems(items, query).map((q) => q.id);
    expect([find('couch'), find('диван'), find('stol'), find('stool')]).toEqual([['sofa'], ['sofa'], ['table'], ['table']]);
    setLang('en');
    expect(everyLang('find.sofa')).toMatch(/couch.*кожаный.*kojaniy/);
  });
});
