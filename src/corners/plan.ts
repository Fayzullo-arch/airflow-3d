import type { Opening, Project, Vec2 } from '../contracts';
import { boundsOf, outlineOf, roomCorners, roomWalls } from '../geometry/shape';
import { wallPoint } from '../geometry/openings';

// Small plan of the room for the panel (m, seen from above): outline, openings and the place of each corner number
export interface CornerPlan { box: [number, number, number, number]; outline: string; openings: { id: string; kind: Opening['kind']; line: string }[]; marks: { at: Vec2; r: number }[] }

const line = (points: Vec2[]) => `M${points.map(([x, z]) => `${x.toFixed(3)} ${z.toFixed(3)}`).join('L')}`;

export function cornerPlan({ room, openings }: Pick<Project, 'room' | 'openings'>, edge: number): CornerPlan {
  const points = outlineOf(room), { minX, maxX, minZ, maxZ } = boundsOf(points), walls = roomWalls(room), pad = edge * Math.max(maxX - minX, maxZ - minZ);
  const marks = roomCorners(room).map((c, i, all) => {
    const prev = walls[(i + all.length - 1) % all.length], next = walls[i], m = Math.hypot(prev.n[0] + next.n[0], prev.n[1] + next.n[1]), mid = c.arc[(c.arc.length - 1) / 2], k = (pad * 0.55) / m;
    return { at: [mid[0] - (prev.n[0] + next.n[0]) * k, mid[1] - (prev.n[1] + next.n[1]) * k] as Vec2, r: c.r };
  });
  return {
    box: [minX - pad, minZ - pad, maxX - minX + 2 * pad, maxZ - minZ + 2 * pad], outline: `${line(points)}Z`, marks,
    openings: openings.map((o) => ({ id: o.id, kind: o.kind, line: line([wallPoint(walls[o.wall], o.offset, 0), wallPoint(walls[o.wall], o.offset + o.width, 0)]) })),
  };
}
