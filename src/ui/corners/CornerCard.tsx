import { useEffect, useRef, useState } from 'react';
import editor from '../../../config/editor.json';
import { LIMITS } from '../../contracts';
import { cornerPlan } from '../../corners/plan';
import { t } from '../../i18n';
import { Card } from '../controls/fields';
import { HelpTip } from '../controls/HelpTip';
import { NumberField } from '../controls/NumberField';
import { useActions, useUiState } from '../hooks';
import './corners.css';

const CM = 100, RANGE = LIMITS.cornerM.map((m) => m * CM) as [number, number], cm = (m: number) => Math.round(m * CM);

export function CornerCard() {
  const room = useUiState((s) => s.project.room), openings = useUiState((s) => s.project.openings), { updateRoom } = useActions();
  const plan = cornerPlan({ room, openings }, editor.rounding.planEdge), radii = plan.marks.map((m) => cm(m.r)), key = radii.join(), even = radii.every((r) => r === radii[0]);
  const [draft, setDraft] = useState<number | null>(null), [want, setWant] = useState<number[] | null>(null), [limited, setLimited] = useState<number[]>([]), shown = useRef(key), list = useRef<HTMLDivElement>(null);
  const common = draft ?? Math.max(...radii);
  // the hint belongs to the last request: an undo or another edit removes it
  useEffect(() => {
    if (want) { setLimited(want.flatMap((r, i) => (radii[i] < r ? [i] : []))); setWant(null); } else if (key !== shown.current) setLimited([]);
    shown.current = key;
  }, [want, key]);
  const apply = (next: number[]) => { updateRoom({ corners: next.map((r) => r / CM) }); setWant(next); };
  const commit = () => { if (draft !== null && !(even && draft === radii[0])) apply(radii.map(() => draft)); setDraft(null); };
  const focus = (i: number) => list.current?.querySelectorAll('input')[i]?.select();
  return (
    <Card id="room.corners" title={t('card.corners')} icon="corner">
      <div className="field">
        <div className="layer-row">
          <label htmlFor="corner-all">{t(even || draft !== null ? 'corners.all' : 'corners.mixed', { r: common })}</label>
          <HelpTip text={t('help.corners')} />
        </div>
        <input id="corner-all" type="range" min={RANGE[0]} max={RANGE[1]} step={editor.rounding.sliderCm} value={common} aria-valuetext={`${common} ${t('unit.cm')}`} onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </div>
      <svg className="corner-plan" viewBox={plan.box.join(' ')} role="group" aria-label={t('corners.plan')}>
        <path className="corner-outline" d={plan.outline} />
        {plan.openings.map((o) => <path key={o.id} className={`corner-${o.kind}`} d={o.line} />)}
        {plan.marks.map(({ at: [x, y] }, i) => (
          <g key={i} className={limited.includes(i) ? 'corner-mark limited' : 'corner-mark'} transform={`translate(${x} ${y}) scale(${Math.max(plan.box[2], plan.box[3]) / 100})`} onClick={() => focus(i)}>
            <circle r={6} /><text dy="0.35em">{i + 1}</text>
          </g>
        ))}
      </svg>
      <div className="field-pair" ref={list}>
        {radii.map((r, i) => (
          <NumberField key={i} label={t('corners.one', { n: i + 1 })} value={r} range={RANGE} step={1} unit={t('unit.cm')} onChange={(v) => apply(radii.map((old, k) => (k === i ? v : old)))} />
        ))}
      </div>
      {limited.length ? <p className="hint" role="status">{t('corners.limited', { list: limited.map((i) => `${i + 1} (${radii[i]} ${t('unit.cm')})`).join(', ') })}</p> : null}
    </Card>
  );
}
