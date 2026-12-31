import { LIMITS, type AnnexStats, type SceneObject, type StairKind, type Vec3 } from '../../contracts';
import { t } from '../../i18n';
import { CheckField, InspectorFrame, POSITION_RANGE, SelectField } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';

const KINDS: StairKind[] = ['straight', 'turn', 'spiral'];
const num = (v: number, digits = 0) => v.toFixed(digits).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, digits ? '' : ' ');
const rowsOf = (s: AnnexStats): [string, string][] => [
  ['low', `${num(s.lowC, 1)} °C`], ['up', `${num(s.upC, 1)} °C`], ['in', `${num(s.inM3h)} ${t('unit.m3h')}`], ['out', `${num(s.outM3h)} ${t('unit.m3h')}`], ['heat', `${s.heatW > 0.5 ? '+' : ''}${num(s.heatW)} ${t('unit.w')}`],
  ['outdoor', `${num(s.outdoorM3h)} ${t('unit.m3h')}`], ['heater', `${num(s.heaterW)} ${t('unit.w')}`], ['dust', `${num(s.pm25, 1)} ${t('unit.ugm3')}`], ...(s.co2Ppm === undefined ? [] : [['co2', `${num(s.co2Ppm)} ppm`] as [string, string]]),
];

function Balance({ id }: { id: string }) {
  const stats = useUiState((s) => s.stats.annexes?.find((a) => a.id === id)), started = useUiState((s) => s.stats.step > 0);
  if (!stats || !started) return <p className="readout">{t('annex.wait')}</p>;
  return <table className="shade-table annex-table"><tbody>{rowsOf(stats).map(([key, value]) => <tr key={key}><th scope="row">{t(`annex.row.${key}`)}</th><td>{value}</td></tr>)}</tbody></table>;
}

function StairFields({ stair }: { stair: SceneObject }) {
  const { updateObject } = useActions(), set = (patch: Partial<SceneObject>) => updateObject(stair.id, patch), move = (axis: 0 | 2, value: number) => set({ pos: stair.pos.map((v, k) => (k === axis ? value : v)) as Vec3 });
  return (
    <>
      <SelectField label={t('stair.kind')} value={stair.stair ?? 'straight'} options={KINDS.map((value) => ({ value, label: t(`stair.${value}`) }))} onChange={(kind) => set({ stair: kind })} />
      <CheckField label={t('stair.flip')} checked={stair.flip === true} onChange={(flip) => set({ flip })} />
      <div className="field-row">
        <NumberField label={`${t('pos.x')}, ${t('unit.m')}`} value={stair.pos[0]} range={POSITION_RANGE} step={LIMITS.inputStepM} unit={t('unit.m')} onChange={(x) => move(0, x)} />
        <NumberField label={`${t('pos.z')}, ${t('unit.m')}`} value={stair.pos[2]} range={POSITION_RANGE} step={LIMITS.inputStepM} unit={t('unit.m')} onChange={(z) => move(2, z)} />
      </div>
      <p className="readout">{t('stair.note')}</p>
    </>
  );
}

export function StairInspector({ object }: { object: SceneObject }) {
  const { remove, select } = useActions(), annexId = object.attachTo ?? '';
  return (
    <InspectorFrame title={t('object.stair')} onRemove={() => remove({ type: 'object', id: object.id })}>
      <StairFields stair={object} />
      <Balance id={annexId} />
      <button type="button" onClick={() => select({ type: 'annex', id: annexId })}>{t('stair.toRoom')}</button>
      <p className="readout">{t('stair.removeNote')}</p>
    </InspectorFrame>
  );
}

export function AnnexInspector({ id }: { id: string }) {
  const annex = useUiState((s) => s.project.annexes?.find((a) => a.id === id)), openings = useUiState((s) => s.project.openings), stair = useUiState((s) => s.project.objects.find((o) => o.kind === 'stair')), walls = useUiState((s) => s.walls);
  const { updateAnnex, updateOpening, remove } = useActions();
  if (!annex) return null;
  const side = annex.place === 'side', shared = side ? openings.filter((o) => o.wall === annex.wall) : [];
  return (
    <InspectorFrame title={t(`annex.${annex.place}`)} onRemove={() => remove({ type: 'annex', id })}>
      <Balance id={id} />
      {side ? <SelectField label={t('annex.wall')} value={annex.wall ?? 0} options={walls.map((w, k) => ({ value: k, label: t('annex.wallOption', { n: k + 1, m: num(w.lengthM, 2) }) }))} onChange={(wall) => updateAnnex(id, { wall })} /> : null}
      {shared.map((o) => <NumberField key={o.id} label={t(`annex.open.${o.kind}`)} value={o.openPercent} range={LIMITS.percent} step={5} unit="%" onChange={(openPercent) => updateOpening(o.id, { openPercent })} />)}
      {!side && stair ? <StairFields stair={stair} /> : null}
      <NumberField label={t('annex.windows')} value={annex.windows} range={LIMITS.annexWindows} step={1} unit="" onChange={(windows) => updateAnnex(id, { windows })} />
      {annex.windows ? <NumberField label={t('annex.windowPercent')} value={annex.windowPercent} range={LIMITS.percent} step={5} unit="%" onChange={(windowPercent) => updateAnnex(id, { windowPercent })} /> : null}
      <p className="readout">{t('annex.note')}</p>
    </InspectorFrame>
  );
}
