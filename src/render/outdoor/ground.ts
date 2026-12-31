import { cameraPosition, float, lights, mix, positionWorld, smoothstep, texture, uniform, vec2, vec3, wgslFn } from 'three/tsl';
import { BackSide, CircleGeometry, Color, Group, Mesh, MeshBasicNodeMaterial, ShadowNodeMaterial, SphereGeometry, Texture, Vector3, type DirectionalLight } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { skyLight, type FullEnv, type Sun } from '../../solar/sun';
import type { Weather } from '../../solar/weather';
import { seasonOf } from '../../tree/crown';
import { setSkyLight } from '../look/lighting';
import { forget, hdr, picture } from './assets';

// a separate empty Texture for each: three would merge equal ones into one binding
const cfg = editor.outdoor, NAMES = ['winter', 'spring', 'summer', 'autumn'] as const, [TOP, LOW] = cfg.bandDeg;
export interface Outdoor { group: Group; update(env: FullEnv, sun: Sun, weather: Weather, day: number, warm: number): void; center(x: number, z: number, low: number): void } // low = ground level

// Direction -> (u, elevation angle): u = atan2(z, x) / 2 pi, pictures in the order of scripts/assets-sky.py
const angles = wgslFn(`fn angles(d: vec3f) -> vec2f { return vec2f(fract(atan2(d.z, d.x) / 6.2831853), degrees(asin(clamp(d.y, -1.0, 1.0)))); }`);
const patchy = wgslFn(`fn patchy(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  let a = fract(sin(dot(i, vec2f(127.1, 311.7))) * 43758.5453);
  let b = fract(sin(dot(i + vec2f(1.0, 0.0), vec2f(127.1, 311.7))) * 43758.5453);
  let c = fract(sin(dot(i + vec2f(0.0, 1.0), vec2f(127.1, 311.7))) * 43758.5453);
  let d = fract(sin(dot(i + vec2f(1.0, 1.0), vec2f(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}`);

const starry = wgslFn(`fn starry(d: vec3f, cells: f32, share: f32) -> f32 {
  let p = d * cells;
  let i = floor(p);
  let h = fract(sin(dot(i, vec3f(12.9898, 78.233, 37.719))) * 43758.5453);
  let size = 0.25 + 0.35 * fract(h * 917.0);
  return step(share, h) * smoothstep(size, 0.0, length(p - i - 0.5)) * (0.4 + 0.6 * fract(h * 331.0));
}`);

export function createOutdoor(view: { invalidate(): void; sun: DirectionalLight }, painted: Texture): Outdoor {
  const group = new Group(), [band, mask, top, tile] = Array.from({ length: 4 }, () => texture(new Texture())), shown = uniform(0);
  const middle = uniform(new Vector3(0, cfg.eyeM, 0)), light = uniform(new Color(1, 1, 1)), photo = uniform(0), dusty = uniform(new Color(editor.weather.dustSky)), haze = uniform(0), dark = uniform(0), flat = uniform(new Color('#7a7a70'));
  const sunDir = uniform(new Vector3(0, 1, 0)), sunTint = uniform(new Color(cfg.sun.color)), sunPower = uniform(0);
  const at = (el: ReturnType<typeof float>) => float(TOP).sub(el).div(TOP - LOW).clamp(0.0005, 0.9995);

  const toDome = positionWorld.sub(middle).normalize(), look = angles({ d: toDome }), el = look.y;
  const bandColor = band.sample(vec2(look.x, at(el))).rgb, over = smoothstep(cfg.topDeg[0], cfg.topDeg[1], el), sky = mix(bandColor, top.sample(vec2(look.x, float(90).sub(el).div(90).clamp(0.002, 0.998))).rgb, over);
  const open = mask.sample(vec2(look.x, at(el))).r.max(over).mul(shown).add(float(1).sub(shown)).toVar();
  const back = angles({ d: vec3(toDome.x.negate(), toDome.y, toDome.z) }), paint = texture(painted).sample(vec2(back.x, float(0.5).add(el.div(180)))).rgb;
  const night = starry({ d: toDome, cells: float(cfg.stars[0]), share: float(cfg.stars[1]) }).mul(dark).mul(smoothstep(2, 12, el));
  const land = mix(mix(flat, bandColor, shown).mul(light), dusty.mul(light), haze.mul(cfg.hazeLand)), air = mix(paint.add(night), mix(sky.mul(light), dusty.mul(light), haze.mul(cfg.hazeSky)), photo.mul(shown));
  const aim = positionWorld.sub(cameraPosition).normalize().dot(sunDir).clamp(0, 1), disc = smoothstep(Math.cos((cfg.sun.radiusDeg[1] * Math.PI) / 180), Math.cos((cfg.sun.radiusDeg[0] * Math.PI) / 180), aim).mul(cfg.sun.disc);
  const glow = aim.pow(cfg.sun.halo[0]).mul(cfg.sun.halo[1]).add(aim.pow(cfg.sun.wide[0]).mul(cfg.sun.wide[1]));
  const dome = new Mesh(new SphereGeometry(editor.sky.radiusM, 64, 48), new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false }));
  (dome.material as MeshBasicNodeMaterial).colorNode = mix(land, air, open).add(sunTint.mul(sunPower).mul(disc.mul(open).add(glow)));
  dome.renderOrder = -1000;

  // Ground: a seamless texture nearby (at two scales, so that repeats are not visible), the HDRI's own ground far away; its shadow is a separate transparent layer
  const flatPos = positionWorld.xz.sub(middle.xz), far = flatPos.length(), azimuth = angles({ d: vec3(flatPos.x, 0, flatPos.y) }).x, down = middle.y.div(far.max(0.01)).atan().mul(-180 / Math.PI);
  const spot = positionWorld.xz.div(cfg.tileM), turned = vec2(spot.x.mul(0.31).sub(spot.y.mul(0.24)), spot.x.mul(0.24).add(spot.y.mul(0.31))).add(0.37), blend = smoothstep(0.35, 0.65, patchy({ p: positionWorld.xz.mul(cfg.patchPerM) }));
  const near = mix(tile.sample(spot).rgb, tile.sample(turned).rgb, blend.mul(0.6)), grass = mix(near, band.sample(vec2(azimuth, at(down))).rgb, smoothstep(cfg.blendM[0], cfg.blendM[1], far));
  const ground = new Mesh(new CircleGeometry(editor.sky.radiusM, 96).rotateX(-Math.PI / 2), new MeshBasicNodeMaterial({ fog: false }));
  (ground.material as MeshBasicNodeMaterial).colorNode = mix(mix(flat, grass, shown).mul(light), dusty.mul(light), haze.mul(cfg.hazeLand));
  ground.position.y = -cfg.sinkM;
  ground.renderOrder = -999;
  const shadow = new Mesh(new CircleGeometry(cfg.shadowM, 64).rotateX(-Math.PI / 2), new ShadowNodeMaterial({ color: new Color(cfg.shadowColor), transparent: true, depthWrite: false }));
  shadow.position.y = -cfg.sinkM / 2;
  shadow.receiveShadow = true;
  (shadow.material as ShadowNodeMaterial).lightsNode = lights([view.sun]);
  shadow.renderOrder = -998;
  for (const mesh of [dome, ground, shadow]) { mesh.frustumCulled = false; mesh.raycast = () => undefined; group.add(mesh); }

  group.userData.mirror = true;

  let season = -1;
  const files = (n: number) => [`sky/${NAMES[n]}.webp`, `sky/${NAMES[n]}-mask.webp`, `sky/${NAMES[n]}-top.webp`, `sky/${NAMES[n]}-ground.webp`] as const;
  const load = async (next: number): Promise<void> => {
    const old = season, [a, b, c, d] = files(next);
    season = next;
    const list = [picture(a, { srgb: true, mips: false }), picture(b, { mips: false }), picture(c, { srgb: true, mips: false }), picture(d, { srgb: true, repeat: true })], done = await Promise.all(list.map((q) => q.ready));
    if (season !== next || !done.every(Boolean)) return;
    [band.value, mask.value, top.value, tile.value] = list.map((q) => q.texture);
    band.value.wrapS = band.value.wrapT;
    shown.value = 1;
    view.invalidate();
    if (old >= 0) setTimeout(() => { if (season !== old) files(old).forEach(forget); }, cfg.keepMs);
    const map = await hdr(`sky/${NAMES[next]}.hdr`);
    if (season === next) setSkyLight(map);
    view.invalidate();
  };

  return {
    group,
    center(x, z, low) { middle.value.set(x, low + cfg.eyeM, z); ground.position.y = low - cfg.sinkM; shadow.position.y = low - cfg.sinkM / 2; },
    update(env, sun, weather, day, warm) {
      const next = weather.cover > 0.5 ? 0 : seasonOf(env.month), cloud = env.cloud / 100, grey = 1 - cloud * cfg.cloudDim, { dhiWm2, ghiWm2 } = skyLight(env, sun);
      if (next !== season) void load(next);
      light.value.set(cfg.nightColor).lerp(new Color(1, 1, 1).lerp(new Color(editor.sky.golden), warm * cfg.warmTint).multiplyScalar(grey), day);
      photo.value = day * (1 - warm * cfg.warmPaint) * (1 - Math.min(1, Math.max(0, (cloud - cfg.overcast[0]) / (cfg.overcast[1] - cfg.overcast[0]))));
      haze.value = weather.haze;
      dark.value = (1 - day) * (1 - cloud) * cfg.starGain;
      sunDir.value.fromArray(sun.dir);
      sunTint.value.set(cfg.sun.color).lerp(new Color(editor.sky.golden), warm);
      sunPower.value = sun.elevationDeg > editor.sky.duskDeg[0] ? (1 - cloud) ** cfg.sun.cloudPow * (1 - weather.haze * cfg.sun.haze) * Math.min(1, (sun.elevationDeg - editor.sky.duskDeg[0]) / -editor.sky.duskDeg[0]) : 0;
      (shadow.material as ShadowNodeMaterial).opacity = ghiWm2 > 0 ? cfg.shadow * (1 - dhiWm2 / ghiWm2) : 0;
      view.invalidate();
    },
  };
}
