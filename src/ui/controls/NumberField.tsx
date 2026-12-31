import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../../i18n';
import { HelpTip } from './HelpTip';

export interface NumberFieldProps {
  label: string;
  value: number;
  range: readonly [number, number];
  step: number;
  unit?: string;
  help?: string;
  disabled?: boolean;
  onChange(value: number): void;
}

const HOLD_MS = 400, REPEAT_MS = 70;

const format = (value: number, step: number): string => {
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return value.toFixed(digits).replace('.', ',');
};

export function NumberField({ label, value, range, step, unit, help, disabled, onChange }: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(format(value, step));
  const [hint, setHint] = useState('');
  const [nonce, setNonce] = useState(0);
  const latest = useRef({ value, onChange });
  const repeat = useRef<{ wait?: number; tick?: number }>({});
  useEffect(() => setText(format(value, step)), [value, step, nonce]);

  const commit = () => {
    if (text === format(value, step)) return setHint('');
    const parsed = Number(text.replace(',', '.').trim());
    if (text.trim() === '' || !Number.isFinite(parsed)) {
      setText(format(value, step));
      return setHint(t('field.notNumber'));
    }
    const [min, max] = range;
    const fixed = Math.min(max, Math.max(min, Math.round(parsed / step) * step));
    setHint(fixed !== parsed && (parsed < min || parsed > max) ? t('field.clamped', { min: format(min, step), max: format(max, step) }) : '');
    if (fixed !== value) onChange(Number(fixed.toFixed(6)));
    setNonce(nonce + 1);
  };

  latest.current = { value, onChange };
  const nudge = (dir: 1 | -1) => {
    const [min, max] = range, current = latest.current.value;
    const next = Number(Math.min(max, Math.max(min, Math.round(current / step + dir) * step)).toFixed(6));
    setHint('');
    if (next !== current) {
      latest.current.value = next;
      latest.current.onChange(next);
    }
  };
  const stop = () => {
    window.clearTimeout(repeat.current.wait);
    window.clearInterval(repeat.current.tick);
  };
  const start = (dir: 1 | -1) => {
    stop();
    nudge(dir);
    repeat.current.wait = window.setTimeout(() => { repeat.current.tick = window.setInterval(() => nudge(dir), REPEAT_MS); }, HOLD_MS);
  };
  useEffect(() => stop, []);

  return (
    <div className="field">
      <label htmlFor={id}>{label}{help ? <HelpTip text={help} /> : null}</label>
      <div className="field-input">
        <input
          id={id} type="text" inputMode="decimal" value={text} disabled={disabled}
          aria-describedby={hint ? `${id}-hint` : undefined} aria-invalid={hint !== ''}
          onChange={(e) => setText(e.target.value)} onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); nudge(e.key === 'ArrowUp' ? 1 : -1); }
          }}
        />
        <span className="stepper">
          {([1, -1] as const).map((dir) => (
            <button
              key={dir} type="button" tabIndex={-1} disabled={disabled} aria-label={t(dir > 0 ? 'field.increase' : 'field.decrease')}
              onPointerDown={(e) => { e.preventDefault(); start(dir); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
            >
              {dir > 0 ? '▲' : '▼'}
            </button>
          ))}
        </span>
        {unit ? <span className="unit">{unit}</span> : null}
      </div>
      {hint ? <p id={`${id}-hint`} className="hint">{hint}</p> : null}
    </div>
  );
}
