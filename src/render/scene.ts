import {
  BoxGeometry, BufferGeometry, Color, DoubleSide, EdgesGeometry, Float32BufferAttribute, Group, InstancedMesh, LineBasicMaterial,
  LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, ShapeGeometry,
  type Material,
} from 'three/webgpu';
import editor from '../../config/editor.json';
import type { Heater, Opening, Project, SceneObject, Selection, Vec2, Rot, Vec3 } from '../contracts';
import { footprint, isBaseboard } from '../geometry/objects';
import { ceilingOf, outlineOf, roomCorners, roomWalls } from '../geometry/shape';
import { AUX, CELL, type VoxelGrid } from '../voxel/voxelizer';
import { isKitchen } from '../kitchen/layout';
import { wallCracks } from '../leaks/cracks';
import { nicheOf } from '../placement/snap';
import { holeOutline } from '../annex/stairs';
import { isAbove } from '../annex/plan';
import { annexModels } from './annex/shell';
import { stairModel } from './annex/stair';
import { deviceModel, tulle } from './devices/devices';
import { kitchenModel } from './kitchen/kitchen';
import { chandelier, nightstand, sconce, tv } from './living/fixtures';
import { bench, cornerSofa } from './living/seating';
import { decorModel } from './decor/plant';
import { furnitureModel, part } from './models/furniture';
import { treeProxy } from './outdoor/tree';
import { personModel } from './people/person';
import { openingModel } from './models/openings';
import { casterOf } from './shell/casters';
import { crackMesh, openingMark } from './shell/marks';
import { ceilingMesh, floorMaterial, outerArc, outlineShape, wallMaterial, wallMatrix, wallSolids, wallStub, type CornerFace } from './models/walls';

export interface PickInfo { selection: Selection; drag: 'floor' | 'wall' | 'none' }
export interface WallCut { holder: Object3D; stub: Object3D; a: Vec2; n: Vec2 }
export interface Built { group: Group; pickables: Object3D[]; cuts: WallCut[]; ceiling: { mesh: Object3D; base: number } }

const COLOR = {
  floor: 0xd9d4c7, wall: 0xeeeae2, glass: 0x7fb8e6, door: 0x8a5a36, frame: 0x3b4252, select: 0x1a66d6, off: 0x9aa0a8,
  radiator: 0xd9534f, floorHeat: 0xf0a04b, electric: 0xc0392b, carpet: 0xa77bb5, curtain: 0x6c8ebf, vent: 0xe9e9e6, wardrobe: 0x9c7a54,
  sofa: 0x5f8a6b, table: 0xb08d57, bed: 0x7d8fb3, box: 0x8d8d8d, purifier: 0x4bb3a7, bench: 0xa87c4f, nightstand: 0x8a6a4a, kitchen: 0xe4e1d9, person: 0x3f6fb5, stair: 0xb08d57, chair: 0xc89a64, armchair: 0x4f7470, dresser: 0xe4ddd0, plant: 0x3f8247,
} as const;
const VOXEL_COLOR: Record<number, number> = { [CELL.SOLID]: 0x6b7280, [CELL.HEATER]: 0xe24a33, [CELL.PORT]: 0x2e9be6, [CELL.PURIFIER]: 0x2fb39f, [CELL.VENT]: 0xf2b134, [CELL.GAP]: 0xf2b134 };
const NICHE_BASE = 0.004;
const ITEM_COLOR: Record<string, number> = { floor: COLOR.floorHeat };

function outline(x0: number, y0: number, x1: number, y1: number, color: number): LineSegments {
  const p = [x0, y0, 0, x1, y0, 0, x1, y0, 0, x1, y1, 0, x1, y1, 0, x0, y1, 0, x0, y1, 0, x0, y0, 0];
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(p, 3));
  return new LineSegments(geometry, new LineBasicMaterial({ color }));
}

function panel(width: number, height: number, cx: number, cy: number, material: Material): Mesh {
  const mesh = new Mesh(new PlaneGeometry(width, height), material);
  mesh.position.set(cx, cy, 0);
  return mesh;
}

function buildOpening(o: Opening, th: number, selected: boolean): Group {
  const holder = new Group();
  const x0 = o.offset, x1 = o.offset + o.width, y0 = o.sill, y1 = o.sill + o.height;
  holder.add(...openingModel(o, th));
  if (selected) {
    const line = outline(x0, y0, x1, y1, COLOR.select);
    line.position.z = -0.02;
    holder.add(line);
  }
  const pick = panel(o.width, o.height, (x0 + x1) / 2, (y0 + y1) / 2, new MeshBasicMaterial({ side: DoubleSide }));
  pick.visible = false;
  pick.userData.proxy = true;
  holder.add(pick);
  holder.userData.pick = { selection: { type: 'opening', id: o.id }, drag: 'wall' } satisfies PickInfo;
  return holder;
}

function selectionBox(size: Vec3): LineSegments {
  const line = new LineSegments(new EdgesGeometry(new BoxGeometry(size[0], size[1], size[2])), new LineBasicMaterial({ color: COLOR.select }));
  line.position.y = size[1] / 2;
  return line;
}

function itemMesh(size: Vec3, color: number, selected: boolean): Mesh {
  const geometry = new BoxGeometry(size[0], size[1], size[2]);
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color, roughness: 0.6 }));
  mesh.castShadow = mesh.receiveShadow = true;
  if (selected) mesh.add(new LineSegments(new EdgesGeometry(geometry), new LineBasicMaterial({ color: COLOR.select })));
  return mesh;
}

function livingModel(o: SceneObject): Group | null {
  if (o.kind === 'bench') return bench(o.size, o.corner, o.seatM ?? editor.parts.bench.seatM);
  if (o.kind === 'nightstand') return nightstand(o.size);
  if (o.kind === 'person') return personModel(o);
  return o.kind === 'sofa' && o.corner ? cornerSofa(o.size, o.corner, o.seatM ?? editor.parts.sofa.seatM, o.catalogId === editor.styles.sofaFabric ? 'fabric' : 'leather') : null;
}

function fixtureModel(h: Heater): Group | null {
  if (h.kind === 'tv') return tv(h);
  if (h.kind === 'lamp') return chandelier(h.size, h.on);
  return h.kind === 'sconce' ? sconce(h.size, h.on) : null;
}

export function buildScene(project: Project, selection: Selection): Built {
  const group = new Group();
  const pickables: Object3D[] = [];
  const points = outlineOf(project.room), walls = roomWalls(project.room);
  const isSelected = (type: string, id: string) => selection.type === type && 'id' in selection && selection.id === id;
  const roomPick: PickInfo = { selection: { type: 'room' }, drag: 'none' };

  const hole = holeOutline(project), up = isAbove(project), annex = annexModels(project, selection);
  group.add(annex.group);
  const floor = new Mesh(new ShapeGeometry(outlineShape(points, hole && !up ? [hole] : [])).rotateX(Math.PI / 2), floorMaterial(project.room.floor));
  floor.userData.pick = roomPick;
  floor.receiveShadow = true;
  group.add(floor);
  pickables.push(floor);

  const info = ceilingOf(project.room), ceiling = ceilingMesh(points, info, project.room.ceilingColor, up ? hole : null);
  ceiling.userData.pick = roomPick;
  group.add(ceiling, casterOf(ceiling));
  pickables.push(ceiling, ...annex.pickables);

  const th = project.room.wallThickness;
  const faces = roomCorners(project.room).map((corner, i, all): CornerFace => ({ corner, outer: outerArc(corner, walls[(i + all.length - 1) % all.length], walls[i], th) }));
  const cuts: WallCut[] = [], niches = project.objects.flatMap((o) => { const n = nicheOf(o, walls); return n ? [n] : []; }), cracks = wallCracks(project, walls);
  const marked = (o: Opening) => selection.type === 'openings' && (selection.kind === 'all' || selection.kind === o.kind);
  const wallGroups = walls.map((wall, i) => {
    const holder = new Group(), local = new Group(), frames = new Group();
    frames.matrixAutoUpdate = false;
    local.matrixAutoUpdate = false;
    local.matrix.copy(wallMatrix(wall));
    frames.matrix.copy(local.matrix);
    const own = project.openings.filter((o) => o.wall === wall.index);
    for (const o of own) {
      const model = buildOpening(o, th, isSelected('opening', o.id));
      local.add(model);
      frames.add(casterOf(model));
      pickables.push(model);
    }
    const ends = [faces[i], faces[(i + 1) % faces.length]] as const;
    for (const mesh of wallSolids(wall, ...ends, project.room.height, th, [...own, ...niches.filter((n) => n.wall === wall.index).map((n) => ({ offset: n.from, width: n.to - n.from, sill: 0, height: n.height }))], wallMaterial(project.room.wallMaterial))) {
      mesh.userData.pick = roomPick;
      mesh.userData.wall = wall.index;
      mesh.receiveShadow = true;
      pickables.push(mesh);
      holder.add(mesh);
      group.add(casterOf(mesh));
    }
    const stub = wallStub(...ends), seams = crackMesh(cracks.filter((c) => c.wall === wall.index)), hidden = new Group();
    stub.visible = false;
    if (seams) local.add(seams);
    hidden.matrixAutoUpdate = false;
    hidden.matrix.copy(local.matrix);
    for (const o of own.filter(marked)) { local.add(openingMark(o, -0.02, false)); hidden.add(openingMark(o, th / 2, true)); }
    stub.add(hidden);
    holder.add(local);
    group.add(holder, stub, frames);
    cuts.push({ holder, stub, a: wall.a, n: wall.n });
    return local;
  });

  const holderOf = (model: Group, rotY: number, size: Vec3, pos: Vec3, selected: boolean, pick: PickInfo, parent: Object3D = group) => {
    const holder = new Group(), [ex, ez] = footprint(size, rotY as Rot);
    model.rotation.y = (rotY * Math.PI) / 180;
    model.traverse((part) => { part.castShadow = part.receiveShadow = true; });
    holder.add(model);
    if (selected) holder.add(selectionBox([ex, size[1], ez]));
    holder.position.set(pos[0], pos[1], pos[2]);
    holder.userData.pick = pick;
    parent.add(holder);
    pickables.push(holder);
  };
  for (const h of project.heaters) {
    const [ex, ez] = footprint(h.size, h.rotY), device = fixtureModel(h) ?? deviceModel(isBaseboard(h) ? 'baseboard' : h.kind, h.size, h.on);
    if (device) {
      holderOf(device, h.rotY, h.size, h.pos, isSelected('heater', h.id), { selection: { type: 'heater', id: h.id }, drag: 'floor' });
      continue;
    }
    const mesh = itemMesh([ex, h.size[1], ez], h.on ? (ITEM_COLOR[h.kind] ?? COLOR[h.kind as 'radiator' | 'electric']) : COLOR.off, isSelected('heater', h.id));
    mesh.position.set(h.pos[0], h.pos[1] + h.size[1] / 2, h.pos[2]);
    mesh.userData.pick = { selection: { type: 'heater', id: h.id }, drag: 'floor' } satisfies PickInfo;
    group.add(mesh);
    pickables.push(mesh);
  }
  for (const o of project.objects) {
    const selected = isSelected('object', o.id);
    if (o.kind === 'tree') { const proxy = treeProxy(o, project.env.month ?? 1, selected, selectionBox); group.add(proxy); pickables.push(proxy); continue; }
    const window = o.kind === 'curtain' ? project.openings.find((w) => w.id === o.attachTo) : undefined;
    if (window && wallGroups[window.wall]) {
      const holder = new Group(), sheet = tulle(o.size[0], o.size[1]);
      sheet.position.y = o.size[1] / 2;
      holder.add(sheet);
      if (selected) holder.add(selectionBox(o.size));
      holder.position.set(window.offset + window.width / 2, o.pos[1], -editor.curtainGap);
      holder.userData.pick = { selection: { type: 'object', id: o.id }, drag: 'none' } satisfies PickInfo;
      wallGroups[window.wall].add(holder);
      pickables.push(holder);
      continue;
    }
    const [ex, ez] = footprint(o.size, o.rotY);
    const model = (isKitchen(o) ? kitchenModel(o, project) : o.kind === 'stair' ? stairModel(o, project) : null) ?? livingModel(o) ?? decorModel(o) ?? furnitureModel(o) ?? deviceModel(o.kind, o.size), niche = nicheOf(o, walls);
    if (model && niche) model.add(part(o.size[0], NICHE_BASE, o.size[2], 0, 0, 0, wallMaterial(project.room.wallMaterial)));
    if (model) {
      holderOf(model, o.rotY, o.size, o.pos, selected, { selection: { type: 'object', id: o.id }, drag: 'floor' }, (niche && cuts[niche.wall].holder) || group);
      continue;
    }
    const mesh = itemMesh([ex, o.size[1], ez], COLOR[o.kind], selected);
    mesh.position.set(o.pos[0], o.pos[1] + o.size[1] / 2, o.pos[2]);
    mesh.userData.pick = { selection: { type: 'object', id: o.id }, drag: 'floor' } satisfies PickInfo;
    group.add(mesh);
    pickables.push(mesh);
  }
  group.updateMatrixWorld(true);
  return { group, pickables, cuts, ceiling: { mesh: ceiling, base: info.base } };
}

export function buildVoxelShell(grid: VoxelGrid): InstancedMesh | null {
  const { nx, ny, dx, origin } = grid.meta;
  const { types, aux } = grid;
  const shown = (c: number) => types[c] in VOXEL_COLOR && (types[c] !== CELL.SOLID || (aux[c] & AUX.INDEX) > 0);
  const cells: number[] = [];
  const steps = [1, -1, nx, -nx, nx * ny, -nx * ny];
  for (let c = 0; c < types.length; c++) {
    if (!shown(c)) continue;
    if (steps.some((s) => c + s < 0 || c + s >= types.length || types[c + s] !== types[c])) cells.push(c);
  }
  if (cells.length === 0) return null;
  const mesh = new InstancedMesh(new BoxGeometry(dx, dx, dx), new MeshLambertMaterial({ transparent: true, opacity: 0.55, depthWrite: false }), cells.length);
  const matrix = new Matrix4(), color = new Color();
  cells.forEach((c, n) => {
    const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
    matrix.setPosition(origin[0] + (i + 0.5) * dx, origin[1] + (j + 0.5) * dx, origin[2] + (k + 0.5) * dx);
    mesh.setMatrixAt(n, matrix);
    mesh.setColorAt(n, color.setHex(VOXEL_COLOR[types[c]]));
  });
  return mesh;
}
