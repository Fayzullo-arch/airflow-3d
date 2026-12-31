import editor from '../../../config/editor.json';
import { LIMITS, type Room } from '../../contracts';
import { clampTo } from '../env/dial';
import { FLOOR, INNER, Wisp, pxOf } from './Scene';

const LOOSE = pxOf('wall', LIMITS.wallThicknessM[0]), TIGHT = pxOf('wall', editor.roomDock.tightM), ROW = 9, BRICK = 15;

export function DoorShape({ px, gapCm }: { px: number; gapCm: number }) {
  const x = INNER - px, bottom = gapCm > 0 ? 49 - Math.min(5, gapCm) : 51.5, low = (bottom + 52) / 2;
  return (
    <>
      <path className="cut-floor" d={`M0 52H112V${FLOOR}H0z`} />
      {gapCm > 0 ? <Wisp thin from={[x - 15, low]} y={low} to={[92, low]} /> : null}
      <rect className="cut-wood" x={x} y="-2" width={px} height={bottom + 2} />
      {[0.3, 0.55, 0.8].map((k) => <path key={k} className="cut-grain" d={`M${x + px * k} 0q1.5 12 0 24t0 ${bottom - 24}`} />)}
      <path className="cut-lever" d={`M${INNER + 1.4} 26v9M${INNER + 1.4} 30h6`} />
    </>
  );
}

export function WallShape({ px, material }: { px: number; material: Room['wallMaterial'] }) {
  const x = INNER - px, loose = clampTo((TIGHT - px) / (TIGHT - LOOSE), [0, 1]), cracks = Math.round(loose * loose * 3 + (loose > 0.15 ? 0.6 : 0)), rows = Math.ceil(FLOOR / ROW);
  return (
    <>
      <path className="cut-floor" d={`M${INNER} 52H112V${FLOOR}H${INNER}z`} />
      <rect className={`cut-wall ${material}`} x={x} y="0" width={px} height={FLOOR} />
      <path className="cut-mortar" d={Array.from({ length: rows }, (_, k) => {
        const joints = Array.from({ length: Math.ceil(px / BRICK) + 1 }, (_, i) => INNER - i * BRICK - (k % 2 ? BRICK / 2 : 0)).filter((at) => at > x + 1 && at < INNER - 1);
        return `${k ? `M${x} ${k * ROW}H${INNER}` : ''}${material === 'brick' ? joints.map((at) => `M${at} ${k * ROW}v${ROW}`).join('') : ''}`;
      }).join('')} />
      {Array.from({ length: cracks }, (_, k) => {
        const y = 40 - k * 13;
        return <g key={k}><path className="cut-crack" d={`M${x} ${y}l${px * 0.3}-3 ${px * 0.25} 5 ${px * 0.45}-3`} /><Wisp from={[x - 15, y - 4]} y={y} to={[91 - k * 4, y + 9]} thin={cracks < 2} /></g>;
      })}
    </>
  );
}
