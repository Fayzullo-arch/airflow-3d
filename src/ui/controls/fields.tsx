import { useId, useState, type ReactNode } from 'react';
import editor from '../../../config/editor.json';
import { LIMITS, type Rot, type Vec3 } from '../../contracts';
import { t } from '../../i18n';
import { Icon, type IconName } from '../shell/Toolbar';
import { NumberField } from './NumberField';

export const LENGTH_RANGE = [LIMITS.minWallM, LIMITS.areaM2[1] / LIMITS.minWallM] as const;
export const POSITION_RANGE = [-LENGTH_RANGE[1], LENGTH_RANGE[1]] as const;
const ROTATIONS: Rot[] = [0, 90, 180, 270];
const AXES = ['x', 'y', 'z'] as const;

export function SelectField<T extends string | number>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange(value: T): void }) {
  const id = useId();
  const pick = (raw: string) => props.options.find((o) => String(o.value) === raw);
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <select id={id} value={String(props.value)} onChange={(e) => { const o = pick(e.target.value); if (o) props.onChange(o.value); }}>
        {props.options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Vec3Field({ prefix, value, range, onChange }: { prefix: string; value: Vec3; range: readonly [number, number]; onChange(value: Vec3): void }) {
  return (
    <div className="field-row">
      {AXES.map((axis, i) => (
        <NumberField
          key={axis} label={`${t(`${prefix}.${axis}`)}, ${t('unit.m')}`} value={value[i]} range={range} step={LIMITS.inputStepM} unit={t('unit.m')}
          onChange={(v) => onChange(value.map((old, j) => (j === i ? v : old)) as Vec3)}
        />
      ))}
    </div>
  );
}

export function RotField({ value, onChange }: { value: Rot; onChange(value: Rot): void }) {
  return <SelectField label={t('field.rotY')} value={value} options={ROTATIONS.map((r) => ({ value: r, label: `${r}°` }))} onChange={onChange} />;
}

function readClosed(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(editor.panels.key) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function useCollapsible(id: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => !readClosed().includes(id));
  const toggle = () => {
    const closed = readClosed().filter((other) => other !== id);
    setOpen(!open);
    try {
      localStorage.setItem(editor.panels.key, JSON.stringify(open ? [...closed, id] : closed));
    } catch {
      return;
    }
  };
  return [open, toggle];
}

export function Card({ id, title, icon, children }: { id: string; title: string; icon: IconName; children: ReactNode }) {
  const [open, toggle] = useCollapsible(id);
  return (
    <section className={open ? 'card' : 'card closed'} aria-label={title}>
      <h3>
        <button type="button" className="card-toggle" aria-expanded={open} aria-controls={`card-${id}`} title={t(open ? 'panel.collapse' : 'panel.expand')} onClick={toggle}>
          <Icon name={icon} />
          <span>{title}</span>
          <Icon name="chevron" />
        </button>
      </h3>
      {open ? <div className="card-body" id={`card-${id}`}>{children}</div> : null}
    </section>
  );
}

export function InspectorFrame({ title, onRemove, children }: { title: string; onRemove?(): void; children: ReactNode }) {
  return (
    <div className="inspector">
      <h3>{title}</h3>
      {children}
      {onRemove ? <button type="button" className="danger" onClick={onRemove}>{t('action.remove')}</button> : null}
    </div>
  );
}
