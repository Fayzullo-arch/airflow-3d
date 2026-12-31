import physics from '../../../config/physics.json';
import { isShared } from '../../annex/plan';
import type { Project } from '../../contracts';
import { AUX } from '../../voxel/voxelizer';
import type { Zone } from '../../zones/zone';

import type { CoreParams, Surface } from '../core/reference';

// Link faces: 0 / 1 = lower / upper half of the opening to the side room (split at the layer boundary), 2 = stair hole, 3 = slab between storeys
export const ZONE = { LOW: 0, UP: 1, STAIR: 2, DECK: 3, COUNT: 4 } as const;
export const LINK = 8; // The PORT cell opens to a neighboring room, not to the outside (4th bit in flags)
export interface Slot { zone: Zone; layer: 0 | 1 }

export function slotsOf(zones: Zone[]): (Slot | null)[] {
  const side = zones.find((z) => z.plan.annex.place === 'side'), floor = zones.find((z) => z.plan.annex.place !== 'side');
  return [side ? { zone: side, layer: 0 } : null, side ? { zone: side, layer: 1 } : null, floor ? { zone: floor, layer: floor.plan.annex.place === 'above' ? 0 : 1 } : null];
}

export function portSlot(project: Project, zones: Zone[], aux: number, y: number): number {
  if (aux & (AUX.CEILING | AUX.FLOOR)) return ZONE.STAIR;
  const o = project.openings[(aux & AUX.INDEX) - 1], side = zones.find((z) => z.plan.annex.place === 'side');
  return side && o && isShared(project, o.wall) ? (y < side.node.half ? ZONE.LOW : ZONE.UP) : -1;
}

// PORT pressure (rhoW in reference.ts): for air of layer k p(y) = gBeta (T_k - tRef)(y - yRef) + h_k, h_k = p_i + push + gBeta (T_k - T_out)(yRef - y_i): pressure at level yRef; y_i = boundary of the layers.
// If our room has an opening to the outside, h is relative to the outside, otherwise to the first neighboring room (a common shift does not affect the flow)
export function slotSurface(slot: Slot, { gBeta, yRef }: Pick<CoreParams, 'gBeta' | 'yRef'>, dx: number, dt: number, outside: boolean, zones: Zone[]): Surface {
  const unit = (dt * dt) / (dx * dx), cap = (physics.room.vent.portCapMs ** 2 / 2) * unit, head = ({ zone, layer }: Slot) => (zone.p + zone.push) * unit + gBeta * (zone.t[layer] - zone.tOut) * (yRef - (zone.node.base + zone.node.half) / dx - 0.5);
  const gauge = outside ? 0 : head({ zone: zones[0], layer: zones[0].plan.annex.place === 'below' ? 1 : 0 });
  return { t: slot.zone.t[slot.layer], q: 3 * Math.min(cap, Math.max(-cap, head(slot) - gauge)) };
}
