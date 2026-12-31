import { Group, Mesh, MeshStandardMaterial, type Material } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { KitchenStyle, Project, Rot, Vec3 } from '../../contracts';
import { kitchenBlocks, topOf, type Block, type Kitchen } from '../../kitchen/layout';
import { matte, wood } from '../look/textiles';
import { part, soft } from '../models/furniture';
import { faucet, fridge, hob, hood, sink } from './appliances';

const cfg = editor.kitchen, T = 0.018, BOWL = 0.14;
const LOOK: Record<KitchenStyle, { front: () => Material; upper: () => Material; body: () => Material; top: () => Material; splash: number }> = {
  white: { front: () => matte(0xf1efe9, 0.35), upper: () => matte(0xf6f4ef, 0.35), body: () => matte(0xe4e1d9, 0.6), top: () => wood('#a9784a', 0.4), splash: 0xdfe3e2 },
  wood: { front: () => wood('#b08355', 0.45), upper: () => matte(0xf1ede4, 0.4), body: () => wood('#94693f', 0.55), top: () => matte(0x2e3033, 0.3, 0.1), splash: 0xe6ded0 },
  graphite: { front: () => matte(0x3a3f45, 0.45), upper: () => wood('#a47b50', 0.45), body: () => matte(0x2c3035, 0.6), top: () => matte(0xe9e6df, 0.25), splash: 0xb9bec2 },
};

export function kitchenModel(o: Kitchen, project: Project): Group {
  const group = new Group(), look = LOOK[o.kitchen.style] ?? LOOK.white, front = look.front(), upperFront = look.upper(), body = look.body(), top = look.top(), dark = matte(0x17181a, 0.6), metal = matte(0xc4c8cd, 0.28, 0.85);
  const splash = new MeshStandardMaterial({ color: look.splash, roughness: 0.25 }), deep = cfg.depthM, counter = cfg.counterM, slab = cfg.topM, plinth = cfg.plinthM, baseH = counter - slab - plinth, ceil = topOf(project.room.height), blocks = kitchenBlocks(o, project);
  const cellOf = (b: Block): Group => { const cell = new Group(); cell.position.set(b.at[0], 0, b.at[1]); cell.rotation.y = ((b.yaw as Rot) * Math.PI) / 180; group.add(cell); return cell; };
  const door = (cell: Group, w: number, h: number, x: number, y: number, z: number, material: Material, pull: 'top' | 'bottom' | 'side') => {
    cell.add(soft(w - 0.004, h - 0.004, T, x, y + 0.002, z, material, 0.003));
    const bar = Math.min(0.16, w * 0.4);
    cell.add(pull === 'side' ? part(0.012, 0.16, 0.02, x + w / 2 - 0.04, y + h * 0.62, z + 0.016, metal) : part(bar, 0.012, 0.02, x, pull === 'top' ? y + h - 0.045 : y + 0.03, z + 0.016, metal));
  };
  for (const b of blocks) {
    const cell = cellOf(b), z = deep / 2 - T / 2;
    if (b.kind === 'fridge') { cell.add(fridge([b.w, Math.min(cfg.fridgeH, project.room.height), deep] as Vec3)); continue; }
    cell.add(part(b.w, plinth, deep - 0.06, 0, 0, -0.03, dark), part(b.w, b.kind === 'sink' ? baseH - BOWL : baseH, deep - T, 0, plinth, -T / 2, body));
    if (b.kind === 'sink') for (const x of [-1, 1]) cell.add(part(T, BOWL, deep - T, x * (b.w / 2 - T / 2), plinth + baseH - BOWL, -T / 2, body));
    if (b.kind === 'sink') cell.add(...sink(b.w, deep, counter, slab, top), faucet(counter, -deep / 2 + 0.09));
    else cell.add(part(b.w, slab, deep + (b.kind === 'corner' ? 0 : 0.015), 0, counter - slab, b.kind === 'corner' ? 0 : 0.0075, top));
    cell.add(part(b.w, cfg.upperY - counter, 0.008, 0, counter, -deep / 2 + 0.004, b.kind === 'hob' ? metal : splash));
    if (b.kind === 'drawers') for (const [k, share] of [0.42, 0.34, 0.24].entries()) { const y = plinth + baseH * [0, 0.42, 0.76][k]; door(cell, b.w, baseH * share, 0, y, z, front, 'top'); }
    else if (b.kind === 'cabinet' || b.kind === 'sink') { const n = b.w > 0.55 ? 2 : 1; for (let k = 0; k < n; k++) door(cell, b.w / n, baseH, -b.w / 2 + (b.w / n) * (k + 0.5), plinth, z, front, 'top'); }
    if (b.kind === 'hob') { cell.add(hob(b.w, deep, counter, plinth, baseH, o.kitchen.hob.on), hood(b.w, deep, project.room.height, o.kitchen.hood.on)); continue; }
    if (!b.upper) continue;
    const uh = ceil - cfg.upperY, uz = -deep / 2 + cfg.upperD / 2, face = -deep / 2 + cfg.upperD + T / 2 - 0.004;
    cell.add(part(b.w, uh, cfg.upperD - 0.004, 0, cfg.upperY, uz, body));
    if (b.kind === 'corner') { cell.add(part(b.w, uh, deep - cfg.upperD, 0, cfg.upperY, deep / 2 - (deep - cfg.upperD) / 2, body)); continue; }
    const n = b.w > 0.55 ? 2 : 1;
    for (let k = 0; k < n; k++) door(cell, b.w / n, uh, -b.w / 2 + (b.w / n) * (k + 0.5), cfg.upperY, face, upperFront, 'bottom');
  }
  group.traverse((node) => { if (node instanceof Mesh) node.userData.kitchen = true; });
  return group;
}
