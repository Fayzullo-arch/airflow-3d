import type { Intersection, Line, Object3D, Ray, Raycaster } from 'three/webgpu';
import type { Project } from '../../contracts';
import { alongWall } from '../../geometry/openings';
import { shapeToPoints, wallsOf } from '../../geometry/shape';
import type { PickInfo } from '../scene';

// Qo'shni xona qobig'i shaffof: orqasida bizning xona yoki jihoz bo'lsa o'sha tanlanadi. Tanlov ramkasi (chiziq) hisobga kirmaydi: u 1 m yaqindagi bosishni ham ushlab olardi
export function pickHit(caster: Raycaster, pickables: Object3D[]): { hit: Intersection; info: PickInfo } | null {
  let behind: { hit: Intersection; info: PickInfo } | null = null;
  for (const hit of caster.intersectObjects(pickables, true)) {
    if ((hit.object as Partial<Line>).isLine) continue;
    let info: PickInfo | undefined, shown = true;
    for (let node: Object3D | null = hit.object; node; node = node.parent) {
      info ??= node.userData.pick as PickInfo | undefined;
      if (!node.visible && (node !== hit.object || !node.userData.proxy)) shown = false;
    }
    if (info && shown && info.selection.type !== 'annex') return { hit, info };
    if (info && shown) behind ??= { hit, info };
  }
  return behind;
}

// Nur xona ichidan qaraganda qaysi devorga, uning qaysi joyiga tushadi
export function wallHit(project: Project | null, { origin: o, direction: d }: Ray): { wall: number; along: number } | null {
  if (!project) return null;
  const top = project.room.height;
  let best: { wall: number; along: number } | null = null, bestT = Infinity;
  for (const w of wallsOf(shapeToPoints(project.room.shape))) {
    const denom = d.x * w.n[0] + d.z * w.n[1];
    if ((o.x - w.a[0]) * w.n[0] + (o.z - w.a[1]) * w.n[1] <= 0 || denom >= -1e-9) continue;
    const k = ((w.a[0] - o.x) * w.n[0] + (w.a[1] - o.z) * w.n[1]) / denom;
    const y = o.y + d.y * k, along = alongWall(w, o.x + d.x * k, o.z + d.z * k);
    if (k <= 0 || k >= bestT || along < 0 || along > w.length || y < 0 || y > top) continue;
    bestT = k;
    best = { wall: w.index, along };
  }
  return best;
}
