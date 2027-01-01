import editor from '../../config/editor.json';
import { addAnnex, fitAnnex, newOpening, nextId, refitStair, removeAnnex, updateAnnex, updateStair } from '../annex/edits';
import { catalogItem } from '../catalog';
import {
  HEATER_GROUP, LIMITS, type Environment, type Heater, type HeaterGroup, type HeaterKind, type Notice, type NoticeCode, type ObjectKind, type Opening, type Project,
  type Room, type SceneObject, type Selection, type ShapeKind, type Vec2, type Vec3,
} from '../contracts';
import { baseboardRuns, boxInsideRoom, boxOf, curtainPlacement, findFreeSpot, findWallSpot, fits, hasCollision, isBaseboard, isSolidObject, isWallHeater, sanitizePlaced, snapRadiator, ventPlacement } from '../geometry/objects';
import { findSlot, openingError, sanitizeOpening, withProfile } from '../geometry/openings';
import { atWall, clearCorner, defaultSpec, fitKitchen, moveKitchen, withoutTurn } from '../kitchen/fit';
import { isKitchen, type Kitchen } from '../kitchen/layout';
import { atTable, besideBed, cornersOf, hangLamp, inCorner, isBacked, nearestWall, onWall, recessError, snapObject } from '../placement/snap';
import { fitCorner, fitTv } from '../placement/sizes';
import { POSES } from '../people/body';
import { followSeats, movePerson, newPerson } from '../people/seats';
import { isTree, moveTree, placeTree, withTree } from '../tree/place';
import { clamp, defaultShape, fitCorners, outlineOf, rectIn, roomWalls, roundM, shapeToPoints, snapM, type Wall } from '../geometry/shape';

export type Edit = { project: Project; notice?: Notice; select?: Selection } | { error: Notice };
type Rest<F> = F extends (project: Project, ...rest: infer R) => unknown ? R : never;
const fail = (code: NoticeCode): Edit => ({ error: { code, level: 'warn' } });

export function geometryOf(project: Project): { points: Vec2[]; walls: Wall[] } {
  return { points: outlineOf(project.room), walls: roomWalls(project.room) };
}

export function newProject(kind: ShapeKind = 'rect'): Project {
  const { w, d, height, wallMaterial, wallThickness } = editor.room;
  const room: Room = { shape: defaultShape(kind, w, d), height, wallMaterial: wallMaterial as Room['wallMaterial'], wallThickness };
  return { version: 2, room, openings: [], heaters: [], objects: [], env: structuredClone(editor.env) };
}

function baseboards(project: Project, walls: Wall[], seed?: Partial<Heater>, totalW?: number): Project {
  const old = project.heaters.filter(isBaseboard);
  if (!old.length && !seed) return project;
  const runs = baseboardRuns(walls, project.openings), sum = (list: { size: Vec3 }[]) => list.reduce((s, r) => s + r.size[0], 0);
  const perM = totalW !== undefined ? totalW / Math.max(sum(runs), LIMITS.inputStepM) : old.length ? old.reduce((s, h) => s + h.powerW, 0) / sum(old) : editor.baseboard.wPerM;
  const base = { ...old[0], ...seed };
  let n = Number(nextId(project, 'h').slice(1));
  const made = runs.map((run, i): Heater => {
    const h: Heater = { id: old[i]?.id ?? `h${n++}`, kind: 'radiator', catalogId: editor.baseboard.catalogId, powerW: Math.round(clamp(perM * run.size[0], LIMITS.heaterPowerW)), on: base.on ?? true, ...run };
    if (base.thermostatC !== undefined) h.thermostatC = base.thermostatC;
    return h;
  });
  return { ...project, heaters: [...project.heaters.filter((h) => !isBaseboard(h)), ...made] };
}

export function refit(source: Project): Project {
  const project = fitAnnex(source), { points, walls } = geometryOf(project);
  const windows = new Map(project.openings.filter((o) => o.kind === 'window').map((o) => [o.id, o]));
  const objects = project.objects.map((o) => {
    if (isKitchen(o) || isTree(o)) return isKitchen(o) ? fitKitchen(project, o) ?? o : placeTree(project, o);
    if (o.kind === 'stair') return o;
    const window = o.kind === 'curtain' && o.attachTo ? windows.get(o.attachTo) : undefined;
    return window && walls[window.wall] ? { ...o, ...curtainPlacement(window, walls[window.wall], project.room.height) } : o.kind === 'vent' ? ventPlacement(o, walls, project.room) : snapObject(o, walls);
  });
  const heaters = project.heaters.map((h) => (isWallHeater(h.kind) ? snapRadiator(h, walls) : h.kind === 'lamp' ? hangLamp(h, project.room) : h));
  return followSeats(refitStair(baseboards({ ...project, objects, heaters }, walls)), points);
}

const settle = (made: ReturnType<typeof addAnnex>): Edit => ('code' in made ? fail(made.code) : { ...made, project: refit(made.project) });
export const setAnnex = (project: Project, ...rest: Rest<typeof addAnnex>): Edit => settle(addAnnex(project, ...rest));
export const changeAnnex = (project: Project, ...rest: Rest<typeof updateAnnex>): Edit => settle(updateAnnex(project, ...rest));

export function setShapeKind(project: Project, kind: ShapeKind): Edit {
  const { w, d } = project.room.shape;
  const room = fitCorners({ ...project.room, shape: defaultShape(kind, w, d) }), walls = roomWalls(room);
  const kept: Opening[] = [];
  for (const o of project.openings) {
    if (o.wall >= walls.length) continue;
    const fitted = sanitizeOpening(o, walls);
    if (!openingError(fitted, room.height, walls, kept)) kept.push(fitted);
  }
  const ids = new Set(kept.map((o) => o.id));
  const objects = project.objects.filter((o) => o.kind !== 'curtain' || (o.attachTo !== undefined && ids.has(o.attachTo)));
  const removed = project.openings.length - kept.length;
  const next = refit({ ...project, room, openings: kept, objects });
  return removed > 0 ? { project: next, notice: { code: 'openingsRemoved', level: 'info', params: { count: removed } } } : { project: next };
}

export function addOpening(project: Project, kind: Opening['kind']): Edit {
  const cfg = editor.opening[kind];
  const { walls } = geometryOf(project);
  const slot = findSlot(walls, project.openings, cfg.width);
  if (!slot) return fail('openingNoRoom');
  const opening = newOpening(project, kind, slot.wall, slot.offset), { id } = opening;
  return { project: refit({ ...project, openings: [...project.openings, opening] }), select: { type: 'opening', id } };
}

export function placeOpening(project: Project, kind: Opening['kind'], wallIndex: number, along: number): Edit {
  const cfg = editor.opening[kind];
  const { walls } = geometryOf(project);
  const wall = walls[wallIndex];
  if (!wall || wall.to - wall.from < cfg.width) return fail('openingNoRoom');
  const opening = sanitizeOpening(newOpening(project, kind, wallIndex, clamp(snapM(along - cfg.width / 2), [wall.from, wall.to - cfg.width])), walls), { id } = opening;
  const code = openingError(opening, project.room.height, walls, project.openings);
  if (code) return fail(code);
  return { project: refit({ ...project, openings: [...project.openings, opening] }), select: { type: 'opening', id } };
}

export function updateOpening(project: Project, id: string, patch: Partial<Opening>): Edit {
  const { walls } = geometryOf(project);
  const openings = project.openings.map((o) => (o.id === id ? sanitizeOpening({ ...o, ...withProfile(o, patch), id, kind: o.kind }, walls) : o));
  return { project: refit({ ...project, openings }) };
}

export function updateOpenings(project: Project, kind: Opening['kind'], patch: Partial<Opening>): Edit {
  const { walls } = geometryOf(project);
  return { project: refit({ ...project, openings: project.openings.map((o) => (o.kind === kind ? sanitizeOpening({ ...o, ...withProfile(o, patch), id: o.id, kind, wall: o.wall, offset: o.offset }, walls) : o)) }) };
}

export function addHeater(project: Project, kind: HeaterKind, catalogId?: string): Edit {
  const item = catalogItem(catalogId);
  const base: { size: number[]; powerW: number; flowM3h?: number } = editor.heaters[kind];
  const match = item?.kind === kind ? item : undefined;
  const id = nextId(project, 'h'), wall = isWallHeater(kind);
  const draft: Heater = {
    id, kind, catalogId: match?.id, powerW: match?.powerW ?? base.powerW, on: true,
    pos: [0, kind === 'radiator' ? editor.radiatorY : kind === 'ac' || kind === 'sconce' ? editor.heaters[kind].y : 0, 0], rotY: 0, size: (match?.size ?? base.size) as Vec3,
  };
  if (base.flowM3h !== undefined) draft.flowM3h = match?.flowM3h ?? base.flowM3h;
  if (kind === 'tv') Object.assign(draft, fitTv({ ...draft, tvInch: 55, stand: true }));
  if (kind === 'lamp') draft.pos[1] = roundM(project.room.height - draft.size[1]);
  if (kind === 'ac') draft.thermostatC = editor.heaters.ac.setC;
  const { points, walls } = geometryOf(project);
  if (isBaseboard(draft)) {
    const next = baseboards(project, walls, { on: true }), first = next.heaters.find(isBaseboard);
    return first ? { project: next, select: { type: 'heater', id: first.id } } : fail('collision');
  }
  const table = kind === 'laptop' ? project.objects.find((o) => o.kind === 'table') : undefined;
  let placed: Heater | null = null;
  if (table) {
    const onTop: Heater = { ...draft, pos: [table.pos[0], table.pos[1] + table.size[1], table.pos[2]] };
    if (!hasCollision({ ...project, heaters: [...project.heaters, onTop] }, points)) placed = onTop;
  }
  if (!placed && wall) placed = findWallSpot(project, walls, points, draft);
  else if (!placed) {
    const pos = findFreeSpot(project, points, draft, kind !== 'floor');
    placed = pos ? (kind === 'lamp' ? hangLamp({ ...draft, pos }, project.room) : { ...draft, pos }) : null;
  }
  if (!placed) return fail('collision');
  return { project: { ...project, heaters: [...project.heaters, placed] }, select: { type: 'heater', id } };
}

export function updateHeater(project: Project, id: string, patch: Partial<Heater>): Edit {
  const { points, walls } = geometryOf(project), target = project.heaters.find((h) => h.id === id);
  if (target && isBaseboard(target)) {
    const thermostatC = 'thermostatC' in patch ? patch.thermostatC && clamp(patch.thermostatC, LIMITS.thermostatC) : target.thermostatC;
    return { project: baseboards(project, walls, { on: patch.on ?? target.on, thermostatC }, patch.powerW === undefined ? undefined : clamp(patch.powerW, LIMITS.heaterPowerW)) };
  }
  const heaters = project.heaters.map((h) => {
    if (h.id !== id) return h;
    let next = sanitizePlaced({ ...h, ...patch, id, kind: h.kind });
    next.powerW = Math.round(clamp(next.powerW, LIMITS.heaterPowerW));
    if (next.flowM3h !== undefined) next.flowM3h = Math.round(clamp(next.flowM3h, LIMITS.fanM3h));
    if (next.thermostatC === undefined) delete next.thermostatC;
    else next.thermostatC = clamp(next.thermostatC, LIMITS.thermostatC);
    if (next.kind === 'floor') next.pos = [next.pos[0], 0, next.pos[2]];
    if (next.kind === 'floor' && patch.size && !boxInsideRoom(boxOf(next), shapeToPoints(project.room.shape), project.room.height)) {
      const r = rectIn({ ...project.room, corners: undefined }, next.size[0], next.size[2]), cm = (v: number) => Math.floor(v * 200 + 1e-6) / 100;
      const size: Vec3 = [cm(r.a), next.size[1], cm(r.b)], share = (size[0] * size[2]) / (h.size[0] * h.size[2]);
      next = { ...next, rotY: 0, size, pos: [snapM(r.cx), 0, snapM(r.cz)], powerW: Math.round(clamp(h.powerW * share, LIMITS.heaterPowerW)) };
    }
    if (next.kind === 'tv' && ('tvInch' in patch || 'stand' in patch)) next = fitTv(next);
    if (next.kind === 'lamp') next = hangLamp(next, project.room);
    if (isWallHeater(next.kind)) next = snapRadiator(next, walls);
    if (next.kind === 'tv' && !patch.pos) {
      const rest = { ...project, heaters: project.heaters.filter((other) => other.id !== id) };
      if (!fits(rest, points, next)) next = findWallSpot(rest, walls, points, next) ?? next;
    }
    return next;
  });
  return { project: { ...project, heaters } };
}

export function updateHeaters(project: Project, group: HeaterGroup, patch: Partial<Pick<Heater, 'on' | 'thermostatC'>>): Edit {
  const list = project.heaters.filter((h) => HEATER_GROUP[h.kind] === group), strip = list.find(isBaseboard);
  return list.filter((h) => !isBaseboard(h) || h === strip).reduce<Edit>((edit, h) => ('error' in edit ? edit : updateHeater(edit.project, h.id, patch)), { project });
}

export function placeKitchen(project: Project, wall: number, along?: number): Edit {
  const id = nextId(project, 'o'), draft = { id, kind: 'kitchen', catalogId: 'kitchen', pos: [0, 0, 0], rotY: 0, size: editor.objects.kitchen as Vec3, kitchen: defaultSpec(wall) } as Kitchen;
  const placed = fitKitchen(project, atWall(project, draft, wall, along));
  return placed ? { project: { ...project, objects: [...project.objects, placed] }, select: { type: 'object', id } } : fail('kitchenNoRoom');
}

function updateKitchen(project: Project, o: Kitchen, patch: Partial<SceneObject>): Edit {
  const asked = patch.kitchen ?? o.kitchen, spec = patch.corner && patch.corner !== o.corner ? { ...asked, modules: clearCorner(asked.modules, patch.corner) } : asked, wide = (run: 'modules' | 'turn') => (spec[run].length === o.kitchen[run].length ? spec[run].findIndex((m, i) => m.w !== o.kitchen[run][i].w) : -1);
  const corner = 'corner' in patch ? patch.corner : o.corner, base = withoutTurn({ ...o, corner, pos: patch.pos ?? o.pos, kitchen: corner ? spec : { ...spec, turn: [] } }) as Kitchen;
  const moved = patch.pos ? moveKitchen(project, base) : spec.wall !== o.kitchen.wall ? atWall(project, base, spec.wall) : base;
  const keep = (['modules', 'turn'] as const).map((run) => ({ run, index: wide(run) })).find((k) => k.index >= 0) ?? null;
  const reset = { ...moved, kitchen: { ...moved.kitchen, modules: [] } }, next = fitKitchen(project, moved, keep) ?? (patch.pos || spec.wall !== o.kitchen.wall ? fitKitchen(project, reset) : null);
  return next ? { project: { ...project, objects: project.objects.map((other) => (other.id === o.id ? withoutTurn(next) : other)) } } : fail('kitchenNoRoom');
}

function wallOrCorner(project: Project, points: Vec2[], walls: Wall[], o: SceneObject): SceneObject | null {
  if (o.kind === 'nightstand' || o.kind === 'chair') return (o.kind === 'chair' ? atTable : besideBed)(project, o, (next) => fits(project, points, next));
  if (o.kind === 'bench' && o.corner) for (const c of cornersOf(walls)) { const next = inCorner(o, c); if (fits(project, points, next)) return next; }
  if (!isBacked(o)) return null;
  const ok = (next: SceneObject) => (next.recessed ? !recessError(next, { ...project, objects: [...project.objects, next] }, points) : fits(project, points, next));
  for (const wall of walls) {
    if (Math.abs(wall.t[0]) > 1e-4 && Math.abs(wall.t[1]) > 1e-4) continue;
    const half = o.size[0] / 2, spots = [(wall.from + wall.to) / 2];
    for (let s = wall.from + half; s <= wall.to - half + 1e-6; s += editor.searchStep) spots.push(s);
    for (const s of spots) { const next = onWall(o, wall, s); if (wall.to - wall.from >= o.size[0] && ok(next)) return next; }
  }
  return null;
}

export function addObject(project: Project, kind: ObjectKind, catalogId?: string): Edit {
  const { points, walls } = geometryOf(project), id = nextId(project, 'o');
  if (kind === 'kitchen') {
    const made = walls.map((w) => placeKitchen(project, w.index)), size = (e: Edit) => ('error' in e ? 0 : e.project.objects[e.project.objects.length - 1].size[0]);
    return made.reduce((a, b) => (size(b) > size(a) + 1e-6 ? b : a));
  }
  if (kind === 'stair') return fail('stairNoRoom');
  if (kind === 'curtain') {
    const used = new Set(project.objects.map((o) => o.attachTo));
    const window = project.openings.find((o) => o.kind === 'window' && !used.has(o.id));
    if (!window) return fail('curtainNeedsWindow');
    const curtain: SceneObject = { id, kind, attachTo: window.id, ...curtainPlacement(window, walls[window.wall], project.room.height) };
    return { project: { ...project, objects: [...project.objects, curtain] }, select: { type: 'object', id } };
  }
  if (kind === 'tree') return withTree(project, id);
  if (kind === 'person') {
    const made = newPerson(project, points, id, POSES.find((pose) => catalogId === `person-${pose}`) ?? 'stand');
    return made ? { project: { ...project, objects: [...project.objects, made] }, select: { type: 'object', id } } : fail('collision');
  }
  const item = catalogItem(catalogId);
  const match = item?.kind === kind ? item : undefined;
  const draft: SceneObject = { id, kind, catalogId: match?.id, pos: [0, 0, 0], rotY: 0, size: (match?.size ?? editor.objects[kind]) as Vec3 };
  if (kind === 'purifier') draft.flowM3h = match?.flowM3h ?? editor.purifierFlowM3h;
  for (const key of ['corner', 'seatM', 'recessed'] as const) if (match?.[key] !== undefined) Object.assign(draft, { [key]: match[key] });
  if (kind === 'vent') Object.assign(draft, { ductM: editor.vent.ductM, mount: 'ceiling' });
  const found = wallOrCorner(project, points, walls, draft);
  if (found) return { project: { ...project, objects: [...project.objects, found] }, select: { type: 'object', id } };
  if (isBacked(draft)) return fail('collision');
  const pos = findFreeSpot(project, points, draft, isSolidObject(draft));
  if (!pos) return fail('collision');
  const placed = kind === 'vent' ? ventPlacement({ ...draft, pos }, walls, project.room) : { ...draft, pos };
  return { project: { ...project, objects: [...project.objects, placed] }, select: { type: 'object', id } };
}

export function updateObject(project: Project, id: string, patch: Partial<SceneObject>): Edit {
  const target = project.objects.find((o) => o.id === id);
  if (target && isKitchen(target)) return updateKitchen(project, target, patch);
  if (target?.kind === 'stair') return settle(updateStair(project, target, patch));
  const { points, walls } = geometryOf(project), rest = { ...project, objects: project.objects.filter((o) => o.id !== id) };
  const roomFor = (o: SceneObject): SceneObject => (fits(rest, points, o) ? o : { ...o, pos: findFreeSpot(rest, points, o, true) ?? o.pos });
  const objects = project.objects.map((o) => {
    if (o.id !== id) return o;
    if (o.kind === 'person' || isTree(o)) return isTree(o) ? moveTree(project, o, patch) : movePerson(project, points, o, patch);
    const next = sanitizePlaced({ ...o, ...patch, id, kind: o.kind });
    if (next.flowM3h !== undefined) next.flowM3h = Math.round(clamp(next.flowM3h, LIMITS.purifierM3h));
    if (o.kind === 'vent') next.ductM = Math.round(clamp(next.ductM ?? editor.vent.ductM, LIMITS.ductM) * 10) / 10;
    if (o.kind === 'vent' && patch.mount === 'wall' && o.mount !== 'wall' && !patch.pos) next.pos = [next.pos[0], editor.vent.wallY, next.pos[2]];
    if (!next.recessed) {
      delete next.recessed;
      const wall = o.recessed ? nearestWall(walls, next.pos[0], next.pos[2]) : null;
      if (wall) return roomFor(onWall(next, wall));
    }
    if (next.kind === 'sofa' || next.kind === 'bench') return next.corner !== o.corner && next.kind === 'sofa' ? roomFor(fitCorner(next, o)) : fitCorner(next, o);
    if (next.kind === 'carpet') next.pos = [next.pos[0], 0, next.pos[2]];
    return next;
  });
  return { project: refit({ ...project, objects }) };
}

export function removeSelection(project: Project, selection: Selection): Edit {
  if (selection.type === 'opening') {
    const openings = project.openings.filter((o) => o.id !== selection.id);
    const objects = project.objects.filter((o) => o.attachTo !== selection.id);
    return { project: refit({ ...project, openings, objects }), select: { type: 'none' } };
  }
  if (selection.type === 'heater') {
    const base = project.heaters.some((h) => h.id === selection.id && isBaseboard(h));
    return { project: { ...project, heaters: project.heaters.filter((h) => h.id !== selection.id && !(base && isBaseboard(h))) }, select: { type: 'none' } };
  }
  const floor = selection.type === 'object' ? project.objects.find((o) => o.id === selection.id && o.kind === 'stair')?.attachTo : selection.type === 'annex' ? selection.id : undefined;
  if (floor) return { project: refit(removeAnnex(project, floor)), select: { type: 'none' } };
  if (selection.type === 'object') return { project: refit({ ...project, objects: project.objects.filter((o) => o.id !== selection.id) }), select: { type: 'none' } };
  return { project };
}

export function setEnv(project: Project, patch: Partial<Environment>): Project {
  const env = { ...(editor.env as Environment), ...project.env, ...patch }, turn = (deg: number | undefined) => ((Math.round(deg ?? 0) % 360) + 360) % 360;
  Object.assign(env, { windDirDeg: turn(env.windDirDeg), northDeg: turn(env.northDeg), hour: Math.round(clamp(env.hour ?? 0, LIMITS.hour) * 60) / 60, month: Math.round(clamp(env.month ?? 1, LIMITS.month)), latitudeDeg: Math.round(clamp(env.latitudeDeg ?? 0, LIMITS.latitudeDeg)), cloud: Math.round(clamp(env.cloud ?? 0, LIMITS.percent)) });
  env.outdoorTempC = clamp(env.outdoorTempC, LIMITS.outdoorTempC);
  env.indoorStartC = clamp(env.indoorStartC, LIMITS.indoorStartC);
  env.windSpeed = clamp(env.windSpeed, LIMITS.windSpeed);
  env.infiltrationAch = clamp(env.infiltrationAch, LIMITS.infiltrationAch);
  env.pm25 = clamp(env.pm25, LIMITS.pm);
  env.pm10 = clamp(env.pm10, LIMITS.pm);
  env.indoorSource = { on: env.indoorSource.on, mgPerH: clamp(env.indoorSource.mgPerH, LIMITS.indoorSourceMgH) };
  return { ...project, env };
}
