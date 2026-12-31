import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { pmremTexture } from 'three/tsl';
import { Color, DirectionalLight, HemisphereLight, Matrix4, PCFSoftShadowMap, PMREMGenerator, Texture, Vector3, type Scene, type WebGPURenderer } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; top: number; low?: number } // low = ground level
export interface Lighting { sun: DirectionalLight; fit(room: Box, tree: Box | null): void; setShadows(on: boolean): void; touch(): void }
export const CASTER_LAYER = 1; // invisible copies of walls and ceiling: drawn only in the sun shadow and the floor reflection
const cfg = editor.look, beamCfg = cfg.beam;
let daylight: ((dir: number[] | null, level: number, warm: number, direct: number) => void) | null = null, relight: ((map: Texture) => void) | null = null;
// dir: direction to the sun (null = no sun), level 0..1 daylight, warm 0..1 sunset / sunrise tint, direct 0..1 strength of direct light
export const setDaylight = (dir: number[] | null, level: number, warm: number, direct: number): void => daylight?.(dir, level, warm, direct);
export const setSkyLight = (map: Texture): void => relight?.(map);
export const skyEnv = pmremTexture(new Texture()); // outdoor sky light (IBL): for the tree and the glass

export function createLighting(renderer: WebGPURenderer, scene: Scene): Lighting {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const hemi = new HemisphereLight(new Color(cfg.hemi.sky), new Color(cfg.hemi.ground), cfg.hemi.intensity);
  // key: soft general light inside the room (passes through walls, only furniture casts shadows); sun: the real sun, blocked by walls, ceiling and the tree
  const key = new DirectionalLight(new Color(cfg.sun.color), cfg.sun.intensity), sun = new DirectionalLight(new Color(cfg.sun.color), 0), fill = new DirectionalLight(new Color(cfg.fill.color), cfg.fill.intensity);
  fill.position.fromArray(cfg.fill.dir);
  for (const [light, px, normalBias] of [[key, cfg.sun.shadowPx, cfg.sun.normalBias], [sun, beamCfg.shadowPx, beamCfg.normalBias]] as const) {
    light.castShadow = true;
    light.shadow.mapSize.set(px, px);
    light.shadow.radius = cfg.sun.radius;
    light.shadow.bias = cfg.sun.bias;
    light.shadow.normalBias = normalBias;
    light.shadow.autoUpdate = false;
    scene.add(light, light.target);
  }
  sun.shadow.camera.layers.enable(CASTER_LAYER);
  scene.add(hemi, fill);
  const pmrem = new PMREMGenerator(renderer), indoor = pmrem.fromScene(new RoomEnvironment()).texture;
  scene.environment = indoor;
  scene.environmentIntensity = cfg.env;
  skyEnv.value = indoor;
  const noon = new Color(cfg.sun.color), dusk = new Color(cfg.sun.warm), studio = new Vector3().fromArray(cfg.sun.dir).normalize(), dir = studio.clone(), at = new Vector3(), basis = new Matrix4(), inverse = new Matrix4();
  let room: Box | null = null, tree: Box | null = null, shadows = true, direct = 0, level = 1;

  const redraw = () => { key.shadow.needsUpdate = sun.shadow.needsUpdate = true; }, touch = () => { if (shadows) redraw(); };
  const power = () => {
    key.intensity = cfg.sun.intensity * level * (shadows && direct > 0 ? beamCfg.key : 1);
    sun.intensity = shadows ? beamCfg.intensity * direct : 0;
  };
  const place = () => {
    if (!room) return;
    const { minX, maxX, minZ, maxZ, top } = room, center = new Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2), half = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 0.5, reach = half + top * 2, small = key.shadow.camera;
    key.target.position.copy(center);
    key.position.copy(center).addScaledVector(studio, reach);
    Object.assign(small, { left: -half, bottom: -half, right: half, top: half, near: 0.1, far: reach * 2 });
    // Sun camera: the smallest rectangle that holds the corners of the house and tree and their shadow on the ground
    basis.lookAt(dir, new Vector3(), Math.abs(dir.y) > 0.999 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0));
    inverse.copy(basis).invert();
    const low = new Vector3(1e9, 1e9, 1e9), high = new Vector3(-1e9, -1e9, -1e9), fall = Math.max(0.02, dir.y);
    for (const b of tree ? [room, tree] : [room]) for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) for (const y of [b.low ?? 0, b.top]) {
      const p: Vec3 = [x, y, z], run = Math.min(beamCfg.groundM, (y - (room.low ?? 0)) / fall);
      for (const far of [0, run]) { at.fromArray(p).addScaledVector(dir, -far).applyMatrix4(inverse); low.min(at); high.max(at); }
    }
    const pad = 0.3, depth = high.z - low.z + 2 * pad, big = sun.shadow.camera;
    sun.position.set((low.x + high.x) / 2, (low.y + high.y) / 2, high.z + pad).applyMatrix4(basis);
    sun.target.position.copy(sun.position).sub(dir);
    Object.assign(big, { left: -(high.x - low.x) / 2 - pad, right: (high.x - low.x) / 2 + pad, bottom: -(high.y - low.y) / 2 - pad, top: (high.y - low.y) / 2 + pad, near: 0, far: depth });
    sun.shadow.bias = -beamCfg.biasM / depth;
    for (const light of [key, sun]) { light.shadow.camera.updateProjectionMatrix(); light.target.updateMatrixWorld(); }
    redraw();
  };
  daylight = (to, day, warm, beam) => {
    const base = cfg.night + (1 - cfg.night) * day;
    dir.fromArray(to ?? cfg.sun.dir).normalize();
    direct = to ? beam : 0;
    level = day;
    sun.color.copy(noon).lerp(dusk, warm);
    key.color.copy(sun.color);
    hemi.intensity = cfg.hemi.intensity * base;
    fill.intensity = cfg.fill.intensity * base;
    scene.environmentIntensity = cfg.env * base;
    power();
    place();
  };
  relight = (map) => {
    const old = skyEnv.value;
    skyEnv.value = (pmrem as unknown as { fromEquirectangular(map: Texture): { texture: Texture } }).fromEquirectangular(map).texture;
    map.dispose();
    if (old !== indoor) old.dispose();
  };
  return {
    sun, touch,
    fit(nextRoom, nextTree) { room = nextRoom; tree = nextTree; place(); },
    setShadows(on) {
      if (on === shadows) return;
      shadows = on;
      key.shadow.intensity = on ? 1 : 0;
      power();
      redraw();
    },
  };
}
