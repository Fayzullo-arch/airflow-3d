import editor from '../../config/editor.json';
import { LIMITS, type Annex, type AnnexPlace, type NoticeCode, type Opening, type Project, type SceneObject, type Selection, type StairKind } from '../contracts';
import { fits } from '../geometry/objects';
import { findSlot } from '../geometry/openings';
import { clamp, shapeToPoints, wallsOf, type Wall } from '../geometry/shape';
import { canAttach, floorOf, sideOf, stairOf } from './plan';
import { fitStair, placeStair, snapStair, STAIRS, ventInHole } from './stairs';

type Result = { project: Project; select?: Selection } | { code: NoticeCode };
const cfg = editor.annex, wallsIn = (project: Project): Wall[] => wallsOf(shapeToPoints(project.room.shape));
const withList = (project: Project, list: Annex[]): Project => { const { annexes, ...rest } = project; void annexes; return list.length ? { ...rest, annexes: list } : rest; };

export function nextId(project: Project, prefix: string): string {
  const ids = [...project.openings, ...project.heaters, ...project.objects, ...(project.annexes ?? [])].map((item) => Number(item.id.replace(/\D/g, '')) || 0);
  return `${prefix}${Math.max(0, ...ids) + 1}`;
}

export function newOpening(project: Project, kind: Opening['kind'], wall: number, offset: number): Opening {
  const base = editor.opening[kind], extra = kind === 'window' ? { chambers: editor.opening.window.chambers as Opening['chambers'] } : { gapCm: editor.opening.door.gapCm, gapFrom: editor.opening.door.gapFrom as Opening['gapFrom'] };
  return { id: nextId(project, kind === 'window' ? 'w' : 'd'), kind, wall, offset, width: base.width, height: Math.min(base.height, project.room.height - base.sill), sill: base.sill, openPercent: 0, glazing: base.glazing as Opening['glazing'], depthM: base.depthM, ...extra };
}

function dropAnnex(project: Project, annex: Annex): Project {
  return withList({ ...project, openings: project.openings.filter((o) => o.id !== annex.door), objects: project.objects.filter((o) => o.kind !== 'stair' || o.attachTo !== annex.id) }, (project.annexes ?? []).filter((a) => a.id !== annex.id));
}

// If the shared wall has no opening, a door is added (open)
function attach(project: Project, annex: Annex & { wall: number }): Project | null {
  const joined = (door?: string) => { const { door: old, ...rest } = annex; void old; return [...(project.annexes ?? []), door ? { ...rest, door } : rest]; };
  if (project.openings.some((o) => o.wall === annex.wall)) return withList(project, joined());
  const slot = findSlot([wallsIn(project)[annex.wall]], [], editor.opening.door.width);
  if (!slot) return null;
  const door: Opening = { ...newOpening(withList(project, joined()), 'door', annex.wall, slot.offset), openPercent: cfg.doorOpen };
  return withList({ ...project, openings: [...project.openings, door] }, joined(door.id));
}

function bestWall(project: Project, walls: Wall[]): number | undefined {
  const has = (wall: number, kind: Opening['kind']) => project.openings.some((o) => o.wall === wall && o.kind === kind);
  const list = walls.filter((w) => canAttach(walls, w.index) && w.length >= editor.opening.door.width).map((w) => ({ w, score: w.length + (has(w.index, 'door') ? 100 : has(w.index, 'window') ? -100 : 0) }));
  return list.length ? list.reduce((a, b) => (b.score > a.score ? b : a)).w.index : undefined;
}

function sited(project: Project, draft: SceneObject, kinds: StairKind[]): SceneObject | null {
  const rest = { ...project, objects: project.objects.filter((o) => o.id !== draft.id) }, points = shapeToPoints(project.room.shape), up = floorOf(project)?.place === 'above';
  return placeStair(rest, draft, kinds, wallsIn(project), (o) => fits(rest, points, o) && !(up && ventInHole(o, rest)));
}

export function addAnnex(source: Project, place: AnnexPlace, wall?: number): Result {
  const side = place === 'side', old = side ? sideOf(source) : floorOf(source), project = old ? dropAnnex(source, old) : source, walls = wallsIn(project);
  const annex: Annex = { id: old?.id ?? nextId(project, 'a'), place, windows: old?.windows ?? cfg.windows, windowPercent: old?.windowPercent ?? 0 }, select: Selection = { type: 'annex', id: annex.id };
  if (side) {
    const at = wall ?? bestWall(project, walls), next = at !== undefined && canAttach(walls, at) ? attach(project, { ...annex, wall: at }) : null;
    return next ? { project: next, select } : { code: 'annexNoRoom' };
  }
  const next = withList(project, [...(project.annexes ?? []), annex]), was = stairOf(source), id = was?.id ?? nextId(next, 'o');
  const stair = sited(next, { id, kind: 'stair', attachTo: annex.id, pos: was?.pos ?? [0, 0, 0], rotY: 0, size: [1, 1, 1], ...(was?.flip ? { flip: true } : {}) }, STAIRS);
  return stair ? { project: { ...next, objects: [...next.objects, stair] }, select } : { code: 'stairNoRoom' };
}

export function updateAnnex(project: Project, id: string, patch: Partial<Pick<Annex, 'wall' | 'windows' | 'windowPercent'>>): Result {
  const annex = project.annexes?.find((a) => a.id === id);
  if (!annex) return { project };
  const next: Annex = { ...annex, windows: Math.round(clamp(patch.windows ?? annex.windows, LIMITS.annexWindows)), windowPercent: Math.round(clamp(patch.windowPercent ?? annex.windowPercent, LIMITS.percent)) }, base = withList(project, (project.annexes ?? []).map((a) => (a.id === id ? next : a)));
  return annex.place === 'side' && patch.wall !== undefined && patch.wall !== annex.wall ? addAnnex(base, 'side', patch.wall) : { project: base };
}

export function removeAnnex(project: Project, id: string): Project {
  const annex = project.annexes?.find((a) => a.id === id);
  return annex ? dropAnnex(project, annex) : project;
}

// The stairs and the storey are deleted together; if the kind or direction changes, first try the same place, then any free place
export function updateStair(project: Project, o: SceneObject, patch: Partial<SceneObject>): Result {
  const draft = fitStair({ ...o, ...patch, id: o.id, kind: 'stair', attachTo: o.attachTo }, project), walls = wallsIn(project), near = snapStair(draft, walls), rest = { ...project, objects: project.objects.filter((q) => q.id !== o.id) };
  if (!draft.flip) delete near.flip;
  const next = patch.pos || fits(rest, shapeToPoints(project.room.shape), near) ? near : sited(project, draft, [near.stair ?? 'straight']);
  return next ? { project: { ...project, objects: project.objects.map((q) => (q.id === o.id ? next : q)) } } : { code: 'stairNoRoom' };
}

// After the room shape changes: a neighboring room on an invalid wall moves to a suitable one
export function fitAnnex(project: Project): Project {
  const side = sideOf(project), walls = side ? wallsIn(project) : [];
  if (!side || (side.wall !== undefined && canAttach(walls, side.wall))) return project;
  const rest = dropAnnex(project, side), wall = bestWall(rest, walls);
  return (wall === undefined ? null : attach(rest, { ...side, wall })) ?? rest;
}
export function refitStair(project: Project): Project {
  const stair = stairOf(project);
  if (!stair) return project;
  const made = updateStair(project, stair, {});
  return 'code' in made ? project : made.project;
}
