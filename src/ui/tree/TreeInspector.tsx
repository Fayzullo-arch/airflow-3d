import { LIMITS, type SceneObject, type Vec3 } from '../../contracts';
import { t } from '../../i18n';
import { seasonOf } from '../../tree/crown';
import { InspectorFrame, POSITION_RANGE, RotField } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';

const num = (value: number, digits = 1) => value.toFixed(digits).replace('.', ',');
const ROWS = [['feels', 'feelsC', 'shadeFeelsC'], ['air', 'airC', 'shadeAirC'], ['ground', 'groundC', 'shadeGroundC']] as const;

export function TreeInspector({ object }: { object: SceneObject }) {
  const { updateObject, remove } = useActions(), id = object.id, shade = useUiState((s) => s.stats.shade), season = useUiState((s) => seasonOf(s.project.env.month ?? 1));
  const move = (axis: 0 | 2, value: number) => updateObject(id, { pos: object.pos.map((v, k) => (k === axis ? value : v)) as Vec3 });
  return (
    <InspectorFrame title={t('object.tree')} onRemove={() => remove({ type: 'object', id })}>
      {shade ? (
        <table className="shade-table">
          <thead><tr><td /><th scope="col">{t('tree.sun')}</th><th scope="col">{t('tree.shade')}</th></tr></thead>
          <tbody>
            {ROWS.map(([key, sun, dark]) => <tr key={key}><th scope="row">{t(`tree.${key}`)}</th><td>{num(shade[sun])} °C</td><td>{num(shade[dark])} °C</td></tr>)}
          </tbody>
        </table>
      ) : <p className="readout">{t('tree.noSun')}</p>}
      {shade ? <p className="readout">{t('tree.effect', { pct: num(shade.blockedPct, 0), w: num(shade.windowW, 0), c: num(shade.wallC) })}</p> : null}
      <NumberField label={t('tree.height')} value={object.size[1]} range={LIMITS.treeM} step={0.1} unit={t('unit.m')} onChange={(h) => updateObject(id, { size: [object.size[0], h, object.size[2]] })} />
      <div className="field-row">
        <NumberField label={`${t('pos.x')}, ${t('unit.m')}`} value={object.pos[0]} range={POSITION_RANGE} step={LIMITS.inputStepM} unit={t('unit.m')} onChange={(x) => move(0, x)} />
        <NumberField label={`${t('pos.z')}, ${t('unit.m')}`} value={object.pos[2]} range={POSITION_RANGE} step={LIMITS.inputStepM} unit={t('unit.m')} onChange={(z) => move(2, z)} />
      </div>
      <RotField value={object.rotY} onChange={(rotY) => updateObject(id, { rotY })} />
      <p className="readout">{t(`tree.season.${season}`)} {t('tree.move')}</p>
    </InspectorFrame>
  );
}
