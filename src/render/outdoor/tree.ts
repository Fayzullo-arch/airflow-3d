import { attribute, float, mix, normalLocal, normalWorld, positionLocal, smoothstep, texture, transformNormalToView, uniform, uv, vec3, wgslFn } from 'three/tsl';
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float16BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshSSSNodeMaterial, MeshStandardNodeMaterial, Sphere, SphereGeometry, Vector2, Vector3, Vector4, type LineSegments } from 'three/webgpu';
import editor from '../../../config/editor.json';
import physics from '../../../config/physics.json';
import type { Project, SceneObject, Vec3 } from '../../contracts';
import { weatherOf } from '../../solar/weather';
import { crownOf, seasonOf, treeOf } from '../../tree/crown';
import { skyEnv } from '../look/lighting';
import type { PickInfo } from '../scene';
import { bytes, picture } from './assets';

const cfg = editor.outdoor.tree, S = cfg.sway;
type Host = { overlay: Group; invalidate(): void; setAnimator(fn: ((dt: number) => void) | null, key?: string): void };
interface Part { name: 'trunk' | 'branch' | 'leaf'; verts: number; tris: number; offset: number }
interface Head { low: [number, number, number]; scale: number; parts: Part[] }
export interface TreeView { sync(project: Project, running: boolean, eco: boolean): void }

// Wind: the trunk bends quadratically (pressure U^2), branches move in their own phase, leaves flutter from stalk to tip. wind = (direction x, z, speed m/s, height m), offsets in meters
const sway = wgslFn(`fn sway(p: vec3f, flutter: f32, phase: f32, wind: vec4f, amp: vec4f, time: f32) -> vec3f {
  let h = clamp(p.y / wind.w, 0.0, 1.0);
  let along = vec3f(wind.x, 0.0, wind.y);
  let aside = vec3f(-wind.y, 0.0, wind.x);
  let gust = 0.7 + 0.2 * sin(time * 0.8) + 0.1 * sin(time * 2.1 + 1.7);
  let limb = amp.y * smoothstep(0.1, 1.4, length(p.xz)) * (0.6 + 0.4 * gust);
  let a = time * 2.4 + p.x * 1.9 + p.z * 1.3 + p.y * 0.8;
  let leaf = amp.z * flutter * sin(time * (7.0 + 5.0 * phase) + phase * 40.0 + p.y * 3.0);
  return p + (along * gust + aside * 0.22 * sin(time * 1.6)) * amp.x * h * h + vec3f(sin(a), 0.5 * sin(1.3 * a + 1.0), cos(0.9 * a)) * limb + (along * 0.6 + vec3f(0.0, 1.0, 0.0) + aside * 0.4) * leaf;
}`);

function geometryOf(buffer: ArrayBuffer, start: number, part: Part): BufferGeometry {
  let at = start + part.offset;
  const take = <T>(make: new (b: ArrayBuffer, o: number, n: number) => T, count: number, size: number): T => { const list = new make(buffer, at, count); at += count * size; return list; };
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(take(Int16Array, 4 * part.verts, 2), 4, true));
  geometry.setAttribute('normal', new BufferAttribute(take(Int8Array, 4 * part.verts, 1), 4, true));
  geometry.setAttribute('uv', new Float16BufferAttribute(take(Uint16Array, 2 * part.verts, 2), 2));
  geometry.setIndex(new BufferAttribute(take(Uint32Array, 3 * part.tris, 4), 1));
  geometry.boundingSphere = new Sphere(new Vector3(0.15, 2.3, 0.7), 3.6);
  return geometry;
}

export function treeProxy(o: SceneObject, month: number, selected: boolean, box: (size: Vec3) => LineSegments): Group {
  const holder = new Group(), crown = crownOf({ ...o, pos: [o.pos[0], 0, o.pos[2]] }, month), material = new MeshBasicMaterial(), share = crown.leaf > 0 ? 0.85 : 0.6;
  const ball = new Mesh(new SphereGeometry(1, 16, 12), material), trunk = new Mesh(new CylinderGeometry(cfg.pickM, cfg.pickM, crown.center[1], 10), material);
  ball.position.set(crown.center[0] - o.pos[0], crown.center[1], crown.center[2] - o.pos[2]);
  ball.scale.set(...crown.radii).multiplyScalar(share);
  trunk.position.y = crown.center[1] / 2;
  for (const mesh of [ball, trunk]) { mesh.visible = false; mesh.userData.proxy = true; holder.add(mesh); }
  if (selected) {
    const frame = box([2 * crown.radii[0], 2 * crown.radii[1], 2 * crown.radii[2]]);
    frame.position.set(ball.position.x, crown.center[1], ball.position.z);
    holder.add(frame);
  }
  holder.position.set(...o.pos);
  holder.userData.pick = { selection: { type: 'object', id: o.id }, drag: 'floor' } satisfies PickInfo;
  return holder;
}

export function createTree(view: Host): TreeView {
  const group = new Group(), wind = uniform(new Vector4(1, 0, 0, physics.tree.model.heightM)), amp = uniform(new Vector4()), time = uniform(0), snow = uniform(0), dim = uniform(1), tint = uniform(new Color()), tintB = uniform(new Color()), dye = uniform(0), low = uniform(new Vector3()), span = uniform(1);
  let leaves: Mesh | null = null, leafTris = 0, loading = false, last: [Project, boolean, boolean] | null = null, key = '', previewUntil = 0, timer = 0, moving = false;
  group.visible = false;
  group.userData.mirror = true;
  group.userData.scenery = true;
  view.overlay.add(group);

  const materialOf = (name: Part['name']) => {
    const [map, nor, arm] = (['map', 'nor', 'arm'] as const).map((kind) => picture(`tree/${name}-${kind}.webp`, { srgb: kind === 'map', repeat: true }).texture), leaf = name === 'leaf';
    const material = leaf ? new MeshSSSNodeMaterial({ side: DoubleSide }) : new MeshStandardNodeMaterial({ normalMap: nor, normalScale: new Vector2(1, -1), aoMap: arm }), raw = attribute('position', 'vec4'), phase = attribute('normal', 'vec4').w;
    material.positionNode = sway({ p: raw.xyz.mul(span).add(low), flutter: raw.w, phase, wind, amp, time }) as unknown as typeof material.positionNode;
    material.envNode = skyEnv;
    material.roughnessNode = texture(arm, uv()).g;
    const color = texture(map, uv()).rgb;
    if (material instanceof MeshSSSNodeMaterial) {
      const lum = color.dot(vec3(0.3, 0.59, 0.11)).mul(cfg.dyeGain), shown = mix(color.mul(cfg.leafGain), mix(tint, tintB, phase).mul(lum), dye).mul(dim).toVar(), out = positionLocal.sub(vec3(0.26, 2.6, 0.74)).normalize();
      material.colorNode = shown;
      material.normalNode = transformNormalToView(mix(normalLocal, out, cfg.roundness).normalize()).normalize() as unknown as typeof material.normalNode;
      material.thicknessColorNode = shown.mul(vec3(...(cfg.glowTint as [number, number, number])));
      const [distort, ambient, gain, power, scale] = cfg.glow.map((v) => float(v));
      Object.assign(material, { thicknessDistortionNode: distort, thicknessAmbientNode: ambient, thicknessAttenuationNode: gain, thicknessPowerNode: power, thicknessScaleNode: scale });
    } else material.colorNode = mix(color, vec3(0.86, 0.9, 0.95), smoothstep(0.35, 0.75, normalWorld.y).mul(snow)).mul(dim);
    return material;
  };
  const load = async (): Promise<void> => {
    loading = true;
    const buffer = await bytes('tree/tree.bin'), length = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as Head;
    low.value.fromArray(head.low);
    span.value = head.scale;
    for (const part of head.parts) {
      const mesh = new Mesh(geometryOf(buffer, 4 + length, part), materialOf(part.name));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.raycast = () => undefined;
      group.add(mesh);
      if (part.name === 'leaf') { leaves = mesh; leafTris = part.tris; }
    }
    if (last) dress(...last);
    view.invalidate();
  };
  const move = (dt: number) => { time.value += dt * (S.rate[0] + S.rate[1] * wind.value.z); };
  const apply = (running: boolean) => {
    const on = group.visible && wind.value.z >= S.minMs && (running || performance.now() < previewUntil);
    if (on === moving) return;
    moving = on;
    view.setAnimator(on ? move : null, 'tree');
  };
  const dress = (project: Project, running: boolean, eco: boolean) => {
    const tree = treeOf(project), { env } = project;
    group.visible = tree !== undefined;
    if (!tree) return apply(running);
    const s = tree.size[1] / physics.tree.model.heightM, season = seasonOf(env.month ?? 1), w = weatherOf(env), turn = (tree.rotY * Math.PI) / 180, c = Math.cos(turn), d = Math.sin(turn), u = w.speedMs, colors = cfg.seasons[season];
    group.position.set(...tree.pos);
    group.rotation.y = turn;
    group.scale.setScalar(s);
    wind.value.set(w.wind[0] * c - w.wind[1] * d, w.wind[0] * d + w.wind[1] * c, u, physics.tree.model.heightM);
    amp.value.set(Math.min(S.bend[1], S.bend[0] * u * u), Math.min(S.limb[1], S.limb[0] * u), Math.min(S.leaf[1], S.leaf[0] * u), 0);
    snow.value = w.cover;
    dim.value = cfg.night + (1 - cfg.night) * w.day;
    tint.value.set(colors.a);
    tintB.value.set(colors.b);
    dye.value = colors.dye;
    if (leaves) {
      const share = physics.tree.leafShare[season] * (eco ? cfg.ecoShare : 1);
      leaves.visible = share > 0;
      leaves.geometry.setDrawRange(0, 3 * Math.round(leafTris * share));
    }
    const next = JSON.stringify([w.wind, u]);
    if (next !== key) {
      key = next;
      previewUntil = performance.now() + editor.weather.previewMs;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { if (last) apply(last[1]); }, editor.weather.previewMs + 20);
    }
    apply(running);
  };
  return {
    sync(project, running, eco) {
      if (last && last[0] === project && last[1] === running && last[2] === eco) return;
      const fresh = last?.[0] !== project || last[2] !== eco;
      last = [project, running, eco];
      if (!loading && treeOf(project)) void load().catch((error: unknown) => console.warn('tree not loaded', error));
      if (fresh) { dress(project, running, eco); view.invalidate(); } else apply(running);
    },
  };
}
