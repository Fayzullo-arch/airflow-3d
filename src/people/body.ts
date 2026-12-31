import editor from '../../config/editor.json';
import physics from '../../config/physics.json';
import type { PersonPose, Project, SceneObject, Vec3 } from '../contracts';
import { partBox, type Box, type Part } from '../placement/parts';

const cfg = editor.person;
export const POSES: PersonPose[] = ['stand', 'sit', 'sleep'];
export const isPerson = (o: { kind: string }): boolean => o.kind === 'person';
export const poseOf = (o: Pick<SceneObject, 'pose'>): PersonPose => o.pose ?? 'stand';
export const poseSize = (pose: PersonPose): Vec3 => [...cfg.sizes[pose]] as Vec3;

export interface Body { torso: Part; rest: Part[]; mouth: Vec3; front: Vec3; lift: number } // mouth: position of the mouth, front: direction of the breath (in the person's frame, face at +z)
// When lying, the head is at -z; a person sleeping on their own has a mat underneath
export function bodyOf(o: Pick<SceneObject, 'pose' | 'attachTo'>): Body {
  const pose = poseOf(o), t = cfg.torsoM;
  if (pose === 'sit') return {
    torso: { size: [0.4, 0.6, t], at: [0, cfg.seatY, -0.28] }, lift: 0, mouth: [0, 1.17, -0.12], front: [0, 0, 1],
    rest: [{ size: [0.38, 0.16, 0.45], at: [0, cfg.seatY, 0.06] }, { size: [0.34, cfg.seatY, 0.14], at: [0, 0, 0.32] }, { size: [0.18, 0.24, 0.2], at: [0, 1.06, -0.25] }],
  };
  if (pose === 'sleep') {
    const lift = o.attachTo ? 0 : cfg.matM;
    return {
      torso: { size: [0.42, t, 0.6], at: [0, lift, -0.32] }, lift, mouth: [0, lift + 0.24, -0.72], front: [0, 1, 0],
      rest: [{ size: [0.34, 0.16, 0.85], at: [0, lift, 0.42] }, { size: [0.18, 0.2, 0.24], at: [0, lift + 0.04, -0.75] }],
    };
  }
  return {
    torso: { size: [0.42, 0.62, t], at: [0, 0.84, 0] }, lift: 0, mouth: [0, 1.6, 0.11], front: [0, 0, 1],
    rest: [{ size: [0.32, 0.84, 0.18], at: [0, 0, 0] }, { size: [0.18, 0.26, 0.2], at: [0, 1.49, 0] }],
  };
}

export interface Breath { id: string; mouth: Vec3; source: Vec3; co2Lh: number }
export const peopleOf = (project: Project): SceneObject[] => project.objects.filter(isPerson);
export function breathOf(o: SceneObject): Breath {
  const body = bodyOf(o), reach = physics.airq.person.sourceM, at = (p: Vec3): Vec3 => { const b = partBox(o, { size: [0, 0, 0], at: p }); return b.min; };
  return { id: o.id, mouth: at(body.mouth), source: at([0, 1, 2].map((k) => body.mouth[k] + body.front[k] * reach) as Vec3), co2Lh: physics.airq.person.co2Lh[poseOf(o)] };
}
export const headTop = (o: SceneObject): Vec3 => { const { mouth } = breathOf(o); return poseOf(o) === 'sleep' ? [mouth[0], mouth[1] + 0.06, mouth[2]] : [mouth[0], o.pos[1] + o.size[1], mouth[2]]; };

export interface Warm { id: string; box: Box; powerW: number }
export const bodyHeat = (o: SceneObject): Warm => ({ id: `${o.id}-body`, box: partBox(o, bodyOf(o).torso), powerW: physics.airq.person.heatW[poseOf(o)] });
