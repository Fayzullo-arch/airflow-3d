import editor from '../../config/editor.json';
import type { CornerSide, Heater, Rot, TvInch, Vec2, Vec3 } from '../contracts';

export interface Box { min: Vec3; max: Vec3 }
export type Placed = { pos: Vec3; size: Vec3; rotY: Rot };

export function footprint(size: Vec3, rotY: Rot): Vec2 {
  return rotY === 90 || rotY === 270 ? [size[2], size[0]] : [size[0], size[2]];
}

export function boxOf({ pos, size, rotY }: Placed): Box {
  const [ex, ez] = footprint(size, rotY);
  return { min: [pos[0] - ex / 2, pos[1], pos[2] - ez / 2], max: [pos[0] + ex / 2, pos[1] + size[1], pos[2] + ez / 2] };
}

export interface Part { size: Vec3; at: Vec3 } // ob'ekt ichida: at = bo'lak markazi (x, z) va pastki y, m
export const isShelf = (o: { kind: string; catalogId?: string }): boolean => o.kind === 'wardrobe' && o.catalogId === editor.shelf.catalogId;

export function shelfParts([w, h, d]: Vec3): Part[] {
  const { boardM: b, pitchM, backM } = editor.shelf;
  const inner = w - 2 * b, gaps = Math.max(1, Math.round((h - 2 * b) / pitchM)), pitch = (h - 2 * b) / gaps;
  const parts: Part[] = [
    { size: [b, h, d], at: [-w / 2 + b / 2, 0, 0] },
    { size: [b, h, d], at: [w / 2 - b / 2, 0, 0] },
    { size: [inner, b, d], at: [0, 0, 0] },
    { size: [inner, b, d], at: [0, h - b, 0] },
    { size: [inner, h - 2 * b, backM], at: [0, b, -d / 2 + backM / 2] },
  ];
  for (let k = 1; k < gaps; k++) parts.push({ size: [inner, b, d - backM], at: [0, b + k * pitch - b / 2, backM / 2] });
  return parts;
}

const corners = (w: number, d: number, size: Vec3, inset: number): Part[] =>
  [-1, 1].flatMap((sx) => [-1, 1].map((sz): Part => ({ size, at: [sx * (w / 2 - inset), 0, sz * (d / 2 - inset)] })));

type Shaped = { kind: string; catalogId?: string; size: Vec3; corner?: CornerSide; seatM?: number };

// Burchakli o'rindiq: orqasi -z va (left) -x tomonda; s = har qism chuqurligi. corner yo'q bo'lsa to'g'ri.
function runs([w, h, d]: Vec3, corner: CornerSide | undefined, s: number, q: { back: number; arm: number; seatTop: number; armTop: number; leg: number }): Part[] {
  const { back, arm, seatTop, armTop, leg } = q, seat = seatTop - leg, sit = s - back;
  if (!corner) return [{ size: [w, h, back], at: [0, 0, -d / 2 + back / 2] }, { size: [w, seat, d - back], at: [0, leg, back / 2] }];
  const m = corner === 'left' ? 1 : -1;
  const parts: Part[] = [
    { size: [w, h - leg, back], at: [0, leg, -d / 2 + back / 2] },
    { size: [back, h - leg, d - back], at: [m * (-w / 2 + back / 2), leg, back / 2] },
    { size: [w - back - arm, seat, sit], at: [(m * (back - arm)) / 2, leg, -d / 2 + back + sit / 2] },
    { size: [sit, seat, d - s - arm], at: [m * (-w / 2 + back + sit / 2), leg, (s - arm) / 2] },
  ];
  if (arm > 0) parts.push({ size: [arm, armTop - leg, sit], at: [m * (w / 2 - arm / 2), leg, -d / 2 + back + sit / 2] }, { size: [sit, armTop - leg, arm], at: [m * (-w / 2 + back + sit / 2), leg, d / 2 - arm / 2] });
  return parts;
}

export function objectParts(o: Shaped): Part[] | null {
  const [w, h, d] = o.size, small = Math.min(w, d);
  if (isShelf(o)) return shelfParts(o.size);
  if (o.kind === 'table') {
    const p = editor.parts.table, low = editor.parts.coffee, top = Math.min(p.topM, h * p.topShare), leg = Math.min(p.legM, small * p.legShare), inset = Math.min(p.insetM, small * p.insetShare);
    const shelf: Part[] = o.catalogId === editor.styles.tableCoffee && h > low.shelfY * 2 ? [{ size: [w - 2 * inset, low.shelfM, d - 2 * inset], at: [0, low.shelfY, 0] }] : [];
    return [{ size: [w, top, d], at: [0, h - top, 0] }, ...corners(w, d, [leg, h - top, leg], inset), ...shelf];
  }
  if (o.kind === 'chair') {
    const p = editor.parts.chair, top = h * p.seatShare;
    return [{ size: [w, p.seatM, d], at: [0, top - p.seatM, 0] }, { size: [w, h - top, p.backM], at: [0, top, -d / 2 + p.backM / 2] }, ...corners(w, d, [p.legM, top - p.seatM, p.legM], p.insetM)];
  }
  if (o.kind === 'dresser') {
    const p = editor.parts.dresser, body = h - p.bodyM < p.mirrorMinM ? h : p.bodyM, base: Part = { size: [w, body, d], at: [0, 0, 0] };
    return body === h ? [base] : [base, { size: [w * p.mirrorShare, h - body, p.mirrorM], at: [0, body, -d / 2 + p.mirrorM / 2] }];
  }
  if (o.kind === 'plant') {
    const p = editor.parts.plant, pot = small * p.potShare, potH = Math.min(p.potM, h / 2); // barglari havoni to'smaydi
    return [{ size: [pot, potH, pot], at: [0, 0, 0] }, { size: [p.stemM, h * p.stemShare - potH, p.stemM], at: [0, potH, 0] }];
  }
  if (o.kind === 'bench') {
    const p = editor.parts.bench;
    return runs(o.size, o.corner, o.seatM ?? d, { back: p.backM, arm: 0, seatTop: p.seatY, armTop: 0, leg: 0 });
  }
  if (o.kind === 'sofa' || o.kind === 'armchair') {
    const p = editor.parts[o.kind], fabric = o.catalogId === editor.styles.sofaFabric;
    const arm = Math.min(p.armM, w * p.armShare), back = Math.min(p.backM, d * p.backShare), leg = fabric ? 0 : Math.min(p.legM, h * p.legShare);
    const seatTop = h * p.seatShare, armTop = h * p.armTop[fabric ? 'fabric' : 'leather'], seatD = d - back;
    if (o.corner) return runs(o.size, o.corner, o.seatM ?? editor.parts.sofa.seatM, { back: p.backM, arm, seatTop, armTop, leg });
    const parts: Part[] = [
      { size: [w, h - leg, back], at: [0, leg, -d / 2 + back / 2] },
      { size: [w - 2 * arm, seatTop - leg, seatD], at: [0, leg, back / 2] },
      { size: [arm, armTop - leg, seatD], at: [-w / 2 + arm / 2, leg, back / 2] },
      { size: [arm, armTop - leg, seatD], at: [w / 2 - arm / 2, leg, back / 2] },
    ];
    return leg > 0 ? [...parts, ...corners(w, d, [p.footM, leg, p.footM], p.footInsetM)] : parts;
  }
  if (o.kind === 'bed') {
    const p = editor.parts.bed, leg = h * p.legShare, top = h * p.topShare;
    return [
      { size: [w, top - leg, d - p.headM], at: [0, leg, p.headM / 2] },
      { size: [w, h * p.headShare, p.headM], at: [0, 0, -d / 2 + p.headM / 2] },
      ...corners(w, d, [p.legM, leg, p.legM], p.legM),
    ];
  }
  return null;
}

export function partBox({ pos, rotY }: Placed, part: Part): Box {
  const [x, y, z] = part.at, [sx, sy, sz] = part.size;
  const [cx, cz] = rotY === 90 ? [z, -x] : rotY === 180 ? [-x, -z] : rotY === 270 ? [-z, x] : [x, z];
  const [ex, ez] = footprint([sx, sy, sz], rotY);
  return { min: [pos[0] + cx - ex / 2, pos[1] + y, pos[2] + cz - ez / 2], max: [pos[0] + cx + ex / 2, pos[1] + y + sy, pos[2] + cz + ez / 2] };
}


export function cornerBoxes(o: Placed & { corner?: CornerSide; seatM?: number }): Box[] {
  if (!o.corner) return [boxOf(o)];
  const [w, h, d] = o.size, s = o.seatM ?? d, m = o.corner === 'left' ? 1 : -1;
  return [{ size: [w, h, s], at: [0, 0, -d / 2 + s / 2] }, { size: [s, h, d - s], at: [m * (-w / 2 + s / 2), 0, s / 2] }].map((p) => partBox(o, p as Part));
}

export interface TvLayout { panel: Vec3; panelY: number; stand: Vec3 | null; size: Vec3; powerW: number }
export function tvLayout(inch: TvInch, stand: boolean): TvLayout {
  const t = editor.tv, diag = inch * 0.0254, unit = diag / Math.hypot(16, 9), panel: Vec3 = [16 * unit + 2 * t.bezelM, 9 * unit + 2 * t.bezelM, t.panelM], powerW = t.powerW[String(inch) as keyof typeof t.powerW];
  if (!stand) return { panel, panelY: 0, stand: null, size: [panel[0], panel[1], t.wallDepthM], powerW };
  const base: Vec3 = [Math.max(t.standMinM, panel[0] * t.standShare), t.standH, t.standD];
  return { panel, panelY: base[1] + t.footM, stand: base, size: [Math.max(base[0], panel[0]), base[1] + t.footM + panel[1], base[2]], powerW };
}

// Isitgich bo'laklari: heat = issiqlik beradigan qism, body = oddiy qattiq qism (tumba, osma)
export function heaterParts(h: Heater): { heat: Part[]; body: Part[] } | null {
  const [w, height, d] = h.size;
  if (h.kind === 'tv') {
    const tv = tvLayout(h.tvInch ?? 55, h.stand !== false);
    return { heat: [{ size: tv.panel, at: [0, tv.panelY, 0] }], body: tv.stand ? [{ size: tv.stand, at: [0, 0, 0] }] : [] };
  }
  if (h.kind === 'lamp') return { heat: [{ size: [w, height * editor.lamp.bodyShare, d], at: [0, 0, 0] }], body: [] };
  return null;
}
