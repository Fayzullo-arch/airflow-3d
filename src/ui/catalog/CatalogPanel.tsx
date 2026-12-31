import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import editor from '../../../config/editor.json';
import { catalog } from '../../catalog';
import { searchItems, type Findable } from '../../catalog/search';
import type { AnnexPlace, HeaterKind, ObjectKind, Opening, UiActions } from '../../contracts';
import { dec, everyLang, t } from '../../i18n';
import { useActions } from '../hooks';

const cfg = editor.catalog, fmt = (value: number) => dec(value);
const SEARCH = 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5', CLOSE = 'M6 6l12 12M18 6 6 18', PLUS = 'M12 5v14M5 12h14';
type Extra = keyof typeof cfg.extra;
interface Entry extends Findable { id: string; topicId: string; icon: string; detail: string; add(actions: UiActions): void }

const Icon = ({ d }: { d: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

function detailOf(size: readonly number[], power?: number, flow?: number): string {
  const shown = size.map(fmt).join(' × ');
  if (power !== undefined) return flow === undefined ? t('catalog.withPower', { size: shown, power }) : t('catalog.withPowerFlow', { size: shown, power, flow });
  return flow === undefined ? t('catalog.sizeOnly', { size: shown }) : t('catalog.withFlow', { size: shown, flow });
}

function entryOf(id: string, topicId: string): Entry {
  const item = catalog.find((c) => c.id === id), kindOf = item ? '' : cfg.extra[id as Extra].group, nameKey = item?.nameKey ?? (kindOf === 'annex' ? `annex.${id.slice(6)}` : kindOf === 'opening' ? `opening.${id}` : `object.${id}`);
  const words = [`find.topic.${topicId}`, `find.${id}`], base = { id, topicId, name: t(nameKey), also: words.map((key) => t(key)).join(' '), other: [nameKey, ...words].map(everyLang).join(' ') };
  if (item) return { ...base, icon: item.icon, detail: detailOf(item.size, item.powerW, item.flowM3h), add: (a) => (item.group === 'heater' ? a.addHeater(item.kind as HeaterKind, id) : a.addObject(item.kind as ObjectKind, id)) };
  const { group, icon } = cfg.extra[id as Extra];
  if (group === 'annex') { const place = id.slice(6) as AnnexPlace; return { ...base, icon, detail: t(`annex.detail.${place}`), add: (a) => a.addAnnex(place) }; }
  if (group === 'opening') { const kind = id as Opening['kind'], { width, height } = editor.opening[kind]; return { ...base, icon, detail: `${t('catalog.sizeOnly', { size: [width, height].map(fmt).join(' × ') })} · ${t('catalog.onWall')}`, add: (a) => a.addOpening(kind) }; }
  const kind = id as 'curtain' | 'carpet' | 'box';
  return { ...base, icon, detail: kind === 'curtain' ? t('catalog.onWindow') : detailOf(editor.objects[kind]), add: (a) => a.addObject(kind) };
}

const readTopics = () => cfg.topics.map(({ id, icon, items }) => ({ id, icon, entries: items.map((item) => entryOf(item, id)) }));
let lastTopic: string | null = null;

function Items({ list, lead }: { list: Entry[]; lead?: string }) {
  const actions = useActions();
  return (
    <ul className="catalog-list">
      {list.map((entry) => (
        <li key={entry.id}>
          <button type="button" className={`catalog-item${entry.id === lead ? ' lead' : ''}`} title={t('catalog.add', { name: entry.name })} onClick={() => entry.add(actions)}>
            <Icon d={entry.icon} /><span className="catalog-name">{entry.name}</span><span className="catalog-size">{entry.detail}</span><Icon d={PLUS} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CatalogPanel() {
  const actions = useActions(), input = useRef<HTMLInputElement>(null), [query, setQuery] = useState(''), [topic, setTopic] = useState(lastTopic);
  const topics = useMemo(readTopics, []), asked = query.trim(), found = asked ? searchItems(topics.flatMap((q) => q.entries), asked) : [], shown = topics.filter((q) => topic === null || q.id === topic);
  const choose = (id: string) => { lastTopic = !asked && id === topic ? null : id; setTopic(lastTopic); setQuery(''); };
  const clear = () => { setQuery(''); input.current?.focus(); };
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && query) { event.stopPropagation(); setQuery(''); }
    if (event.key === 'Enter' && found.length) found[0].add(actions);
  };
  return (
    <div className="catalog">
      <div className="catalog-search" role="search">
        <Icon d={SEARCH} />
        <input ref={input} type="text" value={query} placeholder={t('catalog.search')} aria-label={t('catalog.search')} autoComplete="off" spellCheck={false} onChange={(event) => setQuery(event.target.value)} onKeyDown={key} />
        {query ? <button type="button" aria-label={t('catalog.clear')} title={t('catalog.clear')} onClick={clear}><Icon d={CLOSE} /></button> : null}
      </div>
      <div className="catalog-topics" role="group" aria-label={t('catalog.topics')}>
        {topics.map(({ id, icon }) => (
          <button key={id} type="button" className={found.some((e) => e.topicId === id) ? 'hit' : ''} aria-pressed={!asked && id === topic} onClick={() => choose(id)}><Icon d={icon} />{t(`topic.${id}`)}</button>
        ))}
      </div>
      <p className="readout" role="status">{asked ? (found.length ? t('catalog.found', { n: found.length }) : t('catalog.none', { query: asked })) : null}</p>
      {asked ? <Items list={found} lead={found[0]?.id} /> : shown.map(({ id, entries }) => <section key={id} aria-label={t(`topic.${id}`)}><h3>{t(`topic.${id}`)}<i>{entries.length}</i></h3><Items list={entries} /></section>)}
    </div>
  );
}
