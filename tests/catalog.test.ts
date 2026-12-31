import { describe, expect, it } from 'vitest';
import editor from '../config/editor.json';
import { catalog, windowFor, windowTightM } from '../src/catalog';
import { foldText, searchItems } from '../src/catalog/search';
import type { Opening, Project } from '../src/contracts';
import { uz } from '../src/i18n/uz';
import { jointM2, openingU } from '../src/leaks/cracks';
import { newProject, placeOpening, updateOpening, updateOpenings, type Edit } from '../src/project/edits';

const topics = editor.catalog.topics, extra = Object.keys(editor.catalog.extra);
const items = topics.flatMap((q) => q.items.map((id) => ({ id, name: uz[catalog.find((c) => c.id === id)?.nameKey ?? (id === 'window' || id === 'door' ? `opening.${id}` : id.startsWith('annex-') ? `annex.${id.slice(6)}` : `object.${id}`)], also: `${uz[`find.topic.${q.id}`]} ${uz[`find.${id}`]}` })));
const find = (query: string) => searchItems(items, query).map((q) => q.id);

const done = (edit: Edit): Project => { if ('error' in edit) throw new Error(edit.error.code); return edit.project; };

describe('add panel', () => {
  it('every catalog item is in exactly one topic and has its texts', () => {
    const ids = topics.flatMap((q) => q.items);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...catalog.map((c) => c.id), ...extra].sort());
    expect(topics.every((q) => uz[`topic.${q.id}`]) && items.every((q) => q.name && !q.also.includes('undefined'))).toBe(true);
  });
  it('search: name, synonym, topic, Cyrillic, spelling variants and typos', () => {
    expect(find('divan').sort()).toEqual(['sofa', 'sofa-corner', 'sofa-fabric']);
    expect(find('burchak divan')[0]).toBe('sofa-corner');
    expect(find('muzlatgich')).toEqual(['kitchen']);
    expect(find('холодильник')).toEqual(['kitchen']);
    expect(find('диван')).toHaveLength(3);
    for (const q of ['konditsioner', 'kondicioner', 'кондиционер', 'KONDISIONER', 'kanditsioner']) expect(find(q)[0]).toBe('ac');
    expect(find('isitish')).toHaveLength(topics[1].items.length);
    expect(find('batareya')).toEqual(['radiator-s', 'radiator-m', 'radiator-l']);
    expect(find('televzor')).toEqual(['tv']);
    expect(find('ikkinchi qavat')[0]).toBe('annex-above');
    expect(find('lestnitsa').sort()).toEqual(['annex-above', 'annex-below', 'annex-side']);
    expect(find('krovat')).toEqual(['bed']);
    expect(find('chiroq').sort()).toEqual(['lamp', 'sconce']);
    expect(find('zzzqq')).toEqual([]);
    expect(find('  ')).toHaveLength(items.length);
    expect(foldText('Kuhonniy ЎТХОНА o‘t')).toBe('kuhoniy othona ot');
  });
});

describe('window depth', () => {
  const wall = done(placeOpening(newProject(), 'window', 0, 2)), win = (depthM: number): Opening => done(updateOpening(wall, wall.openings[0].id, { depthM })).openings[0];
  it('the deeper it is, the narrower the joint and the warmer the window; airtight at the end', () => {
    const list = Array.from({ length: 46 }, (_, k) => win(0.03 + k * 0.002));
    for (let k = 1; k < list.length; k++) { expect(jointM2(list[k])).toBeLessThanOrEqual(jointM2(list[k - 1])); expect(list[k].chambers ?? 3).toBeGreaterThanOrEqual(list[k - 1].chambers ?? 3); }
    expect([win(0.03), win(0.056), win(0.06), win(0.07), win(windowTightM)].map((o) => o.chambers)).toEqual([1, 2, 3, 4, 5]);
    expect(jointM2(win(windowTightM))).toBe(0);
    expect(jointM2(win(windowTightM - 0.002))).toBeGreaterThan(0);
    expect(openingU(win(0.03))).toBeGreaterThan(openingU(win(0.12)));
    expect(windowFor(0.045).glazing).toBe('single');
  });
  it('if the step does not change the glazing is kept; explicit chambers and doors are left alone', () => {
    const id = wall.openings[0].id, triple = done(updateOpening(done(updateOpening(wall, id, { depthM: 0.08 })), id, { glazing: 'triple' }));
    expect(done(updateOpening(triple, id, { depthM: 0.09 })).openings[0]).toMatchObject({ glazing: 'triple', chambers: 5, depthM: 0.09 });
    expect(done(updateOpening(triple, id, { depthM: 0.06 })).openings[0]).toMatchObject({ glazing: 'double', chambers: 3 });
    expect(done(updateOpenings(triple, 'window', { depthM: 0.045, chambers: 5 })).openings[0]).toMatchObject({ glazing: 'triple', chambers: 5 });
    const door = done(placeOpening(newProject(), 'door', 0, 2));
    expect(done(updateOpenings(door, 'door', { depthM: 0.1 })).openings[0].chambers).toBeUndefined();
  });
});
