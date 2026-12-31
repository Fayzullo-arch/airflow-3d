import { Color, InstancedMesh, LatheGeometry, Matrix4, MeshBasicMaterial, Quaternion, SRGBColorSpace, Vector2, Vector3 } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { VoxelMeta } from '../../voxel/voxelizer';
import type { Outlet } from '../../leaks/outlets';
import { lutIndex, lutOf } from '../colormaps';
import type { VolumeLike } from './surfaceLayers';

const cfg = editor.particles, STRIDE = 8, CAPACITY = Math.max(...Object.values(cfg.count));
export interface ParticleLayer {
  mesh: InstancedMesh;
  setVolume(volume: VolumeLike, meta: VoxelMeta, fluid: Uint32Array, weight: Float32Array): void;
  setSources(list: Outlet[]): void;
  step(dt: number, count: number, tRange: [number, number]): void;
  clear(): void;
  dispose(): void;
}

export function createParticleLayer(): ParticleLayer {
  const profile = [[1e-4, 0], [0.55, 0.4], [1, 0.82], [1e-4, 1]].map(([r, y]) => new Vector2(r, y));
  const mesh = new InstancedMesh(new LatheGeometry(profile, 8), new MeshBasicMaterial({ transparent: true, opacity: 0.9 }), CAPACITY);
  mesh.frustumCulled = false;
  mesh.setColorAt(0, new Color(0x000000));
  mesh.count = 0;
  mesh.visible = false;
  const pos = new Float32Array(3 * CAPACITY), age = new Float32Array(CAPACITY), life = new Float32Array(CAPACITY).fill(-1);
  const lenA = new Float32Array(CAPACITY), widA = new Float32Array(CAPACITY), dirA = new Float32Array(3 * CAPACITY), cam = new Vector3(Infinity, 0, 0), at = new Vector3();
  const matrix = new Matrix4(), quat = new Quaternion(), up = new Vector3(0, 1, 0), dir = new Vector3(), tail = new Vector3(), size = new Vector3(), color = new Color();
  const v = [0, 0, 0, 0];
  let volume: VolumeLike | null = null, meta: VoxelMeta | null = null, fluid: Uint32Array = new Uint32Array(0), weight: Float32Array = new Float32Array(0), cell = 1;

  const compose = (i: number) => {
    at.set(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
    const s = Math.min(1, Math.max(cfg.near.min, at.distanceTo(cam) / cfg.near.refM)), len = lenA[i] * s, w = widA[i] * s;
    dir.set(dirA[3 * i], dirA[3 * i + 1], dirA[3 * i + 2]);
    quat.setFromUnitVectors(up, dir);
    mesh.setMatrixAt(i, matrix.compose(tail.copy(at).addScaledVector(dir, -len), quat, size.set(w, len, w)));
  };
  mesh.onBeforeRender = (_r, _s, camera) => {
    if (camera.position.distanceTo(cam) < cfg.near.moveM) return;
    cam.copy(camera.position);
    for (let i = 0; i < mesh.count; i++) compose(i);
    mesh.instanceMatrix.needsUpdate = true;
  };

  let sources: Outlet[] = [];
  const spawn = (i: number) => {
    if (!volume || !meta || fluid.length === 0) return;
    if (sources.length && Math.random() < cfg.sourceShare) {
      const o = sources[Math.floor(Math.random() * sources.length)], ra = 2 * Math.random() - 1, rb = 2 * Math.random() - 1;
      for (let k = 0; k < 3; k++) pos[3 * i + k] = o.c[k] + o.a[k] * ra + o.b[k] * rb;
      age[i] = 0;
      life[i] = cfg.lifeS[0] + Math.random() * (cfg.lifeS[1] - cfg.lifeS[0]);
      if (sample(i)) return;
    }
    const [cx, cy] = volume.dims;
    let c = fluid[0];
    for (let tries = 0; tries < cfg.spawnTries; tries++) {
      const k = Math.floor(Math.random() * fluid.length);
      c = fluid[k];
      if (Math.random() < cfg.spawnBias + weight[k]) break;
    }
    const x = c % cx, y = Math.floor(c / cx) % cy, z = Math.floor(c / (cx * cy));
    pos[3 * i] = meta.origin[0] + (x + Math.random()) * cell;
    pos[3 * i + 1] = meta.origin[1] + (y + Math.random()) * cell;
    pos[3 * i + 2] = meta.origin[2] + (z + Math.random()) * cell;
    age[i] = 0;
    life[i] = cfg.lifeS[0] + Math.random() * (cfg.lifeS[1] - cfg.lifeS[0]);
  };

  const sample = (i: number): boolean => {
    if (!volume || !meta) return false;
    const { dims: [cx, cy, cz], data, toMs } = volume;
    const fx = (pos[3 * i] - meta.origin[0]) / cell - 0.5, fy = (pos[3 * i + 1] - meta.origin[1]) / cell - 0.5, fz = (pos[3 * i + 2] - meta.origin[2]) / cell - 0.5;
    const nx = Math.round(fx), ny = Math.round(fy), nz = Math.round(fz);
    if (nx < 0 || ny < 0 || nz < 0 || nx >= cx || ny >= cy || nz >= cz || data[(nx + cx * (ny + cy * nz)) * STRIDE + 3] !== 0) return false;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz), tx = fx - x0, ty = fy - y0, tz = fz - z0;
    v[0] = v[1] = v[2] = v[3] = 0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1, dy = (c >> 1) & 1, dz = c >> 2;
      const x = Math.min(cx - 1, Math.max(0, x0 + dx)), y = Math.min(cy - 1, Math.max(0, y0 + dy)), z = Math.min(cz - 1, Math.max(0, z0 + dz));
      const o = (x + cx * (y + cy * z)) * STRIDE, w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz) * toMs;
      v[0] += data[o + 4] * w; v[1] += data[o + 5] * w; v[2] += data[o + 6] * w; v[3] += data[o] * w / toMs;
    }
    return true;
  };

  return {
    mesh,
    setSources(list) { sources = list; },
    setVolume(next, nextMeta, nextFluid, nextWeight) {
      volume = next; meta = nextMeta; cell = next.factor * nextMeta.dx;
      fluid = nextFluid; weight = nextWeight;
      mesh.visible = true;
    },
    step(dt, count, tRange) {
      if (!volume) return;
      const n = Math.min(count, CAPACITY), lut = lutOf('temperature');
      for (let i = 0; i < n; i++) {
        if (age[i] >= life[i] || !sample(i)) { spawn(i); if (!sample(i)) continue; }
        const speed = Math.hypot(v[0], v[1], v[2]);
        pos[3 * i] += v[0] * dt; pos[3 * i + 1] += v[1] * dt; pos[3 * i + 2] += v[2] * dt;
        age[i] += dt;
        const fade = Math.sin((Math.PI * age[i]) / life[i]);
        lenA[i] = Math.min(cfg.maxLenM, Math.max(cfg.minLenM, speed * cfg.trailS)) * fade;
        widA[i] = cfg.widthM * (0.5 + 0.5 * fade);
        if (speed > cfg.minSpeed) dirA.set([v[0] / speed, v[1] / speed, v[2] / speed], 3 * i); else dirA.set([0, 1, 0], 3 * i);
        compose(i);
        const k = lutIndex(v[3], tRange[0], tRange[1]);
        mesh.setColorAt(i, color.setRGB(lut[k] / 255, lut[k + 1] / 255, lut[k + 2] / 255, SRGBColorSpace));
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    clear() {
      mesh.visible = false;
      volume = null;
    },
    dispose() {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
    },
  };
}
