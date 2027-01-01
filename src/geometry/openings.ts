import editor from '../../config/editor.json';
import { windowFor } from '../catalog';
import { LIMITS, type NoticeCode, type Opening, type Project, type Vec2, type WindowChambers } from '../contracts';
import { clamp, roundM, snapM, type Wall } from './shape';

const EPS = 1e-6;
export interface Sash { from: number; to: number; opens: boolean; hingeEnd: boolean } // from / to: along the wall, m

export function sashesOf(o: Opening): Sash[] {
  const count = o.kind === 'window' ? Math.max(1, Math.ceil(o.width / editor.render.sashMaxM - EPS)) : 1, w = o.width / count;
  return Array.from({ length: count }, (_, i) => ({ from: o.offset + i * w, to: o.offset + (i + 1) * w, opens: i % 2 === 0, hingeEnd: i > 0 && i === count - 1 }));
}

export const openWidth = (o: Opening): number => sashesOf(o).reduce((sum, q) => sum + (q.opens ? ((q.to - q.from) * o.openPercent) / 100 : 0), 0);

export function openAt(o: Opening, s: number): boolean {
  return sashesOf(o).some((q) => {
    const len = ((q.to - q.from) * o.openPercent) / 100;
    return q.opens && s >= q.from - EPS && s < q.to - EPS && (q.hingeEnd ? s > q.to - len + EPS : s < q.from + len - EPS);
  });
}

// When the window depth changes, the profile follows it (left alone if the chambers are given explicitly)
export function withProfile(o: Opening, patch: Partial<Opening>): Partial<Opening> {
  if (o.kind !== 'window' || patch.depthM === undefined || patch.chambers !== undefined) return patch;
  const made = windowFor(clamp(patch.depthM, LIMITS.frameDepthM));
  return made.chambers === (o.chambers ?? 3) ? patch : { ...made, ...patch };
}

export function sanitizeOpening(o: Opening, walls: Wall[]): Opening {
  const wall = Math.min(walls.length - 1, Math.max(0, Math.round(o.wall)));
  const width = roundM(clamp(o.width, LIMITS.openingWidthM));
  const height = roundM(clamp(o.height, LIMITS.openingHeightM));
  const sill = o.kind === 'door' ? 0 : roundM(clamp(o.sill, LIMITS.sillM));
  const { from, to } = walls[wall]; // openings stay on the straight part of the wall
  const low = Math.ceil(from * 100 - EPS) / 100, offset = roundM(clamp(o.offset, [low, Math.max(low, Math.floor((to - width) * 100 + EPS) / 100)]));
  const gap = o.kind === 'door' && o.gapCm !== undefined ? { gapCm: Math.round(clamp(o.gapCm, LIMITS.gapCm) * 10) / 10, gapFrom: o.gapFrom ?? 'room' } : {};
  const made: Opening = { ...o, wall, width, height, sill, offset, openPercent: Math.round(clamp(o.openPercent, LIMITS.percent)), ...gap };
  if (o.chambers !== undefined) made.chambers = Math.round(clamp(o.chambers, [1, 5])) as WindowChambers;
  if (o.depthM !== undefined) made.depthM = Math.round(clamp(o.depthM, LIMITS.frameDepthM) * 1000) / 1000;
  return made;
}

export function openingError(o: Opening, roomHeight: number, walls: Wall[], others: Opening[]): NoticeCode | null {
  const wall = walls[o.wall];
  if (!wall) return 'openingNoRoom';
  if (o.offset < wall.from - EPS || o.offset + o.width > wall.to + EPS || o.sill + o.height > roomHeight + EPS) return 'openingNoRoom';
  const hit = others.some((b) => b.id !== o.id && b.wall === o.wall && o.offset < b.offset + b.width - EPS && b.offset < o.offset + o.width - EPS);
  return hit ? 'openingOverlap' : null;
}

export function openingsError(project: Project, walls: Wall[]): NoticeCode | null {
  for (const o of project.openings) {
    const code = openingError(o, project.room.height, walls, project.openings);
    if (code) return code;
  }
  return null;
}

export function findSlot(walls: Wall[], openings: Opening[], width: number): { wall: number; offset: number } | null {
  for (const wall of walls) {
    const taken = openings.filter((o) => o.wall === wall.index).sort((a, b) => a.offset - b.offset);
    let start = wall.from;
    for (const edge of [...taken.map((o) => [o.offset, o.offset + o.width]), [wall.to, wall.to]]) {
      const gap = edge[0] - start;
      if (gap >= width - EPS) {
        const centered = snapM(start + (gap - width) / 2);
        return { wall: wall.index, offset: roundM(clamp(centered, [start, edge[0] - width])) };
      }
      start = edge[1];
    }
  }
  return null;
}

export function wallPoint(wall: Wall, along: number, inward = 0): Vec2 {
  return [wall.a[0] + wall.t[0] * along + wall.n[0] * inward, wall.a[1] + wall.t[1] * along + wall.n[1] * inward];
}

export function alongWall(wall: Wall, x: number, z: number): number {
  return (x - wall.a[0]) * wall.t[0] + (z - wall.a[1]) * wall.t[1];
}
