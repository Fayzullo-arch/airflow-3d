import { LIMITS, type Opening } from '../../contracts';
import { t } from '../../i18n';
import { InspectorFrame, LENGTH_RANGE, SelectField } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';
import { DepthField, WindowTypeField } from '../room/GroupInspector';

const GLAZING: Opening['glazing'][] = ['single', 'double', 'triple'];
const SOURCES: NonNullable<Opening['gapFrom']>[] = ['room', 'outside'];

export function OpeningInspector({ id }: { id: string }) {
  const opening = useUiState((s) => s.project.openings.find((o) => o.id === id));
  const walls = useUiState((s) => s.walls);
  const { updateOpening, remove } = useActions();
  if (!opening) return null;
  const set = (patch: Partial<Opening>) => updateOpening(id, patch);
  const wallOptions = walls.map((w, i) => ({ value: i, label: t('opening.wallOption', { n: i + 1, len: w.lengthM.toFixed(2).replace('.', ',') }) }));
  const m = { step: LIMITS.inputStepM, unit: t('unit.m') };
  return (
    <InspectorFrame title={t(`opening.${opening.kind}`)} onRemove={() => remove({ type: 'opening', id })}>
      {opening.kind === 'window' ? <WindowTypeField list={[opening]} onChange={set} /> : null}
      <SelectField label={t('opening.wall')} value={opening.wall} options={wallOptions} onChange={(wall) => set({ wall })} />
      <NumberField label={t('opening.offset')} help={t('help.opening.offset')} value={opening.offset} range={[0, LENGTH_RANGE[1]]} {...m} onChange={(offset) => set({ offset })} />
      <NumberField label={t('opening.width')} value={opening.width} range={LIMITS.openingWidthM} {...m} onChange={(width) => set({ width })} />
      <NumberField label={t('opening.height')} value={opening.height} range={LIMITS.openingHeightM} {...m} onChange={(height) => set({ height })} />
      {opening.kind === 'window' ? (
        <NumberField label={t('opening.sill')} help={t('help.opening.sill')} value={opening.sill} range={LIMITS.sillM} {...m} onChange={(sill) => set({ sill })} />
      ) : null}
      <NumberField
        label={t('opening.openPercent')} help={t('help.opening.openPercent')} value={opening.openPercent} range={LIMITS.percent} step={1} unit="%"
        onChange={(openPercent) => set({ openPercent })}
      />
      <DepthField list={[opening]} onChange={set} />
      {opening.kind === 'door' ? (
        <NumberField label={t('opening.gapCm')} help={t('help.opening.gap')} value={opening.gapCm ?? 0} range={LIMITS.gapCm} step={0.5} unit={t('unit.cm')} onChange={(gapCm) => set({ gapCm })} />
      ) : null}
      {opening.kind === 'door' && (opening.gapCm ?? 0) > 0 ? (
        <SelectField label={t('opening.gapFrom')} value={opening.gapFrom ?? 'room'} options={SOURCES.map((s) => ({ value: s, label: t(`gapFrom.${s}`) }))} onChange={(gapFrom) => set({ gapFrom })} />
      ) : null}
      {opening.kind === 'window' ? (
        <SelectField label={t('opening.glazing')} value={opening.glazing} options={GLAZING.map((g) => ({ value: g, label: t(`glazing.${g}`) }))} onChange={(glazing) => set({ glazing })} />
      ) : null}
    </InspectorFrame>
  );
}
