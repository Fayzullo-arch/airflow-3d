import { describe, expect, it } from 'vitest';
import physics from '../config/physics.json';
import { newProject } from '../src/project/edits';
import { cpuStats, createState, KIND } from '../src/solver/core/reference';
import { buildRoom } from '../src/solver/core/room';
import { voxelize } from '../src/voxel/voxelizer';

const { maxC, bandK, warnShare } = physics.room.heaterLimit, dx = 0.16, bad = [-100, 200] as const;
// Poldan ko'tarilgan radiator: tagida bir qatlam havo bor
function room(on = true) {
  const p = newProject();
  p.room = { ...p.room, shape: { kind: 'rect', w: 3.2, d: 3.2 }, height: 2.4 };
  p.heaters = [{ id: 'h1', kind: 'radiator', powerW: 1500, on, pos: [1.6, 0.32, 1.6], rotY: 0, size: [0.96, 0.48, 0.16] }];
  const model = buildRoom(voxelize(p, dx), p), { setup } = model, state = createState(setup), [nx, ny] = setup.dims;
  const heater = (i: number) => (setup.flags[i] & 7) === KIND.SOLID && setup.surf[(setup.flags[i] >>> 8) * 16 + 3] > 0;
  return { setup, state, under: (i: number) => setup.flags[i] === KIND.FLUID && heater(i + nx), front: (i: number) => setup.flags[i] === KIND.FLUID && (heater(i + nx * ny) || heater(i - nx * ny)) };
}

describe('isitgich to‘silganini aniqlash', () => {
  it('90 °C gacha hech narsa ushlanmaydi, 100 °C da yarmi, 110 °C dan yuqorida hammasi', () => {
    const { setup, state } = room(), at = (t: number) => { state.t.fill(t); return cpuStats(setup, state, bad, 1).heat; };
    expect(at(maxC - bandK)).toEqual({ open: 0, all: 0 });
    expect(at(maxC - bandK / 2).open).toBeCloseTo(0.5, 5);
    expect(at(maxC - bandK / 2).all).toBeCloseTo(0.5, 5);
    expect(at(maxC + 5)).toEqual({ open: 1, all: 1 });
  });

  it('faqat tagida qamalgan issiq havo ogohlantirmaydi, oldi qizisa ogohlantiradi', () => {
    const free = room(), shut = room();
    free.state.t.forEach((_, i) => { if (free.under(i)) free.state.t[i] = maxC - 5; });
    const low = cpuStats(free.setup, free.state, bad, 1);
    expect(low.maxT).toBeGreaterThan(maxC - bandK);
    expect(low.heat.open).toBe(0);
    expect(low.heat.all).toBeGreaterThan(0.05);
    shut.state.t.forEach((_, i) => { if (shut.front(i)) shut.state.t[i] = maxC - 5; });
    expect(cpuStats(shut.setup, shut.state, bad, 1).heat.open).toBeGreaterThan(warnShare);
  });

  it('o‘chirilgan isitgich hisobga kirmaydi', () => {
    const { setup, state } = room(false);
    state.t.fill(maxC);
    expect(cpuStats(setup, state, bad, 1).heat).toEqual({ open: 0, all: 0 });
  });
});
