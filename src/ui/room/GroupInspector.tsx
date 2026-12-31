import { LIMITS, type Opening, type OpeningGroup } from '../../contracts';
import { t } from '../../i18n';
import { WindowFigure, windowLook } from '../cuts/WindowCuts';
import { Card } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';
import { useOpeningDepth } from './RoomDock';

const MM = LIMITS.frameDepthM.map((v) => Math.round(v * 1000)) as [number, number];
interface FieldsProps { list: Opening[]; onChange(patch: Partial<Opening>): void }

export function WindowTypeField({ list, onChange }: FieldsProps) {
  const depth = useOpeningDepth('window', list, (depthM) => onChange({ depthM }));
  return <WindowFigure look={windowLook(list, depth)} depth={depth} />;
}

export function DepthField({ list, onChange }: FieldsProps) {
  const [{ kind }] = list, depth = useOpeningDepth(kind, list, (depthM) => onChange({ depthM }));
  return <NumberField label={t(`roomDock.depth.${kind}`)} value={depth.now} range={MM} step={2} unit={t('unit.mm')} onChange={(mm) => onChange({ depthM: mm / 1000 })} />;
}

export function GroupInspector({ kind }: { kind: OpeningGroup }) {
  const openings = useUiState((s) => s.project.openings), { updateOpenings } = useActions();
  return (
    <div className="inspector">
      <h3>{t(`openings.${kind}`)}</h3>
      {(['window', 'door'] as const).filter((k) => kind === 'all' || kind === k).map((k) => {
        const list = openings.filter((o) => o.kind === k), [first] = list, change = (patch: Partial<Opening>) => updateOpenings(k, patch);
        if (!first) return null;
        return (
          <Card key={k} id={`openings.${k}`} title={t(`roomDock.pick.${k}`, { n: list.length })} icon="size">
            {k === 'window' ? <WindowTypeField list={list} onChange={change} /> : null}
            <NumberField label={t('opening.openPercent')} value={first.openPercent} range={LIMITS.percent} step={1} unit="%" onChange={(openPercent) => change({ openPercent })} />
            <DepthField list={list} onChange={change} />
            {k === 'door' ? <NumberField label={t('opening.gapCm')} help={t('help.opening.gap')} value={first.gapCm ?? 0} range={LIMITS.gapCm} step={0.5} unit={t('unit.cm')} onChange={(gapCm) => change({ gapCm })} /> : null}
          </Card>
        );
      })}
      <p className="readout">{t('openings.note')}</p>
    </div>
  );
}
