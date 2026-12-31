import { useState } from 'react';
import { LIMITS, type CornerSide, type KitchenBlock, type KitchenModule, type KitchenSpec, type KitchenStyle, type SceneObject } from '../../contracts';
import { t } from '../../i18n';
import { CheckField, InspectorFrame, SelectField } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';
import { BlockIcon, BLOCKS, BlockStrip, reorder } from './BlockStrip';

const STYLES: KitchenStyle[] = ['white', 'wood', 'graphite'], SHAPES: ('straight' | CornerSide)[] = ['straight', 'left', 'right'], ONCE: KitchenBlock[] = ['fridge', 'sink', 'hob'], NEW_W = 0.6;
type Run = 'modules' | 'turn';

export function KitchenInspector({ object, spec }: { object: SceneObject; spec: KitchenSpec }) {
  const walls = useUiState((s) => s.walls), { updateObject, remove } = useActions();
  const [picked, setPicked] = useState<{ run: Run; index: number }>({ run: 'modules', index: 0 });
  const run: Run = object.corner ? picked.run : 'modules', list = spec[run], index = Math.min(picked.index, list.length - 1), block = list[index];
  const set = (patch: Partial<KitchenSpec>) => updateObject(object.id, { kitchen: { ...spec, ...patch } });
  const change = (which: Run, blocks: KitchenModule[], at: number) => { set({ [which]: blocks }); setPicked({ run: which, index: at }); };
  const has = (kind: KitchenBlock) => [...spec.modules, ...(object.corner ? spec.turn : [])].some((m) => m.kind === kind);
  const free = (kind: KitchenBlock) => !ONCE.includes(kind) || !has(kind);
  const cm = (v: number) => Math.round(v * 100), last = list.length <= 1;
  return (
    <InspectorFrame title={t('object.kitchen')} onRemove={() => remove({ type: 'object', id: object.id })}>
      <SelectField label={t('opening.wall')} value={spec.wall} options={walls.map((w, i) => ({ value: i, label: t('opening.wallOption', { n: i + 1, len: w.lengthM.toFixed(2).replace('.', ',') }) }))} onChange={(wall) => set({ wall, modules: [] })} />
      <div className="field-pair">
        <SelectField label={t('object.shape')} value={object.corner ?? 'straight'} options={SHAPES.map((value) => ({ value, label: t(`shape.${value}`) }))} onChange={(shape) => updateObject(object.id, { corner: shape === 'straight' ? undefined : shape })} />
        <SelectField label={t('kitchen.style')} value={spec.style} options={STYLES.map((value) => ({ value, label: t(`kitchen.style.${value}`) }))} onChange={(style) => set({ style })} />
      </div>
      <div className="k-head"><span>{t('kitchen.blocks')}</span><button type="button" title={t('kitchen.fitHint')} onClick={() => set({ modules: [] })}>{t('kitchen.fit')}</button></div>
      <BlockStrip label={t('kitchen.blocks')} blocks={spec.modules} corner={object.corner} selected={run === 'modules' ? index : -1} onSelect={(i) => setPicked({ run: 'modules', index: i })} onChange={(b, i) => change('modules', b, i)} />
      {object.corner ? (
        <>
          <div className="k-head"><span>{t('kitchen.turn')}</span></div>
          <BlockStrip label={t('kitchen.turn')} blocks={spec.turn} selected={run === 'turn' ? index : -1} onSelect={(i) => setPicked({ run: 'turn', index: i })} onChange={(b, i) => change('turn', b, i)} />
        </>
      ) : null}
      {block ? (
        <div className="k-edit">
          <SelectField label={t('kitchen.block')} value={block.kind} options={BLOCKS.filter((k) => k === block.kind || free(k)).map((value) => ({ value, label: t(`kitchen.${value}`) }))} onChange={(kind) => change(run, list.map((b, i) => (i === index ? { ...b, kind } : b)), index)} />
          <NumberField label={t('kitchen.width')} value={cm(block.w)} range={[cm(LIMITS.kitchenBlockM[0]), cm(LIMITS.kitchenBlockM[1])]} step={1} unit={t('unit.cm')} onChange={(w) => change(run, list.map((b, i) => (i === index ? { ...b, w: w / 100 } : b)), index)} />
          <div className="k-tools">
            <button type="button" aria-label={t('kitchen.left')} title={t('kitchen.left')} disabled={index === 0} onClick={() => change(run, reorder(list, index, index - 1), index - 1)}>←</button>
            <button type="button" aria-label={t('kitchen.right')} title={t('kitchen.right')} disabled={index === list.length - 1} onClick={() => change(run, reorder(list, index, index + 1), index + 1)}>→</button>
            <button type="button" className="danger" disabled={last} onClick={() => change(run, list.filter((_, i) => i !== index), Math.max(0, index - 1))}>{t('kitchen.drop')}</button>
          </div>
        </div>
      ) : null}
      <div className="k-add" role="group" aria-label={t('kitchen.add')}>
        <span>{t('kitchen.add')}</span>
        {BLOCKS.map((kind) => (
          <button key={kind} type="button" disabled={!free(kind)} aria-label={t(`kitchen.${kind}`)} title={t(`kitchen.${kind}`)} onClick={() => change(run, [...list.slice(0, index + 1), { kind, w: NEW_W }, ...list.slice(index + 1)], index + 1)}><BlockIcon kind={kind} /></button>
        ))}
      </div>
      {has('hob') ? (
        <>
          <CheckField label={t('kitchen.hobOn')} checked={spec.hob.on} onChange={(on) => set({ hob: { ...spec.hob, on } })} />
          <NumberField label={t('kitchen.hobPower')} help={t('help.kitchen.hob')} value={spec.hob.powerW} range={LIMITS.hobW} step={100} unit={t('unit.w')} onChange={(powerW) => set({ hob: { ...spec.hob, powerW } })} />
          <CheckField label={t('kitchen.hoodOn')} checked={spec.hood.on} onChange={(on) => set({ hood: { ...spec.hood, on } })} />
          <NumberField label={t('kitchen.hoodFlow')} help={t('help.kitchen.hood')} value={spec.hood.flowM3h} range={LIMITS.hoodM3h} step={50} unit={t('unit.m3h')} onChange={(flowM3h) => set({ hood: { ...spec.hood, flowM3h } })} />
        </>
      ) : null}
      <p className="readout">{t('kitchen.note')}</p>
    </InspectorFrame>
  );
}
