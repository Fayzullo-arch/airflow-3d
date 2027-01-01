import { CanvasTexture, Color, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3, type DirectionalLight, type Group } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { groundY } from '../../annex/plan';
import type { Project } from '../../contracts';
import { t } from '../../i18n';
import { castSun, fullEnv, sunOf, type Sun } from '../../solar/sun';
import { ramp, weatherOf, type Weather } from '../../solar/weather';
import { boundsOf, shapeToPoints } from '../../geometry/shape';
import type { VoxelGrid } from '../../voxel/voxelizer';
import { setDaylight } from '../look/lighting';
import { createOutdoor } from '../outdoor/ground';

const air = editor.weather, cfg = editor.sky, W = 2048, H = 1024, COMPASS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const NORMALS: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export interface Ambience { update(project: Project, grid: VoxelGrid | null): string; setShadows(on: boolean): void }

const mix = (a: string, b: string, k: number) => new Color(a).lerp(new Color(b), k);
const css = (c: Color, alpha = 1) => `rgba(${c.clone().convertLinearToSRGB().toArray().map((v) => Math.round(v * 255)).join(', ')}, ${alpha})`;

// Night, dusk and cloudy sky; the sun disk and the daytime season background are added by outdoor/ground.ts
function paintSky(c: CanvasRenderingContext2D, sun: Sun, cloud: number, weather: Weather): { day: number; warm: number } {
  const h = sun.elevationDeg, day = ramp(cfg.duskDeg[0], cfg.duskDeg[1], h), warm = Math.max(0, 1 - Math.abs(h - cfg.goldenDeg) / cfg.goldenSpanDeg), grey = (cloud / 100) * cfg.cloudGrey * day;
  const zenith = mix(cfg.night.zenith, cfg.day.zenith, day).lerp(new Color(cfg.cloud), grey);
  const horizon = mix(cfg.night.horizon, cfg.day.horizon, day).lerp(new Color(cfg.golden), warm * (1 - cloud / 200)).lerp(new Color(cfg.cloud), grey);
  const light = air.nightLight + (1 - air.nightLight) * day, dusty = new Color(air.dustSky).multiplyScalar(light);
  const ground = mix(cfg.night.ground, cfg.day.ground, day).lerp(new Color(air.snowfield).multiplyScalar(light), weather.cover).lerp(dusty, weather.haze * air.groundHaze), sky = c.createLinearGradient(0, 0, 0, H);
  zenith.lerp(dusty, weather.haze * air.skyHaze * 0.6);
  horizon.lerp(dusty, weather.haze * air.skyHaze);
  sky.addColorStop(0, css(zenith));
  sky.addColorStop(0.5, css(horizon));
  sky.addColorStop(0.505, css(ground));
  sky.addColorStop(1, css(ground.clone().multiplyScalar(cfg.groundFade)));
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);
  const disc = (dir: [number, number, number], radius: number, core: Color, halo: number, alpha: number) => {
    const theta = Math.acos(Math.min(1, Math.max(-1, dir[1]))), u = ((Math.atan2(dir[2], -dir[0]) / (2 * Math.PI)) % 1 + 1) % 1, stretch = 1 / Math.max(0.3, Math.sin(theta));
    for (const shift of [-W, 0, W]) {
      c.save();
      c.translate(u * W + shift, (theta / Math.PI) * H);
      c.scale(stretch, 1);
      const glow = c.createRadialGradient(0, 0, 0, 0, 0, radius * halo);
      glow.addColorStop(0, css(core, alpha));
      glow.addColorStop(1 / halo, css(core, alpha * 0.85));
      glow.addColorStop(Math.min(1, 1.6 / halo), css(core, alpha * 0.25));
      glow.addColorStop(1, css(core, 0));
      c.fillStyle = glow;
      c.fillRect(-radius * halo, -radius * halo, 2 * radius * halo, 2 * radius * halo);
      c.restore();
    }
  };
  c.globalCompositeOperation = 'lighter';
  if (day < 1) disc([-sun.dir[0] * 0.6, 0.6, -sun.dir[2] * 0.6 + 0.2], cfg.moon.radiusPx, new Color(cfg.moon.color), cfg.moon.halo, (1 - day) * (1 - cloud / 160));
  c.globalCompositeOperation = 'source-over';
  return { day, warm };
}

export function createAmbience(view: { overlay: Group; invalidate(): void; sun: DirectionalLight }): Ambience {
  const canvas = document.createElement('canvas'), spotCanvas = document.createElement('canvas');
  Object.assign(canvas, { width: W, height: H });
  Object.assign(spotCanvas, { width: 64, height: 64 });
  const c = canvas.getContext('2d') as CanvasRenderingContext2D, s = spotCanvas.getContext('2d') as CanvasRenderingContext2D, map = new CanvasTexture(canvas), spot = new CanvasTexture(spotCanvas);
  const soft = s.createRadialGradient(32, 32, 0, 32, 32, 32);
  soft.addColorStop(0, 'rgba(255, 255, 255, 1)');
  soft.addColorStop(0.55, 'rgba(255, 255, 255, 0.55)');
  soft.addColorStop(1, 'rgba(255, 255, 255, 0)');
  s.fillStyle = soft;
  s.fillRect(0, 0, 64, 64);
  map.colorSpace = spot.colorSpace = SRGBColorSpace;
  const outdoor = createOutdoor(view, map);
  const patch = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: spot, color: new Color(cfg.patch.color), transparent: true, opacity: cfg.patch.opacity, depthWrite: false }), cfg.patch.max);
  patch.frustumCulled = false;
  patch.renderOrder = cfg.patch.renderOrder;
  patch.count = 0;
  for (const o of [outdoor.group, patch]) o.userData.scenery = true;
  view.overlay.add(outdoor.group, patch);
  const matrix = new Matrix4(), quat = new Quaternion(), up = new Vector3(0, 1, 0), normal = new Vector3(), at = new Vector3(), scale = new Vector3(), material = patch.material as MeshBasicMaterial;
  let skyKey = '';

  return {
    setShadows(on) { patch.visible = !on; }, // with the shadow map on, the real light draws the patch
    update(project, grid) {
      const env = fullEnv(project.env), sun = sunOf(env), weather = weatherOf(env), key = JSON.stringify([env.hour, env.month, env.latitudeDeg, env.northDeg, env.cloud, weather.cover, weather.haze]);
      if (key !== skyKey) {
        skyKey = key;
        const { day, warm } = paintSky(c, sun, env.cloud, weather);
        map.needsUpdate = true;
        setDaylight(sun.elevationDeg > cfg.lightMinDeg ? sun.dir : null, day * (1 - (env.cloud / 100) * cfg.cloudDim), warm, Math.min(1, sun.dniWm2 / cfg.patch.fullWm2));
        outdoor.update(env, sun, weather, day, warm);
      }
      const b = boundsOf(shapeToPoints(project.room.shape));
      outdoor.center((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, groundY(project));
      const area = project.openings.reduce((sum, o) => sum + o.width * o.height, 0), spacing = Math.max(cfg.patch.spacingM, Math.sqrt(area / cfg.patch.max) * 1.05);
      const cast = grid && sun.dniWm2 > 0 ? castSun(grid, project, sun, spacing) : { hits: [], watts: 0 }, strength = Math.min(1, sun.dniWm2 / cfg.patch.fullWm2);
      cast.hits.slice(0, cfg.patch.max).forEach((hit, k) => {
        normal.fromArray(NORMALS[hit.face]);
        quat.setFromUnitVectors(up, normal);
        at.set(hit.x, hit.y, hit.z).addScaledVector(normal, cfg.patch.liftM);
        patch.setMatrixAt(k, matrix.compose(at, quat, scale.setScalar(spacing * cfg.patch.size)));
      });
      patch.count = Math.min(cast.hits.length, cfg.patch.max);
      document.documentElement.dataset.sunHits = String(patch.count);
      patch.instanceMatrix.needsUpdate = true;
      material.opacity = cfg.patch.opacity * strength;
      view.invalidate();
      const side = t(`compass.${COMPASS[Math.round(sun.azimuthDeg / 45) % COMPASS.length]}`), h = sun.elevationDeg.toFixed(0);
      return sun.elevationDeg <= 0 ? t('sun.night') : t(cast.watts > 0 ? 'sun.note' : 'sun.noGain', { h, side, w: cast.watts.toFixed(0) });
    },
  };
}
