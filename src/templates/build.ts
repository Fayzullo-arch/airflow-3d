import editor from '../../config/editor.json';
import data from '../../config/templates.json';
import { catalogItem } from '../catalog';
import type { DisplaySpec, Heater, Layer, Opening, Project, Room, SceneObject, Selection, TemplateKind, Vec3 } from '../contracts';
import { fitTv } from '../placement/sizes';
import { refit } from '../project/edits';

export const TEMPLATES = Object.keys(data) as TemplateKind[];
interface Draft { room: Room; openings: Partial<Opening>[]; heaters: Partial<Heater>[]; objects: Partial<SceneObject>[] }

const opening = (o: Partial<Opening>): Opening => ({ ...editor.opening[o.kind ?? 'window'], openPercent: 0, ...o } as Opening);

function heater(h: Partial<Heater>, index: number): Heater {
  const item = catalogItem(h.catalogId), made = { id: `h${index + 1}`, kind: item?.kind, powerW: item?.powerW, on: true, size: item?.size, ...(item?.flowM3h ? { flowM3h: item.flowM3h } : {}), ...h } as Heater;
  return made.kind === 'tv' ? fitTv(made) : made;
}

function object(o: Partial<SceneObject>, index: number): SceneObject {
  const item = catalogItem(o.catalogId), kind = o.kind ?? (item?.kind as SceneObject['kind']);
  return { id: `o${index + 1}`, kind, pos: [0, 0, 0], rotY: 0, size: [...(item?.size ?? editor.objects[kind as keyof typeof editor.objects])] as Vec3, ...o };
}

// Short notation in config/templates.json: size and power from the catalog, the outdoors as in a new project
export function templateProject(kind: TemplateKind): Project {
  const draft = structuredClone(data[kind]) as unknown as Draft;
  return refit({ version: 2, room: draft.room, openings: draft.openings.map(opening), heaters: draft.heaters.map(heater), objects: draft.objects.map(object), env: structuredClone(editor.env) });
}

export interface StartState { project: Project; selection: Selection; layers: Record<Layer, boolean>; display: Partial<DisplaySpec> }
// What the app opens with (config/editor.json start); a saved project replaces the room, the view settings stay
export function startState(): StartState {
  const { template, ...view } = structuredClone(editor.start);
  return { ...(view as Omit<StartState, 'project'>), project: templateProject(template as TemplateKind) };
}
