import physics from '../../../config/physics.json';
import type { PersonPose, SceneObject } from '../../contracts';
import { t } from '../../i18n';
import { InspectorFrame, POSITION_RANGE, RotField, Vec3Field } from '../controls/fields';
import { useActions, useUiState } from '../hooks';
import { AirChip, breathText } from './AirPanel';

const POSES: [PersonPose, string][] = [
  ['stand', 'M9.5 4.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M12 7v8M7.5 13l1-5h7l1 5M9.5 22l1-7h3l1 7'],
  ['sit', 'M7.5 5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M10 8v7h6v6M10 11h5M6 9v12M6 17h10'],
  ['sleep', 'M4 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M10 13.5h10.5M2 17h20M2 8v12M22 14v6M14 5h4l-4 4h4'],
];

export function PersonInspector({ object }: { object: SceneObject }) {
  const { updateObject, remove } = useActions(), id = object.id, pose = object.pose ?? 'stand', { heatW, co2Lh } = physics.airq.person;
  const host = useUiState((s) => s.project.objects.find((o) => o.id === object.attachTo)), air = useUiState((s) => s.stats.air?.people.find((p) => p.id === id));
  return (
    <InspectorFrame title={t('object.person')} onRemove={() => remove({ type: 'object', id })}>
      <div className="pose-row" role="group" aria-label={t('person.pose')}>
        {POSES.map(([value, icon]) => (
          <button key={value} type="button" aria-pressed={value === pose} onClick={() => updateObject(id, { pose: value })}>
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{t(`person.${value}`)}
          </button>
        ))}
      </div>
      <div className="air-person"><b>{t('person.air')}</b><AirChip air={air} />{air ? <span className="comfort-detail">{breathText(air)}</span> : null}</div>
      <p className="readout">{host ? t('person.on', { host: t(`object.${host.kind}`) }) : t(pose === 'stand' ? 'person.free' : pose === 'sit' ? 'person.chair' : 'person.mat')}</p>
      <p className="readout">{t('person.gives', { heat: heatW[pose], co2: String(co2Lh[pose]).replace('.', ',') })}</p>
      <Vec3Field prefix="pos" value={object.pos} range={POSITION_RANGE} onChange={(pos) => updateObject(id, { pos })} />
      {host ? null : <RotField value={object.rotY} onChange={(rotY) => updateObject(id, { rotY })} />}
    </InspectorFrame>
  );
}
