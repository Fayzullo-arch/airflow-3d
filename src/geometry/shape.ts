import editor from '../../config/editor.json';
import { LIMITS, type CeilingShape, type Notice, type NoticeCode, type Room, type RoomShape, type ShapeKind, type Vec2 } from '../contracts';

// from .. to: the straight part between the rounded corners; run: length of the face with its halves of the two arcs
export interface Wall { index: number; a: Vec2; b: Vec2; length: number; t: Vec2; n: Vec2; from: number; to: number; run: number }
export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

const toStep = (value: number, step: number): number => Number((Math.round(value / step) * step).toFixed(6));
export const roundM = (value: number): number => toStep(value, LIMITS.inputStepM);
export const snapM = (value: number): number => toStep(value, LIMITS.snapM);
export const clamp = (value: number, [min, max]: readonly [number, number]): number => Math.min(max, Math.max(min, value));
const EPS = 1e-9;

const traced = new WeakMap<RoomShape, Vec2[]>();
// A shape given by ready corners (mirrored neighboring room): shapeToPoints returns these points
export function tracedShape(shape: RoomShape, points: Vec2[]): RoomShape {
  const made = { ...shape };
  traced.set(made, points);
  return made;
}

export function shapeToPoints(s: RoomShape): Vec2[] {
  const held = traced.get(s);
  if (held) return held;
  switch (s.kind) {
    case 'rect':
      return [[0, 0], [0, s.d], [s.w, s.d], [s.w, 0]];
    case 'L':
      return [[0, 0], [0, s.d], [s.w, s.d], [s.w, s.cutD], [s.w - s.cutW, s.cutD], [s.w - s.cutW, 0]];
    case 'T': {
      const x0 = (s.w - s.stemW) / 2, x1 = (s.w + s.stemW) / 2;
      return [[0, 0], [0, s.barD], [x0, s.barD], [x0, s.d], [x1, s.d], [x1, s.barD], [s.w, s.barD], [s.w, 0]];
    }
    case 'octagon': {
      const c = s.cut;
      return [[0, 0], [-c, c], [-c, s.d - c], [0, s.d], [s.w - 2 * c, s.d], [s.w - c, s.d - c], [s.w - c, c], [s.w - 2 * c, 0]];
    }
  }
}

export function polygonArea(points: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0] = points[i], [x1, z1] = points[(i + 1) % points.length];
    sum += x0 * z1 - x1 * z0;
  }
  return Math.abs(sum) / 2;
}

export function wallsOf(points: Vec2[]): Wall[] {
  return points.map((a, index) => {
    const b = points[(index + 1) % points.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    return { index, a, b, length, t, n: [t[1], -t[0]], from: 0, to: length, run: length };
  });
}

// Rounded corner i: arc from the end of wall i - 1 to the start of wall i; normals point into the room; bend -1 = a corner that sticks into the room
export interface Corner { at: Vec2; r: number; trim: number; center: Vec2; bend: 1 | -1; arc: Vec2[]; normals: Vec2[] }
export function cornersAt(points: Vec2[], radii: number[] = []): Corner[] {
  const walls = wallsOf(points);
  return walls.map((next, i): Corner => {
    const prev = walls[(i + walls.length - 1) % walls.length], dot = prev.n[0] * next.n[0] + prev.n[1] * next.n[1], angle = Math.acos(clamp(dot, [-1, 1])), bend = prev.t[0] * next.n[0] + prev.t[1] * next.n[1] < 0 ? 1 : -1;
    const at = next.a, r = angle > EPS ? Math.max(0, radii[i] ?? 0) : 0, k = (bend * r) / Math.max(0.2, 1 + dot), center: Vec2 = [at[0] + (prev.n[0] + next.n[0]) * k, at[1] + (prev.n[1] + next.n[1]) * k];
    if (r <= EPS) return { at, r: 0, trim: 0, center: at, bend, arc: [at], normals: [next.n] };
    const steps = 2 * Math.ceil(angle / (2 * editor.rounding.segmentRad) - EPS);
    const normals = Array.from({ length: steps + 1 }, (_, s): Vec2 => { const f = s / steps, p = Math.sin((1 - f) * angle) / Math.sin(angle), q = Math.sin(f * angle) / Math.sin(angle); return [prev.n[0] * p + next.n[0] * q, prev.n[1] * p + next.n[1] * q]; });
    return { at, r, trim: r * Math.tan(angle / 2), center, bend, normals, arc: normals.map(([x, z]): Vec2 => [center[0] - bend * r * x, center[1] - bend * r * z]) };
  });
}
export const roomCorners = (room: Room): Corner[] => cornersAt(shapeToPoints(room.shape), room.corners);
// Inner contour of the room with its rounded corners; equal to shapeToPoints when all corners are sharp
export const outlineOf = (room: Room): Vec2[] => (room.corners?.some((r) => r > 0) ? roomCorners(room).flatMap((c) => c.arc) : shapeToPoints(room.shape));
export function roomWalls(room: Room): Wall[] {
  const walls = wallsOf(shapeToPoints(room.shape));
  if (!room.corners?.some((r) => r > 0)) return walls;
  const corners = roomCorners(room), half = (c: Corner) => (c.r * (c.arc.length > 1 ? Math.atan(c.trim / c.r) : 0));
  return walls.map((w, i) => { const a = corners[i], b = corners[(i + 1) % walls.length]; return { ...w, from: a.trim, to: w.length - b.trim, run: w.length - a.trim - b.trim + half(a) + half(b) }; });
}

// Radii that fit: neighboring arcs must not meet on a wall; both shrink in the same proportion
export function fitCorners(room: Room): Room {
  const { corners, ...rest } = room, count = shapeToPoints(room.shape).length;
  if (!corners) return room;
  const same = corners.every((r) => r === corners[0]), radii = Array.from({ length: count }, (_, i) => clamp(Number(corners[i] ?? (same ? corners[0] : 0)) || 0, LIMITS.cornerM));
  const walls = wallsOf(shapeToPoints(room.shape)), trims = cornersAt(shapeToPoints(room.shape), radii).map((c) => c.trim), share = radii.map(() => 1);
  walls.forEach((w, i) => { const j = (i + 1) % count, sum = trims[i] + trims[j]; if (sum > w.length) for (const c of [i, j]) share[c] = Math.min(share[c], w.length / sum); });
  const made = radii.map((r, i) => Math.floor(r * share[i] * 100 + 1e-6) / 100);
  return made.some((r) => r > 0) ? { ...rest, corners: made } : rest;
}

export function boundsOf(points: Vec2[]): Bounds {
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

export function pointInPolygon(x: number, z: number, points: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i], [xj, zj] = points[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function defaultShape(kind: ShapeKind, w: number, d: number): RoomShape {
  switch (kind) {
    case 'rect': return { kind, w, d };
    case 'L': return { kind, w, d, cutW: roundM(w / 2), cutD: roundM(d / 2) };
    case 'T': return { kind, w, d, barD: roundM(d / 2), stemW: roundM(w / 2) };
    case 'octagon': return { kind, w, d, cut: roundM(Math.min(w, d) / 4) };
  }
}

export function roundShape<S extends RoomShape>(shape: S): S {
  const out = { ...shape } as Record<string, unknown>;
  for (const key of Object.keys(out)) if (typeof out[key] === 'number') out[key] = roundM(out[key] as number);
  return out as S;
}

export function shapeError(s: RoomShape): NoticeCode | null {
  const values = Object.values(s).filter((v): v is number => typeof v === 'number');
  if (values.some((v) => !Number.isFinite(v) || v <= 0)) return 'shapeInvalid';
  if (s.kind === 'L' && (s.cutW >= s.w - EPS || s.cutD >= s.d - EPS)) return 'shapeInvalid';
  if (s.kind === 'T' && (s.barD >= s.d - EPS || s.stemW >= s.w - EPS)) return 'shapeInvalid';
  if (s.kind === 'octagon' && (2 * s.cut >= s.w - EPS || 2 * s.cut >= s.d - EPS)) return 'shapeInvalid';
  return wallsOf(shapeToPoints(s)).some((wall) => wall.length < LIMITS.minWallM - 1e-6) ? 'wallTooShort' : null;
}

export function roomError(room: Room): Notice | null {
  const code = shapeError(room.shape);
  if (code) return { code, level: 'warn', params: { min: LIMITS.minWallM } };
  if (room.corners && JSON.stringify(fitCorners(room).corners ?? []) !== JSON.stringify(room.corners)) return { code: 'shapeInvalid', level: 'warn' };
  const [minH, maxH] = LIMITS.heightM, [minT, maxT] = LIMITS.wallThicknessM, [minA, maxA] = LIMITS.areaM2;
  if (!(room.height >= minH && room.height <= maxH) || !(room.wallThickness >= minT && room.wallThickness <= maxT)) {
    return { code: 'shapeInvalid', level: 'warn' };
  }
  const area = polygonArea(outlineOf(room));
  if (area < minA - 1e-6) return { code: 'areaTooSmall', level: 'warn', params: { min: minA } };
  if (area > maxA + 1e-6) return { code: 'areaTooLarge', level: 'warn', params: { max: maxA } };
  return ceilingError(room) ? { code: 'shapeInvalid', level: 'warn' } : null;
}

const signedArea = (points: Vec2[]): number => points.reduce((s, [x0, z0], i) => s + x0 * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * z0, 0) / 2;

export function offsetPoints(walls: Wall[], inward: number): Vec2[] {
  return walls.map((next, i) => {
    const prev = walls[(i + walls.length - 1) % walls.length];
    const k = inward / Math.max(0.2, 1 + prev.n[0] * next.n[0] + prev.n[1] * next.n[1]);
    return [next.a[0] + (prev.n[0] + next.n[0]) * k, next.a[1] + (prev.n[1] + next.n[1]) * k];
  });
}

export interface Ellipse { cx: number; cz: number; a: number; b: number }
export interface CeilingInfo { shape: CeilingShape; base: number; peak: number; inset?: Vec2[]; ellipse?: Ellipse; heightAt(x: number, z: number): number }
const cfgC = editor.ceiling;

function innerRect(points: Vec2[], kind: ShapeKind): Bounds {
  const box = boundsOf(points);
  if (kind === 'rect' || kind === 'octagon') return box;
  const xs = [...new Set(points.map((p) => p[0]))].sort((p, q) => p - q), zs = [...new Set(points.map((p) => p[1]))].sort((p, q) => p - q);
  let best = box, area = -1;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) for (let k = 0; k < zs.length; k++) for (let l = k + 1; l < zs.length; l++) {
    const r = { minX: xs[i], maxX: xs[j], minZ: zs[k], maxZ: zs[l] }, s = (r.maxX - r.minX) * (r.maxZ - r.minZ), e = 1e-6;
    if (s <= area) continue;
    const corners = [[r.minX + e, r.minZ + e], [r.maxX - e, r.minZ + e], [r.maxX - e, r.maxZ - e], [r.minX + e, r.maxZ - e]];
    if (!corners.every(([x, z]) => pointInPolygon(x, z, points))) continue;
    if (points.some(([x, z]) => x > r.minX + e && x < r.maxX - e && z > r.minZ + e && z < r.maxZ - e)) continue;
    best = r; area = s;
  }
  return best;
}

function fitted(room: Room, w: number | undefined, d: number | undefined, sample: (cx: number, cz: number, a: number, b: number) => Vec2[]): Ellipse {
  const points = outlineOf(room), r = innerRect(shapeToPoints(room.shape), room.shape.kind), cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2;
  const a = Math.min((r.maxX - r.minX) / 2 - cfgC.margin, (w ?? Infinity) / 2), b = Math.min((r.maxZ - r.minZ) / 2 - cfgC.margin, (d ?? Infinity) / 2);
  for (let s = 1; s > 0.2; s *= 0.97) if (sample(cx, cz, a * s, b * s).every(([x, z]) => pointInPolygon(x, z, points))) return { cx, cz, a: a * s, b: b * s };
  return { cx, cz, a: a * 0.2, b: b * 0.2 };
}

const ring = (cx: number, cz: number, a: number, b: number): Vec2[] =>
  Array.from({ length: cfgC.segments }, (_, k) => [cx + a * Math.cos((2 * Math.PI * k) / cfgC.segments), cz + b * Math.sin((2 * Math.PI * k) / cfgC.segments)]);
const box = (cx: number, cz: number, a: number, b: number): Vec2[] => [[cx - a, cz - b], [cx - a, cz + b], [cx + a, cz + b], [cx + a, cz - b]];
const boxEdges = (cx: number, cz: number, a: number, b: number): Vec2[] =>
  box(cx, cz, a, b).flatMap(([x, z], i, all) => [[x, z], [(x + all[(i + 1) % 4][0]) / 2, (z + all[(i + 1) % 4][1]) / 2]] as Vec2[]);

export const rectIn = (room: Room, w?: number, d?: number): Ellipse => fitted(room, w, d, boxEdges);
export const ellipseOf = (room: Room, w?: number, d?: number): Ellipse => fitted(room, w, d, ring);

function trayOutline(room: Room, shape: Extract<CeilingShape, { kind: 'tray' }>): Vec2[] {
  if (shape.w === undefined || shape.d === undefined) return cornersAt(offsetPoints(wallsOf(shapeToPoints(room.shape)), shape.inset), roomCorners(room).map((c) => (c.r > 0 ? Math.max(0, c.r - c.bend * shape.inset) : 0))).flatMap((c) => c.arc);
  const r = rectIn(room, shape.w, shape.d);
  return box(r.cx, r.cz, r.a, r.b);
}

export function ceilingOf(room: Room): CeilingInfo {
  const shape = room.ceiling ?? { kind: 'flat' }, H = room.height;
  if (shape.kind === 'flat') return { shape, base: H, peak: H, heightAt: () => H };
  const peak = H + shape.rise;
  if (shape.kind === 'tray') {
    const inset = trayOutline(room, shape);
    return { shape, base: H, peak, inset, heightAt: (x, z) => (pointInPolygon(x, z, inset) ? peak : H) };
  }
  const e = ellipseOf(room, shape.w, shape.d), dome = shape.kind === 'dome';
  return {
    shape, base: H, peak, ellipse: e,
    heightAt: (x, z) => {
      const r2 = ((x - e.cx) / e.a) ** 2 + ((z - e.cz) / e.b) ** 2;
      return r2 >= 1 ? H : H + shape.rise * (dome ? Math.sqrt(1 - r2) : 1 - Math.sqrt(r2));
    },
  };
}

export function fitCeiling(room: Room): Room {
  const c = room.ceiling;
  if (!c || c.kind === 'flat') return room;
  const rise = roundM(Math.min(clamp(c.rise, cfgC.riseM as [number, number]), Math.max(0, LIMITS.heightM[1] - room.height)));
  const size = (v: number | undefined) => (v === undefined ? {} : { v: roundM(clamp(v, cfgC.sizeM as [number, number])) });
  const w = size(c.w).v, d = size(c.d).v, dims = w !== undefined && d !== undefined ? { w, d } : {};
  const ceiling: CeilingShape = c.kind === 'tray'
    ? { kind: 'tray', rise, inset: roundM(clamp(c.inset, cfgC.insetM as [number, number])), ...dims }
    : { kind: c.kind, rise, ...dims };
  return { ...room, ceiling };
}

export function ceilingError(room: Room): NoticeCode | null {
  const c = room.ceiling;
  if (!c || c.kind === 'flat') return null;
  if (!(c.rise >= 0) || room.height + c.rise > LIMITS.heightM[1] + 1e-6) return 'shapeInvalid';
  if (c.kind !== 'tray') return null;
  const points = outlineOf(room), inset = trayOutline(room, c);
  const sameWay = Math.sign(signedArea(inset)) === Math.sign(signedArea(points)) && polygonArea(inset) >= cfgC.minTrayAreaM2;
  return sameWay && inset.every(([x, z]) => pointInPolygon(x, z, points)) ? null : 'shapeInvalid';
}
