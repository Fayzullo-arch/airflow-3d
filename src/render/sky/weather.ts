import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, positionGeometry, uniform, varying, wgslFn } from 'three/tsl';
import { Color, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Project } from '../../contracts';
import { houseBox } from '../../annex/plan';
import { weatherOf, type Weather } from '../../solar/weather';

const cfg = editor.weather, box = cfg.box, LAYERS = ['puff', 'grain', 'streak', 'snow'] as const;
type Kind = (typeof LAYERS)[number];
type Host = { overlay: Group; invalidate(): void; setAnimator(fn: ((dt: number) => void) | null, key?: string): void };
export interface WeatherView { group: Group; sync(project: Project, running: boolean, eco: boolean): void; shown(): Record<Kind, number> }

const place = wgslFn(`fn place(seed: vec4f, drift: vec3f, low: vec3f, size: vec3f, sway: f32, time: f32) -> vec3f {
  let pace = (floor(seed.w * 3.0) + 3.0) / 4.0;
  let wave = vec3f(sin(time * 1.3 + seed.w * 40.0), 0.4 * sin(time * 0.9 + seed.w * 90.0), cos(time * 1.1 + seed.w * 70.0)) * sway;
  let p = seed.xyz * size + drift * pace + wave;
  return low + p - floor(p / size) * size;
}`);
const fade = wgslFn(`fn fade(p: vec3f, eye: vec3f, low: vec3f, size: vec3f) -> f32 {
  let q = (p - low) / size;
  let side = min(min(q.x, 1.0 - q.x), min(q.z, 1.0 - q.z));
  return smoothstep(0.0, 0.16, side) * smoothstep(0.0, 0.12, 1.0 - q.y) * smoothstep(0.0, 0.02, q.y) * smoothstep(0.8, 3.0, length(p - eye));
}`);
const clear = wgslFn(`fn clear(p: vec3f, eye: vec3f, roomLow: vec3f, roomHigh: vec3f, soft: f32) -> f32 {
  let ray = p - eye;
  let safe = select(ray, vec3f(1e-5), abs(ray) < vec3f(1e-5));
  let a = (roomLow - eye) / safe;
  let b = (roomHigh - eye) / safe;
  let near = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
  let far = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  let chord = (far - max(near, 0.0)) * length(ray);
  return select(1.0, 1.0 - smoothstep(0.0, soft, chord), far > 1.0);
}`);
const quad = wgslFn(`fn quad(p: vec3f, corner: vec3f, flow: vec3f, width: f32, stretch: f32, pixel: f32, vary: f32, view: mat4x4f) -> vec4f {
  let c = view * vec4f(p, 1.0);
  let dir = (view * vec4f(flow, 0.0)).xyz;
  let along = length(dir.xy) / max(length(dir), 1e-5);
  let d = select(vec2f(1.0, 0.0), dir.xy / max(length(dir.xy), 1e-5), along > 1e-3);
  let w = max(width * (0.6 + 0.8 * vary), -c.z * pixel);
  let at = d * corner.x * (w + stretch * along) + vec2f(-d.y, d.x) * corner.y * w;
  return vec4f(c.xyz + vec3f(at, 0.0), 1.0);
}`);
const soft = wgslFn(`fn soft(corner: vec3f, power: f32) -> f32 { return pow(max(0.0, 1.0 - 4.0 * dot(corner.xy, corner.xy)), power); }`);

function seeds(count: number, start: number): InstancedBufferAttribute {
  let seed = start;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  return new InstancedBufferAttribute(Float32Array.from({ length: 4 * count }, rand), 4);
}

export function createWeather(view: Host): WeatherView {
  const group = new Group(), low = uniform(new Vector3()), size = uniform(new Vector3(1, 1, 1)), roomLow = uniform(new Vector3()), roomHigh = uniform(new Vector3()), time = uniform(0);
  const layers = LAYERS.map((kind, k) => {
    const c = cfg.layers[kind], plane = new PlaneGeometry(1, 1), geometry = new InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('normal', plane.getAttribute('normal'));
    geometry.setAttribute('seed', seeds(c.max, cfg.seed + 977 * k));
    const drift = uniform(new Vector3()), flow = uniform(new Vector3(1, 0, 0)), stretch = uniform(0), opacity = uniform(0), tint = uniform(new Color(c.color)), seed = attribute('seed', 'vec4');
    const at = varying(place({ seed, drift, low, size, sway: uniform(c.sway), time }));
    const seen = varying(fade({ p: at, eye: cameraPosition, low, size }));
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const spot = quad({ p: at, corner: positionGeometry, flow, width: uniform(c.widthM), stretch, pixel: uniform(c.pixel), vary: seed.z, view: cameraViewMatrix });
    material.vertexNode = cameraProjectionMatrix.mul(spot);
    material.colorNode = tint;
    material.opacityNode = soft({ corner: varying(positionGeometry), power: uniform(c.power) }).mul(seen).mul(clear({ p: varying(cameraWorldMatrix.mul(spot).xyz), eye: cameraPosition, roomLow, roomHigh, soft: uniform(cfg.softM) })).mul(opacity);
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = cfg.renderOrder + k;
    mesh.raycast = () => undefined;
    group.add(mesh);
    return { kind, c, geometry, mesh, drift, flow, stretch, opacity, tint, speed: new Vector3(), count: 0 };
  });
  view.overlay.add(group);

  let built: Project | null = null, key = '', running = false, eco = false, previewUntil = 0, timer = 0, moving = false;
  const move = (dt: number) => {
    time.value += dt;
    for (const layer of layers) {
      const d = layer.drift.value.addScaledVector(layer.speed, dt), s = size.value;
      d.set(d.x % (4 * s.x), d.y % (4 * s.y), d.z % (4 * s.z));
    }
  };
  const apply = () => {
    const on = layers.some((layer) => layer.mesh.visible) && (running || performance.now() < previewUntil);
    if (on === moving) return;
    moving = on;
    view.setAnimator(on ? move : null, 'weather');
  };
  const level = (kind: Kind, w: Weather) => (kind === 'snow' ? w.snow : kind === 'streak' ? w.gust : w.haze);
  const dress = (w: Weather) => {
    for (const layer of layers) {
      const { c, kind } = layer, amount = level(kind, w), light = cfg.nightLight + (1 - cfg.nightLight) * w.day, pace = c.drift * w.speedMs;
      layer.speed.set(w.wind[0] * pace, -c.fallMs, w.wind[1] * pace);
      layer.flow.value.copy(layer.speed);
      if (layer.flow.value.lengthSq() < 1e-6) layer.flow.value.set(1, 0, 0);
      layer.stretch.value = c.stretchS * pace;
      layer.opacity.value = c.opacity * (c.fadeIn ? amount : Math.min(1, 3 * amount));
      layer.tint.value.set(c.color).multiplyScalar(light);
      layer.count = Math.round(c.max * (c.fadeIn ? Math.sqrt(amount) : amount) * (eco ? cfg.ecoShare : 1));
      layer.geometry.instanceCount = layer.count;
      layer.mesh.visible = layer.count > 0;
    }
  };
  return {
    group,
    sync(project, run, ecoNow) {
      running = run;
      if (project !== built || ecoNow !== eco) {
        built = project;
        eco = ecoNow;
        const b = houseBox(project), w = weatherOf(project.env), next = JSON.stringify(w), g = project.room.wallThickness + cfg.roomGapM;
        low.value.set(b.minX - box.sideM, b.low, b.minZ - box.sideM);
        size.value.set(b.maxX - b.minX + 2 * box.sideM, b.top - b.low + box.aboveM, b.maxZ - b.minZ + 2 * box.sideM);
        roomLow.value.set(b.minX - g, b.low - cfg.slabM, b.minZ - g);
        roomHigh.value.set(b.maxX + g, b.top + g, b.maxZ + g);
        dress(w);
        if (next !== key) {
          key = next;
          previewUntil = performance.now() + cfg.previewMs;
          window.clearTimeout(timer);
          timer = window.setTimeout(apply, cfg.previewMs + 20);
        }
        view.invalidate();
      }
      apply();
    },
    shown: () => Object.fromEntries(layers.map((layer) => [layer.kind, layer.count])) as Record<Kind, number>,
  };
}
