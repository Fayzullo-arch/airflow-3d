import { useRef, type ReactNode } from 'react';
import editor from '../../../config/editor.json';
import { LIMITS } from '../../contracts';
import { t } from '../../i18n';
import { Entry, Grip } from '../dock/parts';
import { clampTo, parseAmount, useDraft } from '../env/dial';
import { useUiState } from '../hooks';

// Picture: outside on the left, room on the right; the inner face stays at x = inner, the width is proportional to the thickness (least at the thinnest, span at the thickest)
export const INNER = 74, FLOOR = 56;
const H = 64, FACE = ['M-4 2q4 4.5 8 0', 'M-3.5 3.2h7', 'M-4.5 4q1.1-2.4 2.2 0t2.3 0 2.3 0 2.2 0'], FLAKES = [[7, 8, 0], [14, 20, -1.4], [6, 33, -2.6]];
export type Level = 0 | 1 | 2; // 0 warm, 1 medium, 2 lets the cold through
export type Part = keyof typeof editor.roomDock.part;
const RANGE = { window: LIMITS.frameDepthM, door: LIMITS.frameDepthM, wall: LIMITS.wallThicknessM }, UNIT = { window: 'unit.mm', door: 'unit.mm', wall: 'unit.cm' } as const;
const solid = ([lo, hi]: readonly [number, number]) => ({ w: 112, inner: INNER, least: (56 * lo) / hi, span: 56 });
export const VIEW = { window: { w: 144, inner: 60, least: 5, span: 33 }, door: solid(RANGE.door), wall: solid(RANGE.wall) };
const scaleOf = (part: Part) => { const { least, span } = VIEW[part], [lo, hi] = RANGE[part], k = (span - least) / (hi - lo); return { px: (m: number) => least + (m - lo) * k, m: (px: number) => lo + (px - least) / k }; };
export const pxOf = (part: Part, m: number) => scaleOf(part).px(m);

export interface Depth { part: Part; label: string; m: number; moved: boolean; px: number; level: Level; shown: string; now: number; typed: number; unit: string; limits: [number, number]; drag(px: number): void; nudge(dir: 1 | -1): void; tap(dir: 1 | -1): void; type(shown: number): void; flush(): void }
export function useDepth({ part, stored, mixed, onCommit }: { part: Part; stored: number; mixed?: boolean; onCommit(m: number): void }): Depth {
  const cfg = editor.roomDock.part[part], range = RANGE[part], draft = useDraft(stored, onCommit), m = draft.value, now = Math.round(m * cfg.perM);
  const fit = (v: number) => clampTo(Number((Math.round(v / cfg.step) * cfg.step).toFixed(6)), range);
  return {
    part, label: t(`roomDock.depth.${part}`), m, moved: m !== stored, px: pxOf(part, m), level: m < cfg.levels[0] ? 2 : m < cfg.levels[1] ? 1 : 0, shown: `${mixed && m === stored ? '~' : ''}${now}`, now, typed: mixed ? NaN : now,
    unit: t(UNIT[part]), limits: [Math.round(range[0] * cfg.perM), Math.round(range[1] * cfg.perM)],
    drag: (px) => draft.set(fit(scaleOf(part).m(px))), nudge: (dir) => draft.set(fit(m + dir * cfg.step)), tap: (dir) => onCommit(fit(stored + dir * cfg.tap)), type: (v) => onCommit(v / cfg.perM), flush: draft.flush,
  };
}

export function DepthGrip({ depth, children }: { depth: Depth; children: ReactNode }) {
  const held = useRef(0), { w, inner } = VIEW[depth.part], at = (x: number) => inner - ((x + 1) / 2) * w;
  return (
    <Grip className={`cut-grip ${depth.part}`} label={depth.label} hint={t('roomDock.drag', { label: depth.label })} text={`${depth.shown} ${depth.unit}`} now={depth.now} range={depth.limits}
      onGrab={(x) => { held.current = depth.px - at(x); }} onMove={(x) => depth.drag(at(x) + held.current)} onStep={depth.nudge} onDone={depth.flush}>
      {children}
    </Grip>
  );
}

const sign = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
export function Stepper({ depth, onHint }: { depth: Depth; onHint(text: string): void }) {
  const [lo, hi] = depth.limits;
  return (
    <div className="cut-step">
      <button type="button" disabled={depth.now <= lo} aria-label={`${depth.label}: ${t('roomDock.thinner')}`} title={t('roomDock.thinner')} onClick={() => depth.tap(-1)}>{sign('M5 12h14')}</button>
      <Entry label={depth.label} shown={depth.shown} value={depth.typed} limits={[`${lo}`, `${hi}`]} parse={(text) => parseAmount(text, depth.limits, 1)} onCommit={depth.type} onHint={onHint} />
      <small>{depth.unit}</small>
      <button type="button" disabled={depth.now >= hi} aria-label={`${depth.label}: ${t('roomDock.thicker')}`} title={t('roomDock.thicker')} onClick={() => depth.tap(1)}>{sign('M5 12h14M12 5v14')}</button>
    </div>
  );
}

// Outdoor air flow: passes the gap and pours down in the room
export function Wisp({ from, y, to, thin }: { from: [number, number]; y: number; to: [number, number]; thin?: boolean }) {
  const [x0, y0] = from, [x1, y1] = to, flat = Math.abs(y1 - y) < 1;
  return (
    <g className={thin ? 'cut-air thin' : 'cut-air'}>
      <path className="cut-wisp" d={`M${x0} ${y0}Q${x0 + 8} ${y} ${x0 + 14} ${y}H${INNER + 2}Q${x1} ${y} ${x1} ${y1}`} />
      <path d={flat ? `M${x1 - 2.4} ${y1 - 2.2}L${x1} ${y1}l-2.4 2.2` : `M${x1 - 2.6} ${y1 - 2.6}L${x1} ${y1}l2.6-2.6`} />
    </g>
  );
}

interface StageProps { part: Part; px: number; level: Level; knobY?: number; children: ReactNode }
export function Stage({ part, px, level, knobY = 27, children }: StageProps) {
  const hot = useUiState((s) => s.project.env.outdoorTempC > s.project.env.indoorStartC), { w, inner } = VIEW[part], outer = inner - px, mid = inner - px / 2;
  return (
    <svg className={`cut l${level}${hot ? ' hot' : ''}`} viewBox={`0 0 ${w} ${H}`} aria-hidden="true">
      <rect className="cut-out" width={mid} height={FLOOR} /><rect className="cut-in" x={mid} width={w - mid} height={FLOOR} />
      {hot ? <g className="cut-sun" transform="translate(9 11)"><circle r="4" />{[0, 45, 90, 135].map((a) => <path key={a} d="M0-6V-8M0 6V8" transform={`rotate(${a})`} />)}</g>
        : FLAKES.map(([x, y, delay]) => <g key={x} transform={`translate(${x} ${y})`}><g className="cut-flake" style={{ animationDelay: `${delay}s` }}>{[0, 60, 120].map((a) => <path key={a} d="M0-2.6V2.6" transform={`rotate(${a})`} />)}</g></g>)}
      {children}
      <g transform={`translate(${w - 13} 13)`}><g className="cut-face"><circle r="8.5" /><path d={FACE[level]} /><path className="eyes" d="M-3-2.4v.1M3-2.4v.1" /></g></g>
      <path className="cut-size" d={`M${outer} 58v5M${inner} 58v5M${outer} 60.5H${inner}`} />
      <g transform={`translate(${outer} ${knobY})`}><g className="cut-knob"><circle r="6.5" /><path d="M-1.5-2.5-4 0l2.5 2.5M1.5-2.5 4 0 1.5 2.5" /></g></g>
      <g className="cut-words"><text x="2" y="62">{t('cut.out')}</text><text x={w - 2} y="62" textAnchor="end">{t('cut.in')}</text></g>
    </svg>
  );
}
