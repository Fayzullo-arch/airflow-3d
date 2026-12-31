import editor from '../../../config/editor.json';
import { LIMITS, type CornerSide, type Heater, type SceneObject, type TvInch } from '../../contracts';
import { t } from '../../i18n';
import { StairInspector } from '../annex/AnnexInspector';
import { CheckField, InspectorFrame, POSITION_RANGE, RotField, SelectField, Vec3Field } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';
import { KitchenInspector } from '../kitchen/KitchenInspector';
import { PersonInspector } from '../air/PersonInspector';
import { TreeInspector } from '../tree/TreeInspector';

const SHAPES: ('straight' | CornerSide)[] = ['straight', 'left', 'right'];
const STYLE = { sofa: editor.styles.sofaFabric, carpet: editor.styles.carpetModern };

export function HeaterInspector({ id }: { id: string }) {
  const heater = useUiState((s) => s.project.heaters.find((h) => h.id === id));
  const startC = useUiState((s) => s.project.env.indoorStartC);
  const baseId = editor.baseboard.catalogId;
  const total = useUiState((s) => s.project.heaters.reduce((sum, h) => sum + (h.catalogId === baseId ? h.powerW : 0), 0));
  const lengthM = useUiState((s) => s.project.heaters.reduce((sum, h) => sum + (h.catalogId === baseId ? h.size[0] : 0), 0));
  const { updateHeater, remove } = useActions();
  if (!heater) return null;
  const base = heater.catalogId === baseId, max = LIMITS.objectSizeM[1];
  const set = (patch: Partial<Heater>) => updateHeater(id, patch);
  const cool = heater.kind === 'ac', fan = heater.flowM3h !== undefined, tv = heater.kind === 'tv', fixture = tv || heater.kind === 'lamp' || heater.kind === 'sconce', plain = fixture || heater.kind === 'laptop' || heater.kind === 'pc';
  return (
    <InspectorFrame title={t(base ? 'heater.baseboard' : `heater.${heater.kind}`)} onRemove={() => remove({ type: 'heater', id })}>
      <CheckField label={t('heater.on')} checked={heater.on} onChange={(on) => set({ on })} />
      {tv ? (
        <>
          <SelectField label={t('tv.inch')} value={heater.tvInch ?? 55} options={(editor.tv.inches as TvInch[]).map((value) => ({ value, label: t('tv.inchOption', { n: value, cm: Math.round(value * 2.54) }) }))} onChange={(tvInch) => set({ tvInch })} />
          <CheckField label={t('tv.stand')} checked={heater.stand !== false} onChange={(stand) => set({ stand })} />
        </>
      ) : null}
      <NumberField label={t(cool ? 'heater.coolPower' : base ? 'heater.basePower' : 'heater.power')} help={t(cool ? 'help.heater.coolPower' : base ? 'help.heater.basePower' : fixture ? 'help.heater.fixture' : 'help.heater.power')} value={base ? total : heater.powerW} range={LIMITS.heaterPowerW} step={10} unit={t('unit.w')} onChange={(powerW) => set({ powerW })} />
      {fan ? <NumberField label={t('heater.flow')} help={t('help.heater.flow')} value={heater.flowM3h ?? 0} range={LIMITS.fanM3h} step={10} unit={t('unit.m3h')} onChange={(flowM3h) => set({ flowM3h })} /> : null}
      {plain ? null : <CheckField label={t('heater.thermostat')} checked={heater.thermostatC !== undefined} onChange={(on) => set({ thermostatC: on ? startC : undefined })} />}
      {!plain && heater.thermostatC !== undefined ? (
        <NumberField label={t(cool ? 'heater.acSetC' : 'heater.thermostatC')} help={t(cool ? 'help.heater.acSetC' : 'help.heater.thermostat')} value={heater.thermostatC} range={LIMITS.thermostatC} step={0.5} unit={t('unit.c')} onChange={(thermostatC) => set({ thermostatC })} />
      ) : null}
      {base ? <p className="readout">{t('heater.baseNote', { length: lengthM.toFixed(1).replace('.', ',') })}</p> : null}
      {heater.kind === 'floor' ? <button type="button" onClick={() => set({ size: [max, heater.size[1], max] })}>{t('heater.fillRoom')}</button> : null}
      {base ? null : <Vec3Field prefix="pos" value={heater.pos} range={POSITION_RANGE} onChange={(pos) => set({ pos })} />}
      {base ? null : heater.kind === 'radiator' || cool || fixture ? <p className="readout">{t(cool ? 'heater.acNote' : fixture ? `heater.${heater.kind}Note` : 'heater.snapNote')}</p> : <RotField value={heater.rotY} onChange={(rotY) => set({ rotY })} />}
      {base || tv ? null : <Vec3Field prefix="size" value={heater.size} range={LIMITS.objectSizeM} onChange={(size) => set({ size })} />}
      {heater.kind === 'floor' ? <p className="readout">{t('heater.floorNote')}</p> : null}
    </InspectorFrame>
  );
}

export function ObjectInspector({ id }: { id: string }) {
  const object = useUiState((s) => s.project.objects.find((o) => o.id === id));
  const openings = useUiState((s) => s.project.openings);
  const { updateObject, remove } = useActions();
  if (!object) return null;
  if (object.kitchen) return <KitchenInspector object={object} spec={object.kitchen} />;
  if (object.kind === 'person') return <PersonInspector object={object} />;
  if (object.kind === 'tree') return <TreeInspector object={object} />;
  if (object.kind === 'stair') return <StairInspector object={object} />;
  const set = (patch: Partial<SceneObject>) => updateObject(id, patch);
  const styled = object.kind === 'table' && object.catalogId && object.catalogId !== 'table';
  const frame = { title: t(styled ? `catalog.${object.catalogId}` : `object.${object.kind}`), onRemove: () => remove({ type: 'object', id }) };
  if (object.kind === 'curtain') {
    const windows = openings.filter((o) => o.kind === 'window').map((o, i) => ({ value: o.id, label: t('object.windowOption', { n: i + 1, wall: o.wall + 1 }) }));
    return (
      <InspectorFrame {...frame}>
        <SelectField label={t('object.attachTo')} value={object.attachTo ?? ''} options={windows} onChange={(attachTo) => set({ attachTo })} />
        <p className="readout">{t('object.curtainNote')}</p>
        <p className="readout">{t('object.curtainDust')}</p>
      </InspectorFrame>
    );
  }
  if (object.kind === 'vent') {
    const wall = object.mount === 'wall', diameter = editor.vent.diameterM as [number, number];
    return (
      <InspectorFrame {...frame}>
        <SelectField label={t('vent.outlet')} value={object.outlet ?? 'attic'} options={(['attic', 'roof'] as const).map((value) => ({ value, label: t(`vent.outlet.${value}`) }))} onChange={(outlet) => set({ outlet })} />
        {object.outlet === 'roof' ? <NumberField label={t('vent.duct')} help={t('help.vent.duct')} value={object.ductM ?? editor.vent.ductM} range={LIMITS.ductM} step={0.5} unit={t('unit.m')} onChange={(ductM) => set({ ductM })} /> : null}
        <SelectField label={t('vent.mount')} value={wall ? 'wall' : 'ceiling'} options={(['ceiling', 'wall'] as const).map((value) => ({ value, label: t(`vent.mount.${value}`) }))} onChange={(mount) => set({ mount })} />
        <NumberField label={t('vent.diameter')} value={object.size[0]} range={diameter} step={LIMITS.inputStepM} unit={t('unit.m')} onChange={(d) => set({ size: [d, object.size[1], object.size[2]] })} />
        <Vec3Field prefix="pos" value={object.pos} range={POSITION_RANGE} onChange={(pos) => set({ pos })} />
        <p className="readout">{t('vent.note')}</p>
      </InspectorFrame>
    );
  }
  const shelfId = editor.shelf.catalogId, seat = object.kind === 'sofa' || object.kind === 'bench', niche = object.recessed === true, snapped = niche || object.kind === 'bench' || object.kind === 'dresser', cornered = object.kind === 'bench' && object.corner !== undefined;
  return (
    <InspectorFrame {...frame}>
      {object.kind === 'wardrobe' ? (
        <SelectField
          label={t('object.wardrobeType')} value={object.catalogId === shelfId ? shelfId : 'wardrobe'}
          options={[{ value: 'wardrobe', label: t('object.wardrobeDoors') }, { value: shelfId, label: t('object.wardrobeShelf') }]}
          onChange={(catalogId) => set({ catalogId })}
        />
      ) : null}
      {object.kind === 'wardrobe' ? <CheckField label={t('object.recessed')} checked={niche} onChange={(recessed) => set({ recessed })} /> : null}
      {seat ? (
        <SelectField label={t('object.shape')} value={object.corner ?? 'straight'} options={SHAPES.map((value) => ({ value, label: t(`shape.${value}`) }))} onChange={(shape) => set({ corner: shape === 'straight' ? undefined : shape })} />
      ) : null}
      {seat && object.corner ? <NumberField label={t('object.seatM')} value={object.seatM ?? editor.parts[object.kind as 'sofa' | 'bench'].seatM} range={editor.corner.seatM as [number, number]} step={0.02} unit={t('unit.m')} onChange={(seatM) => set({ seatM })} /> : null}
      {object.kind === 'sofa' || object.kind === 'carpet' ? (
        <SelectField
          label={t('object.style')} value={object.catalogId === STYLE[object.kind] ? STYLE[object.kind] : object.kind}
          options={[object.kind, STYLE[object.kind]].map((value) => ({ value, label: t(`style.${value}`) }))}
          onChange={(catalogId) => set({ catalogId })}
        />
      ) : null}
      {object.flowM3h !== undefined ? (
        <NumberField label={t('object.flow')} help={t('help.object.flow')} value={object.flowM3h} range={LIMITS.purifierM3h} step={10} unit={t('unit.m3h')} onChange={(flowM3h) => set({ flowM3h })} />
      ) : null}
      {cornered ? null : <Vec3Field prefix="pos" value={object.pos} range={POSITION_RANGE} onChange={(pos) => set({ pos })} />}
      {snapped ? <p className="readout">{t(niche ? 'object.recessedNote' : cornered ? 'object.benchCorner' : `object.${object.kind}Wall`)}</p> : <RotField value={object.rotY} onChange={(rotY) => set({ rotY })} />}
      <Vec3Field prefix="size" value={object.size} range={LIMITS.objectSizeM} onChange={(size) => set({ size })} />
      {object.kind === 'carpet' || object.kind === 'plant' ? <p className="readout">{t(`object.${object.kind}Note`)}</p> : null}
    </InspectorFrame>
  );
}
