import { CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { sweepAt, sweepPlan, type Sweep } from '../../geometry/objects';
import { matte } from '../look/textiles';
import { part } from '../models/furniture';

const cfg = editor.robot, COLOR = { body: 0x24272c, top: 0x3a3f47, lidar: 0x15171a, led: 0x35c46a, dock: 0xe9e9e6 };

export interface Cleaner {
  group: Group;
  setSpots(xs: Float32Array, zs: Float32Array, kind: Uint8Array): void; // kind: 0 not cleaned, 1 floor (robot), 2 top of furniture (by hand)
  tick(on: boolean, clockS: number, everyS: number, scaleS: number, blocked: (x: number, z: number) => boolean): boolean; // true = the dust age changed
  age(q: number, clockS: number): number; // clock time since the last cleaning, s
  last(): number | null;
}

function disc(radius: number, height: number, y: number, color: number, glow = false): Mesh {
  const material = glow ? new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: editor.devices.glow }) : matte(color, 0.45, 0.2);
  const mesh = new Mesh(new CylinderGeometry(radius, radius, height, 40), material);
  mesh.position.y = y + height / 2;
  return mesh;
}

export function createCleaner(): Cleaner {
  const group = new Group(), bot = new Group(), r = cfg.sizeM / 2, h = cfg.heightM;
  bot.add(disc(r, h * 0.8, 0.008, COLOR.body), disc(r * 0.92, h * 0.06, 0.008 + h * 0.8, COLOR.top), disc(r * 0.3, h * 0.28, 0.008 + h * 0.84, COLOR.lidar), disc(r * 0.08, 0.004, 0.008 + h * 0.86, COLOR.led, true));
  bot.children[3].position.x = r * 0.6;
  const dock = part(cfg.sizeM * 0.45, h * 1.3, cfg.sizeM * 0.6, 0, 0, 0, matte(COLOR.dock, 0.5));
  group.add(bot, dock);
  group.visible = false;
  let plan: { sweep: Sweep; u: Float32Array } | null = null, kinds: Uint8Array = new Uint8Array(0), at = new Float32Array(0);
  let was = false, cycle = 0, clock = 0, lastClean: number | null = null, run: { t0: number; dur: number; mark: number } | null = null;
  const place = (x: number, z: number, dir: number, visible: boolean) => {
    bot.position.set(x, 0, z);
    bot.rotation.y = dir > 0 ? 0 : Math.PI;
    bot.visible = visible;
  };
  return {
    group,
    setSpots(xs, zs, kind) {
      kinds = kind;
      at = new Float32Array(kind.length);
      plan = sweepPlan(xs, zs, (q) => kind[q] === 1, cfg.sizeM);
      run = null;
      if (!plan) return;
      const home = sweepAt(plan.sweep, 0);
      dock.position.set(home.x - cfg.sizeM * 0.2, 0, home.z);
      place(home.x, home.z, 1, true);
    },
    tick(on, clockS, everyS, scaleS, blocked) {
      group.visible = on && plan !== null;
      if (!on || !plan) { was = false; run = null; return false; }
      const now = performance.now(), turn = Math.floor(clockS / everyS);
      let changed = false;
      if (clockS < clock) { at.fill(0); lastClean = null; cycle = turn; changed = true; }
      clock = clockS;
      if (!was || turn > cycle) {
        run = { t0: now, dur: 1000 * Math.min(cfg.runS, (cfg.maxShare * everyS) / scaleS), mark: -1 };
        kinds.forEach((kind, q) => { if (kind === 2) at[q] = clockS; });
        lastClean = clockS;
        changed = true;
      }
      was = true;
      cycle = turn;
      const home = sweepAt(plan.sweep, 0);
      if (!run) { place(home.x, home.z, 1, true); return changed; }
      const p = (now - run.t0) / run.dur, swept = Math.min(1, p / cfg.sweepShare), pos = sweepAt(plan.sweep, swept), mark = run.mark;
      plan.u.forEach((u, q) => { if (u > mark && u <= swept) { at[q] = clockS; changed = true; } });
      run.mark = swept;
      const back = Math.min(1, Math.max(0, (p - cfg.sweepShare) / (1 - cfg.sweepShare))), x = pos.x + (home.x - pos.x) * back, z = pos.z + (home.z - pos.z) * back;
      place(x, z, back > 0 ? home.x - pos.x : pos.dir, !blocked(x, z));
      if (p >= 1) run = null;
      return changed;
    },
    age: (q, clockS) => Math.max(0, clockS - (at[q] ?? 0)),
    last: () => lastClean,
  };
}
