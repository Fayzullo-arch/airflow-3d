import { windowFor, windowTightM, type WindowProfile } from '../../catalog';
import type { Opening } from '../../contracts';
import { t } from '../../i18n';
import { DepthGrip, Stage, VIEW, type Depth, type Level } from './Scene';

const { inner: X } = VIEW.window, TOP = 16, FW = 54, FH = 38, TILT = 0.2; // front face: right of X, width FW, height FH; tilt TILT
const LANES = [[27, 12], [2, 8], [2, 24], [27, 29]], ORDER = [1, 0, 2, 3], GAP = [2.4, 1.6, 1, 0.6, 0], AIR = [2.6, 2.2, 1.8, 1.4]; // air paths: which joint they enter through
const levelOf = (chambers: number): Level => (chambers === 5 ? 0 : chambers > 2 ? 1 : 2);
const uniform = <T,>(list: T[]): T | null => (list.length && list.every((v) => v === list[0]) ? list[0] : null);

// Profile from the dragged depth or from the saved windows; mixed = different in the group
export interface WindowLook extends WindowProfile { mixed: boolean; level: Level; word: string }
export function windowLook(list: Opening[], depth: Depth): WindowLook {
  const chambers = uniform(list.map((o) => o.chambers ?? 3)), glazing = uniform(list.map((o) => o.glazing)), known = !depth.moved && chambers && glazing;
  const made = known ? { chambers, glazing } : windowFor(depth.m), mixed = !depth.moved && !chambers;
  return { ...made, mixed, level: levelOf(made.chambers), word: t(mixed ? 'level.window.mixed' : `level.window.${made.chambers}`) };
}

// Window seen at an angle from inside the room: left side = its depth, outdoor air passes or turns back at the joints
function WindowShape({ chambers, px }: { chambers: number; px: number }) {
  const open = LANES.length + 1 - chambers, lift = TILT * px, sash = (x: number) => (
    <g key={x} transform={`translate(${x} 3.5)`}>
      <rect className="cut-seam" x="-0.6" y="-0.6" width="24.2" height="32.2" style={{ strokeWidth: GAP[chambers - 1] }} />
      <rect className="cut-frame" width="23" height="31" rx="0.8" /><rect className="cut-glass" x="2.8" y="2.8" width="17.4" height="25.4" />
      <path className="cut-glare" d="M5.5 19 14 6M9 22.5l8-12" />
    </g>
  );
  const lanes = LANES.map(([u, v], k) => {
    return { k, passes: k < open, x: X + u, y: TOP + v - TILT * u, back: X - px - 1.5, hit: TOP - lift + 4 + 8 * ORDER[k] };
  });
  return (
    <>
      {lanes.map((l) => (l.passes
        ? <path key={l.k} className="cut-wisp cut-air" style={{ strokeWidth: AIR[chambers - 1] }} d={`M${l.back - 18} ${l.hit - 3.6}l22 4.4`} />
        : <g key={l.k} className="cut-air stop"><path className="cut-wisp" d={`M${l.back - 18} ${l.hit - 3.6}l14 2.8`} /><path className="cut-stop" d={`M${l.back - 1.2} ${l.hit - 3}v5`} /></g>))}
      <path className="cut-side" d={`M${X} ${TOP}v${FH}l${-px} ${-lift}v${-FH}z`} />
      {Array.from({ length: chambers - 1 }, (_, k) => { const s = ((k + 1) * px) / chambers; return <path key={k} className="cut-rib" d={`M${X - s} ${TOP - TILT * s}v${FH}`} />; })}
      <path className="cut-top" d={`M${X} ${TOP}l${-px} ${-lift} ${FW} ${-TILT * FW} ${px} ${lift}z`} />
      <g transform={`matrix(1 ${-TILT} 0 1 ${X} ${TOP})`}>
        <rect className="cut-frame" width={FW} height={FH} />{sash(3.3)}{sash(27.7)}
        {chambers === 5 ? <path className="cut-gasket" d="M2.9 3.1h48.2v31.8h-48.2zM27 3.1v31.8" /> : null}
        <path className="cut-lever" d="M29.1 17v7M29.1 17.6h4" />
      </g>
      <path className="cut-sill" d={`M${X} ${TOP + FH}l${FW} ${-TILT * FW} 7 1.7v2.2l${-FW} ${TILT * FW}-7-1.7z`} />
      {lanes.filter((l) => l.passes).map((l) => (
        <g key={l.k} className="cut-air in" style={{ strokeWidth: AIR[chambers - 1] }}>
          {['cut-halo', 'cut-wisp'].map((name) => <path key={name} className={name} d={`M${l.x} ${l.y}l8 2q15 3.6 18 12`} />)}
          <path d={`M${l.x + 22.3} ${l.y + 11.8}l3.7 2.2 1.6-4`} />
        </g>
      ))}
    </>
  );
}

export function WindowCut({ look, depth }: { look: WindowLook; depth: Depth }) {
  return <DepthGrip depth={depth}><Stage part="window" px={depth.px} level={look.level} knobY={TOP + FH - 5 - TILT * depth.px}><WindowShape chambers={look.chambers} px={depth.px} /></Stage></DepthGrip>;
}

// In the right panel: a large live picture, state, note and meaning of the marks
export function WindowFigure({ look, depth }: { look: WindowLook; depth: Depth }) {
  return (
    <figure className="cut-figure">
      <WindowCut look={look} depth={depth} />
      <figcaption>
        <b>{look.mixed ? t('profile.mixed') : `${depth.now} ${depth.unit} · ${look.word}`}</b>{look.mixed ? null : t(`profile.note.${look.chambers}`)} {look.level ? t('profile.tightFrom', { mm: Math.round(windowTightM * 1000) }) : null}
        <span className="cut-keys">{(['air', 'seal'] as const).map((key) => <i key={key} className={key}>{t(`cut.${key}`)}</i>)}</span>
      </figcaption>
    </figure>
  );
}
