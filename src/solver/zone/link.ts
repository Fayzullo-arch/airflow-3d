import physics from '../../../config/physics.json';
import type { AnnexStats } from '../../contracts';
import { openLevel, stepZone, type Tie, type Zone } from '../../zones/zone';
import type { CoreStats } from '../core/reference';
import type { RoomModel } from '../core/room';
import { createFlux, type SlotFlux } from './flux';
import { slotsOf } from './ports';

const { air, zone: cfg } = physics;
interface Mean { inn: number; out: number; heatW: number }
// Link between the 3D calculation (flow measured at the ports) and the balance of the neighboring rooms; once per statistics step
export interface ZoneLink {
  read(): Promise<SlotFlux[] | null>;
  step(model: RoomModel, flux: SlotFlux[] | null, s: CoreStats, dt: number): boolean; // true: the port temperature and pressure were updated
  clear(): void;
  stats(model: RoomModel | null, was?: AnnexStats[]): AnnexStats[] | undefined;
}

// The flow taken from the velocity at the cell center in front of the port has an error of a few percent; the room air is incompressible: in = out. The difference is shared among all ports in proportion to their flow
export function balanced(flux: SlotFlux[], netLattice: number): SlotFlux[] {
  const inn = flux.reduce((s, f) => s + f.inn, 0), out = flux.reduce((s, f) => s + f.out, 0), k = inn + out > 0 ? Math.min(1, Math.max(-1, (inn - out + netLattice) / (inn + out))) : 0;
  return flux.map((f) => ({ ...f, inn: f.inn * (1 - k), out: f.out * (1 + k) }));
}

export function tiesOf(zone: Zone, model: Pick<RoomModel, 'zones' | 'flowPerLattice' | 'gapIn'>, flux: SlotFlux[] | null, roomT: number, dust: [number, number]): Tie[] {
  const per = model.flowPerLattice, gap = zone.plan.annex.place === 'side' ? model.gapIn() : 0;
  const open = slotsOf(model.zones).flatMap((slot, k): Tie[] => { const f = flux?.[k]; return slot?.zone === zone && f?.faces ? [{ layer: slot.layer, inn: f.inn * per, out: f.out * per, t: f.out > 0 ? f.t : roomT, dust: [f.fine, f.coarse] }] : []; });
  return gap ? [...open, { layer: 0, inn: Math.max(0, gap), out: Math.max(0, -gap), t: roomT, dust }] : open;
}

export function createZoneLink(device: GPUDevice): ZoneLink {
  const flux = createFlux(device), means = new Map<string, Mean>();
  return {
    read: () => flux.read(),
    clear: () => means.clear(),
    step(model, raw, s, dt) {
      if (!model.zones.length || !(dt > 0)) return false;
      const read = raw && balanced(raw, model.netIn() / model.flowPerLattice);
      const level = model.outside ? model.refM : openLevel(model.zones[0]), fluid = Math.max(1, s.count - s.bad), dust: [number, number] = [s.dust.sum[0] / fluid, s.dust.sum[1] / fluid];
      for (const z of model.zones) {
        const ties = tiesOf(z, model, read, s.meanT, dust), sum = (of: (t: Tie) => number) => ties.reduce((a, t) => a + of(t), 0);
        const now: Mean = { inn: sum((t) => t.inn), out: sum((t) => t.out), heatW: air.rhoCp * sum((t) => t.inn * (z.t[t.layer] - s.meanT) - t.out * (t.t - s.meanT)) };
        if (!Object.values(now).every(Number.isFinite)) continue;
        const was = means.get(z.plan.annex.id), w = was ? 1 - Math.exp(-dt / cfg.smoothS) : 1, mix = (a: number, b: number) => a + (b - a) * w;
        means.set(z.plan.annex.id, was ? { inn: mix(was.inn, now.inn), out: mix(was.out, now.out), heatW: mix(was.heatW, now.heatW) } : now);
        stepZone(z, dt, s.meanT, ties, openLevel(z) - level);
      }
      return true;
    },
    stats(model, was) {
      if (!model?.zones.length) { means.clear(); return undefined; }
      return model.zones.map((z): AnnexStats => {
        const { id } = z.plan.annex, m = means.get(id) ?? { inn: 0, out: 0, heatW: 0 }, old = was?.find((a) => a.id === id);
        return {
          id, tempC: (z.t[0] + z.t[1]) / 2, lowC: z.t[0], upC: z.t[1], inM3h: m.inn * 3600, outM3h: m.out * 3600, heatW: m.heatW, outdoorM3h: z.outdoorM3s * 3600, heaterW: z.heaterW, pm25: (z.dust[0][0] + z.dust[1][0]) / 2,
          ...(old?.co2Ppm === undefined ? {} : { co2Ppm: old.co2Ppm, ageMin: old.ageMin }),
        };
      });
    },
  };
}
