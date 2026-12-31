import editor from '../../config/editor.json';
import { LIMITS, type PersonPose, type Project, type Rot, type SceneObject, type Vec2, type Vec3 } from '../contracts';
import { findFreeSpot, fits, sanitizePlaced } from '../geometry/objects';
import { roundM } from '../geometry/shape';
import { partBox } from '../placement/parts';
import { isPerson, poseOf, poseSize } from './body';

const cfg = editor.person, P = editor.parts;
export interface Seat { host: string; index: number; pose: 'sit' | 'sleep'; pos: Vec3; rotY: Rot }
interface Spot { pose: 'sit' | 'sleep'; x: number; z: number; y: number; yaw: Rot }

// Places in the furniture's frame: its back at -z, a sitting person faces yaw, a lying one has the head at -z (yaw 0)
function spotsOf(o: SceneObject): Spot[] {
  const [w, h, d] = o.size, [, , long] = poseSize('sleep'), [, , deep] = poseSize('sit');
  const line = (from: number, to: number) => { const n = Math.max(1, Math.floor((to - from) / cfg.pitchM + 1e-6)), step = (to - from) / n; return Array.from({ length: n }, (_, k) => from + step * (k + 0.5)); };
  if (o.kind === 'bed') {
    const y = h * P.bed.topShare, n = w >= cfg.bedTwoM ? 2 : 1, head = -d / 2 + P.bed.headM + cfg.pillowM + long / 2;
    return Array.from({ length: n }, (_, k): Spot => ({ pose: 'sleep', x: (k - (n - 1) / 2) * (w / n), z: Math.min(head, d / 2 - long / 2), y, yaw: 0 }));
  }
  if (o.kind === 'chair') return [{ pose: 'sit', x: 0, z: -d / 2 + P.chair.backM + deep / 2 - 0.025, y: Math.max(0, h * P.chair.seatShare - cfg.seatY), yaw: 0 }];
  if (o.kind !== 'sofa' && o.kind !== 'bench' && o.kind !== 'armchair') return [];
  const sofa = o.kind !== 'bench', p = P[o.kind === 'armchair' ? 'armchair' : 'sofa'], back = sofa ? Math.min(p.backM, o.corner ? Infinity : d * p.backShare) : P.bench.backM, arm = sofa ? Math.min(p.armM, w * p.armShare) : 0;
  const top = sofa ? h * p.seatShare : P.bench.seatY, y = Math.max(0, top - cfg.seatY), sit = (x: number, z: number, yaw: Rot): Spot => ({ pose: 'sit', x, z, y, yaw }), z0 = -d / 2 + back + deep / 2 - 0.025;
  if (!o.corner) {
    const list = line(-w / 2 + arm, w / 2 - arm).map((x) => sit(x, z0, 0));
    if (sofa && w - 2 * arm >= long) list.push({ pose: 'sleep', x: 0, z: -d / 2 + back + poseSize('sleep')[0] / 2, y: top, yaw: 90 });
    return list;
  }
  const m = o.corner === 'left' ? 1 : -1, s = o.seatM ?? P[sofa ? 'sofa' : 'bench'].seatM;
  return [
    ...line(-w / 2 + s, w / 2 - arm).map((x) => sit(m * x, z0, 0)),
    ...line(-d / 2 + s, d / 2 - arm).map((z) => sit(m * (-w / 2 + back + deep / 2 - 0.025), z, m > 0 ? 90 : 270)),
  ];
}

export function seatsOf(o: SceneObject): Seat[] {
  if (o.recessed) return [];
  return spotsOf(o).map((q, index) => {
    const at = partBox(o, { size: [0, 0, 0], at: [q.x, q.y, q.z] }).min;
    return { host: o.id, index, pose: q.pose, pos: [roundM(at[0]), roundM(at[1]), roundM(at[2])], rotY: ((o.rotY + q.yaw) % 360) as Rot };
  });
}

const free = (o: SceneObject): SceneObject => { const next = { ...o }; delete next.attachTo; delete next.seat; return next; };
const seated = (o: SceneObject, seat: Seat): SceneObject => ({ ...o, attachTo: seat.host, seat: seat.index, pos: seat.pos, rotY: seat.rotY, size: poseSize(seat.pose) });
function openSeats(project: Project, id: string, pose: PersonPose): Seat[] {
  const taken = new Set(project.objects.filter((o) => isPerson(o) && o.id !== id && o.attachTo).map((o) => `${o.attachTo}:${o.seat}`));
  return pose === 'stand' ? [] : project.objects.flatMap(seatsOf).filter((s) => s.pose === pose && !taken.has(`${s.host}:${s.index}`));
}
const nearest = (list: Seat[], x: number, z: number): Seat | null => list.reduce<Seat | null>((best, s) => (!best || Math.hypot(s.pos[0] - x, s.pos[2] - z) < Math.hypot(best.pos[0] - x, best.pos[2] - z) ? s : best), null);

// If the furniture is moved or deleted: the person moves with it; if the place is gone they become free (on the floor, in a free place)
export function followSeats(project: Project, points: Vec2[]): Project {
  if (!project.objects.some((o) => isPerson(o) && o.attachTo)) return project;
  let next = project;
  for (const o of project.objects) {
    if (!isPerson(o) || !o.attachTo) continue;
    const host = project.objects.find((h) => h.id === o.attachTo), seat = host && seatsOf(host).find((s) => s.index === o.seat && s.pose === poseOf(o));
    const rest = { ...next, objects: next.objects.filter((q) => q.id !== o.id) };
    const moved = seat ? seated(o, seat) : settle(rest, points, free({ ...o, pos: [o.pos[0], 0, o.pos[2]] }));
    next = { ...next, objects: next.objects.map((q) => (q.id === o.id ? moved ?? q : q)) };
  }
  return next;
}

function settle(rest: Project, points: Vec2[], o: SceneObject): SceneObject | null {
  if (fits(rest, points, o)) return o;
  const pos = findFreeSpot(rest, points, o, true);
  return pos && { ...o, pos };
}

export function newPerson(project: Project, points: Vec2[], id: string, pose: PersonPose): SceneObject | null {
  if (project.objects.filter(isPerson).length >= LIMITS.people) return null;
  const draft: SceneObject = { id, kind: 'person', pose, pos: [0, 0, 0], rotY: 0, size: poseSize(pose) }, seat = openSeats(project, id, pose)[0];
  return seat ? seated(draft, seat) : settle(project, points, draft);
}

// When dragged close to a free place they sit / lie down by themselves, away from it they stand up; when the posture changes the nearest place is looked for
export function movePerson(project: Project, points: Vec2[], o: SceneObject, patch: Partial<SceneObject>): SceneObject {
  const pose = patch.pose ?? poseOf(o), changed = pose !== poseOf(o), rest = { ...project, objects: project.objects.filter((q) => q.id !== o.id) };
  const next = free(sanitizePlaced({ ...o, ...(patch.pos ? { pos: patch.pos } : {}), ...(patch.rotY === undefined ? {} : { rotY: patch.rotY }), pose, size: poseSize(pose) }));
  if (patch.rotY !== undefined && o.attachTo && !patch.pos && !changed) return o;
  if (patch.pos || changed) {
    const seat = nearest(openSeats(project, o.id, pose), next.pos[0], next.pos[2]);
    if (seat && Math.hypot(seat.pos[0] - next.pos[0], seat.pos[2] - next.pos[2]) <= cfg.snapM * (changed ? 2 : 1)) return seated(next, seat);
  }
  const loose = { ...next, pos: [next.pos[0], 0, next.pos[2]] as Vec3 };
  return changed || o.attachTo ? settle(rest, points, loose) ?? o : loose;
}
