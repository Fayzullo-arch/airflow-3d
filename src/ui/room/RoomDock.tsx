import type { ReactNode } from 'react';
import editor from '../../../config/editor.json';
import { LIMITS, type Opening, type OpeningGroup } from '../../contracts';
import { t } from '../../i18n';
import { AnnexCard } from '../annex/AnnexCard';
import { DepthGrip, Stage, Stepper, useDepth, type Depth, type Level } from '../cuts/Scene';
import { DoorShape, WallShape } from '../cuts/SolidCuts';
import { WindowCut, windowLook } from '../cuts/WindowCuts';
import { Ends, Tube } from '../dock/parts';
import { clampTo, useDraft } from '../env/dial';
import { useActions, useUiState } from '../hooks';
import { Climate } from './Climate';

const cfg = editor.roomDock, KINDS: Opening['kind'][] = ['window', 'door'];
const mean = (list: number[]) => list.reduce((s, v) => s + v, 0) / list.length;
const GLYPH = { window: 'M4 3h16v18H4zM12 3v18M4 12h16', door: 'M6 2h12v20H6zM14.5 12v1.5', wall: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 9.7v4.6M9 14.3V19' } as const;
const icon = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

interface GroupProps { kind: Opening['kind']; list: Opening[]; onHint(text: string): void }
function Swing({ kind, list, onHint }: GroupProps) {
  const { updateOpenings } = useActions(), stored = Math.round(mean(list.map((o) => o.openPercent))), mixed = list.some((o) => o.openPercent !== list[0].openPercent), max = LIMITS.percent[1];
  const open = useDraft(stored, (openPercent) => updateOpenings(kind, { openPercent })), label = t(`roomDock.open.${kind}`), shown = `${mixed && open.value === stored ? '~' : ''}${open.value}`;
  return (
    <div className="room-swing">
      <Tube label={label} text={`${shown} %`} now={open.value} range={LIMITS.percent} share={open.value / max} onShare={(v) => open.set(Math.round((v * max) / cfg.openStep) * cfg.openStep)} onStep={(d) => open.set(clampTo(open.value + d * cfg.openStep, LIMITS.percent))} onDone={open.flush} />
      <Ends label={label} shown={shown} value={mixed ? NaN : stored} unit="%" range={LIMITS.percent} step={1} onCommit={(openPercent) => updateOpenings(kind, { openPercent })} onHint={onHint}
        top={<button type="button" className="room-end" title={t('roomDock.openAll')} aria-label={t('roomDock.openAll')} onClick={() => updateOpenings(kind, { openPercent: max })}>{icon(kind === 'window' ? 'M12 4v16M12 4 4 7v10l8 3M12 4l8 3v10l-8 3' : 'M5 3h14v18H5zM5 3l9 4v14l-9 0')}</button>}
        bottom={<button type="button" className="room-end" title={t('roomDock.closeAll')} aria-label={t('roomDock.closeAll')} onClick={() => updateOpenings(kind, { openPercent: 0 })}>{icon(GLYPH[kind])}</button>} />
    </div>
  );
}

function Station({ part, count, level, word, children }: { part: keyof typeof GLYPH; count?: number; level: Level | null; word?: string; children: ReactNode }) {
  const openings = useUiState((s) => s.project.openings), selection = useUiState((s) => s.selection), { select } = useActions();
  const group: OpeningGroup | null = selection.type === 'openings' ? selection.kind : null, on = (kind: Opening['kind']) => group === 'all' || group === kind;
  const toggle = () => {
    const next = KINDS.filter((k) => (k === part ? !on(k) : on(k)) && openings.some((o) => o.kind === k));
    select(next.length ? { type: 'openings', kind: next.length === 2 ? 'all' : next[0] } : { type: 'room' });
  };
  const name = <>{icon(GLYPH[part])}<b>{t(`roomDock.${part}`)}</b></>, what = part === 'wall' ? '' : t('roomDock.mark', { what: t(`roomDock.pick.${part}`, { n: count ?? 0 }) });
  return (
    <section className="env-gauge room-station" aria-label={t(`roomDock.${part}`)}>
      <header>
        {part === 'wall' ? <span className="room-title">{name}</span> : <button type="button" className="room-title" aria-pressed={on(part)} aria-label={what} title={what} onClick={toggle}>{name}<i>{count}</i></button>}
        <span className={`room-level l${level ?? 1}`}>{word ?? t(`level.${part}.${level ?? 1}`)}</span>
      </header>
      <div className="room-row">{children}</div>
    </section>
  );
}

const DepthCard = ({ depth, onHint, children }: { depth: Depth; onHint(text: string): void; children: ReactNode }) => <div className={`cut-card ${depth.part}`}>{children}<Stepper depth={depth} onHint={onHint} /></div>;
const DepthCut = ({ depth, onHint, children }: { depth: Depth; onHint(text: string): void; children: ReactNode }) => (
  <DepthCard depth={depth} onHint={onHint}><DepthGrip depth={depth}><Stage part={depth.part} px={depth.px} level={depth.level}>{children}</Stage></DepthGrip></DepthCard>
);

export function useOpeningDepth(kind: Opening['kind'], list: Opening[], onCommit: (depthM: number) => void): Depth {
  const depths = list.map((o) => o.depthM ?? editor.opening[kind].depthM);
  return useDepth({ part: kind, stored: depths.length ? mean(depths) : editor.opening[kind].depthM, mixed: depths.some((d) => d !== depths[0]), onCommit });
}

function Windows({ list, onHint }: { list: Opening[]; onHint(text: string): void }) {
  const { updateOpenings } = useActions(), depth = useOpeningDepth('window', list, (depthM) => updateOpenings('window', { depthM })), look = windowLook(list, depth);
  return <Station part="window" count={list.length} level={look.level} word={look.word}><Swing kind="window" list={list} onHint={onHint} /><DepthCard depth={depth} onHint={onHint}><WindowCut look={look} depth={depth} /></DepthCard></Station>;
}

function Doors({ list, onHint }: { list: Opening[]; onHint(text: string): void }) {
  const { updateOpenings } = useActions(), depth = useOpeningDepth('door', list, (depthM) => updateOpenings('door', { depthM }));
  return <Station part="door" count={list.length} level={depth.level}><Swing kind="door" list={list} onHint={onHint} /><DepthCut depth={depth} onHint={onHint}><DoorShape px={depth.px} gapCm={Math.max(...list.map((o) => o.gapCm ?? 0))} /></DepthCut></Station>;
}

function Walls({ onHint }: { onHint(text: string): void }) {
  const stored = useUiState((s) => s.project.room.wallThickness), material = useUiState((s) => s.project.room.wallMaterial), { updateRoom } = useActions(), depth = useDepth({ part: 'wall', stored, onCommit: (wallThickness) => updateRoom({ wallThickness }) });
  return <Station part="wall" level={depth.level}><DepthCut depth={depth} onHint={onHint}><WallShape px={depth.px} material={material} /></DepthCut></Station>;
}

export function RoomDock({ onHint }: { onHint(text: string): void }) {
  const openings = useUiState((s) => s.project.openings), windows = openings.filter((o) => o.kind === 'window'), doors = openings.filter((o) => o.kind === 'door');
  return (
    <div className="env-gauges room-gauges">
      {windows.length ? <Windows list={windows} onHint={onHint} /> : <p className="env-gauge room-none">{t('roomDock.none.window')}</p>}
      {doors.length ? <Doors list={doors} onHint={onHint} /> : <p className="env-gauge room-none">{t('roomDock.none.door')}</p>}
      <Walls onHint={onHint} />
      <Climate group="heating" onHint={onHint} />
      <Climate group="cooling" onHint={onHint} />
      <AnnexCard />
    </div>
  );
}
