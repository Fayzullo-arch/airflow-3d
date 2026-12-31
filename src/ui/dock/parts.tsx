import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { t } from '../../i18n';
import { clampTo, parseAmount, type Typed } from '../env/dial';

const vars = (v: Record<string, string | number>) => v as CSSProperties;
interface GripProps { label: string; text: string; now: number; range: readonly [number, number]; vertical?: boolean; className: string; style?: CSSProperties; hint?: string; onGrab?(x: number, y: number): void; onMove(x: number, y: number): void; onStep(dir: 1 | -1): void; onDone(): void; children: ReactNode }

export function Grip({ label, text, now, range, vertical, className, style, hint, onGrab, onMove, onStep, onDone, children }: GripProps) {
  const tell = (event: PointerEvent<HTMLDivElement>, to: (x: number, y: number) => void) => {
    const r = event.currentTarget.getBoundingClientRect();
    to(((event.clientX - r.left) / r.width) * 2 - 1, ((event.clientY - r.top) / r.height) * 2 - 1);
  };
  const key = (event: KeyboardEvent) => {
    const dir = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    event.preventDefault();
    onStep(dir);
  };
  return (
    <div className={`env-grip ${className}`} style={style} role="slider" tabIndex={0} aria-label={label} title={hint} aria-valuetext={text} aria-valuenow={now} aria-valuemin={range[0]} aria-valuemax={range[1]} aria-orientation={vertical ? 'vertical' : undefined}
      onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); tell(event, onGrab ?? onMove); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) tell(event, onMove); }}
      onPointerUp={onDone} onPointerCancel={onDone} onKeyDown={key} onKeyUp={onDone} onBlur={onDone}>
      {children}
    </div>
  );
}

interface TubeProps { label: string; text: string; now: number; range: readonly [number, number]; share: number; mark?: number; onShare(share: number): void; onStep(dir: 1 | -1): void; onDone(): void }
export function Tube({ share, mark, onShare, ...grip }: TubeProps) {
  return (
    <Grip className="env-thermo" vertical style={vars({ '--share': clampTo(share, [0, 1]) })} onMove={(_, y) => onShare(clampTo((1 - y) / 2, [0, 1]))} {...grip}>
      <span className="env-thermo-fill" />{mark === undefined ? null : <span className="env-thermo-mark" style={vars({ '--at': clampTo(mark, [0, 1]) })} />}<span className="env-thermo-knob" />
    </Grip>
  );
}

interface EntryProps { label: string; shown: string; value: number; limits: [string, string]; wrong?: string; className?: string; parse(text: string): Typed | null; onCommit(value: number): void; onHint(text: string): void }
export function Entry({ label, shown, value, limits: [min, max], wrong, className, parse, onCommit, onHint }: EntryProps) {
  const [text, setText] = useState<string | null>(null), cancel = useRef(false);
  const done = () => {
    const typed = cancel.current || text === null || text === shown ? undefined : parse(text);
    cancel.current = false;
    setText(null);
    if (typed === undefined) return;
    onHint(typed === null ? wrong ?? t('field.notNumber') : typed.clamped ? t('field.clamped', { min, max }) : '');
    if (typed && typed.value !== value) onCommit(typed.value);
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.stopPropagation();
    cancel.current = event.key === 'Escape';
    event.currentTarget.blur();
  };
  return (
    <input className={`env-entry ${className ?? ''}`} type="text" inputMode="decimal" autoComplete="off" spellCheck={false} aria-label={label} title={t('envDock.type', { label })} value={text ?? shown}
      onFocus={(event) => { onHint(''); setText(shown); event.currentTarget.select(); }} onChange={(event) => setText(event.target.value)} onBlur={done} onKeyDown={key} />
  );
}

interface EndsProps { label: string; shown: string; value: number; unit: string; range: readonly [number, number]; step: number; top: ReactNode; bottom: ReactNode; onCommit(value: number): void; onHint(text: string): void }
export function Ends({ unit, range, step, top, bottom, ...entry }: EndsProps) {
  return (
    <div className="env-ends">
      {top}
      <div className="env-value"><Entry {...entry} limits={[`${range[0]}`, `${range[1]}`]} parse={(text) => parseAmount(text, range, step)} /><small>{unit}</small></div>
      {bottom}
    </div>
  );
}
