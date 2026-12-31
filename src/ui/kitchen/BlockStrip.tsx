import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { LIMITS, type CornerSide, type KitchenBlock, type KitchenModule } from '../../contracts';
import { t } from '../../i18n';

export const BLOCKS: KitchenBlock[] = ['fridge', 'sink', 'hob', 'drawers', 'cabinet'];
const ICON: Record<KitchenBlock, string> = {
  fridge: 'M6 2h12v20H6z M6 9h12 M9 5v2 M9 12v4',
  sink: 'M3 12h18v8H3z M8 12v3h8v-3 M12 12V6a3 3 0 0 1 5 0v1',
  hob: 'M3 12h18v9H3z M6 15h12v4H6z M7 9v3 M12 9v3 M17 9v3 M5 3h14l-2 4H7z',
  drawers: 'M4 4h16v17H4z M4 10h16 M4 15h16 M10 7h4 M10 12.5h4 M10 18h4',
  cabinet: 'M4 4h16v17H4z M12 4v17 M10 12h.5 M13.5 12h.5',
};
const STEP = 0.05, MOVE_PX = 5;
export function BlockIcon({ kind }: { kind: KitchenBlock }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[kind]} /></svg>;
}

export function reorder(list: KitchenModule[], from: number, to: number): KitchenModule[] {
  const next = [...list], [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

interface StripProps { label: string; blocks: KitchenModule[]; selected: number; corner?: CornerSide; onSelect(index: number): void; onChange(blocks: KitchenModule[], selected: number): void }
type Hold = { index: number; x: number; mode: 'move' | 'size'; dx: number };

export function BlockStrip({ label, blocks, selected, corner, onSelect, onChange }: StripProps) {
  const row = useRef<HTMLDivElement>(null), [hold, setHold] = useState<Hold | null>(null), total = blocks.reduce((s, b) => s + b.w, 0);
  const metre = () => (row.current ? row.current.clientWidth / (total || 1) : 1);
  const width = (w: number) => Number(Math.min(LIMITS.kitchenBlockM[1], Math.max(LIMITS.kitchenBlockM[0], Math.round(w / STEP) * STEP)).toFixed(2));
  const sized = (h: Hold) => width(blocks[h.index].w + h.dx / metre());
  const target = (h: Hold) => {
    const starts = blocks.map((_, i) => blocks.slice(0, i).reduce((s, b) => s + b.w, 0)), centre = starts[h.index] + blocks[h.index].w / 2 + h.dx / metre();
    return Math.max(0, starts.filter((s, i) => i !== h.index && s + blocks[i].w / 2 < centre).length);
  };
  const down = (event: PointerEvent, index: number, mode: Hold['mode']) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect(index);
    setHold({ index, x: event.clientX, mode, dx: 0 });
  };
  const move = (event: PointerEvent) => { if (hold && event.currentTarget.hasPointerCapture(event.pointerId)) setHold({ ...hold, dx: event.clientX - hold.x }); };
  const up = () => {
    if (!hold) return;
    setHold(null);
    if (Math.abs(hold.dx) < MOVE_PX) return;
    if (hold.mode === 'size') { const w = sized(hold); if (w !== blocks[hold.index].w) onChange(blocks.map((b, i) => (i === hold.index ? { ...b, w } : b)), hold.index); return; }
    const to = target(hold);
    if (to !== hold.index) onChange(reorder(blocks, hold.index, to), to);
  };
  const key = (event: KeyboardEvent, index: number) => {
    const dir = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    event.preventDefault();
    if (event.shiftKey) return onChange(blocks.map((b, i) => (i === index ? { ...b, w: width(b.w + dir * STEP) } : b)), index);
    const to = index + dir;
    if (to < 0 || to >= blocks.length) return;
    onChange(reorder(blocks, index, to), to);
    (row.current?.children[to] as HTMLElement | undefined)?.focus();
  };
  const slot = hold?.mode === 'move' && Math.abs(hold.dx) >= MOVE_PX ? target(hold) : -1;
  return (
    <div className="k-strip-row">
      {corner === 'left' ? <span className="k-corner" title={t('kitchen.corner')} /> : null}
      <div ref={row} className="k-strip" role="group" aria-label={label}>
        {blocks.map((b, i) => {
          const held = hold?.index === i ? hold : null, w = held?.mode === 'size' ? sized(held) : b.w;
          return (
            <div key={i} role="button" tabIndex={0} aria-pressed={selected === i} aria-label={`${t(`kitchen.${b.kind}`)}, ${Math.round(w * 100)} ${t('unit.cm')}`} title={t('kitchen.blockHint', { name: t(`kitchen.${b.kind}`) })}
              className={`k-block ${b.kind}${selected === i ? ' on' : ''}${held?.mode === 'move' && slot >= 0 ? ' held' : ''}${slot === i && !held ? ' slot' : ''}`}
              style={{ flexGrow: w, transform: held?.mode === 'move' ? `translateX(${held.dx}px)` : undefined }}
              onPointerDown={(e) => down(e, i, 'move')} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setHold(null)} onFocus={() => onSelect(i)} onKeyDown={(e) => key(e, i)}>
              <BlockIcon kind={b.kind} />
              <small>{Math.round(w * 100)}</small>
              <span className="k-edge" onPointerDown={(e) => down(e, i, 'size')} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setHold(null)} />
            </div>
          );
        })}
      </div>
      {corner === 'right' ? <span className="k-corner" title={t('kitchen.corner')} /> : null}
    </div>
  );
}
