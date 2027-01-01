import editor from '../../../config/editor.json';
import type { Project, StayPlace } from '../../contracts';
import { hiddenDrafts, leakDrafts } from '../calc/drafts';
import { pickPlaces, scanRoom, type Field, type Rated, type RoomNow } from '../calc/scan';
import { streamsOf } from '../flow/streams';
import { rateRoom, type DustNow } from '../rating/rating';
import { harmFog } from './harm';

// Everything of the conclusion that takes long: the page stays responsive meanwhile
export interface Task { field: Field; room: RoomNow; project: Project; meanTempC: number; tileM: number; dust: DustNow }
const plain = ({ pose, at, rotY, host, person, safeH, cause, after, tempC, pmv, speed, draftPct, co2Ppm, pm25, ageMin }: Rated): StayPlace => ({ pose, at, rotY, ...(host ? { host } : {}), ...(person ? { person } : {}), safeH, cause, after, tempC, pmv, speed, draftPct, co2Ppm, pm25, ageMin });
export function judge({ field, room, project, meanTempC, tileM, dust }: Task) {
  const scan = scanRoom(field, room, project, tileM), { best, worst } = pickPlaces(scan, editor.report), leaks = leakDrafts(project, meanTempC), hidden = hiddenDrafts(field, project, leaks, tileM);
  return { tiles: scan.tiles, places: scan.places.length, people: scan.people.map(plain), best: best.map(plain), worst: worst.map(plain), leaks, hidden, fog: harmFog(field, room, project.env.outdoorTempC, hidden.tiles, tileM), rating: rateRoom({ field, room, project, dust }), streams: streamsOf(field) };
}
export type Verdict = ReturnType<typeof judge>;

if (typeof document === 'undefined' && typeof self !== 'undefined') self.onmessage = ({ data }: MessageEvent<Task>) => self.postMessage(judge(data)); // not in the tests
