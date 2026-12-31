import { instancedBufferAttribute } from 'three/tsl';
import {
  BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshBasicNodeMaterial,
  NearestFilter, Quaternion, RGBAFormat, SRGBColorSpace, UnsignedByteType, Vector2, Vector3, type Camera, type Ray,
} from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Layer, ScaleSpec } from '../../contracts';
import type { VoxelMeta } from '../../voxel/voxelizer';
import { autoRange, lutIndex, lutOf } from '../colormaps';

const cfg = editor.field, STRIDE = 8, MAX_ARROWS = Math.max(...Object.values(cfg.arrows));
export interface SliceLike { axis: 0 | 1 | 2; index: number; w: number; h: number; data: Float32Array; toMs: number }
export interface FieldInput { slice: SliceLike; meta: VoxelMeta; scalar: 'temperature' | 'dust' | null; arrows: boolean; scale: Record<Layer, ScaleSpec>; maxArrows: number }
export type Ranges = Partial<Record<Layer, [number, number]>>;
export interface FieldLayer { group: Group; update(input: FieldInput): Ranges; advance(simSeconds: number): void; pick(ray: Ray): { cell: number; distance: number } | null; clear(): void; dispose(): void }

const U_AXIS = [[0, 0, 1], [1, 0, 0], [1, 0, 0]], V_AXIS = [[0, 1, 0], [0, 0, 1], [0, 1, 0]];

export function createFieldLayer(): FieldLayer {
  const group = new Group();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const planeMaterial = new MeshBasicMaterial({ transparent: true, opacity: cfg.opacity, side: DoubleSide, depthWrite: false });
  const plane = new Mesh(geometry, planeMaterial);
  plane.frustumCulled = false;
  const a = cfg.arrow, tip = 1e-4;
  const profile = [[tip, 0], [a.shaft, 0], [a.shaft, a.headAt], [a.head, a.headAt], [tip, 1]].map(([r, y]) => new Vector2(r, y));
  const arrowMaterial = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const tint = new InstancedBufferAttribute(new Float32Array(4 * MAX_ARROWS), 4), tintNode = instancedBufferAttribute(tint);
  arrowMaterial.colorNode = tintNode.xyz;
  arrowMaterial.opacityNode = tintNode.w.mul(a.opacity);
  const arrows = new InstancedMesh(new LatheGeometry(profile, a.segments), arrowMaterial, MAX_ARROWS);
  arrows.frustumCulled = false;
  arrows.renderOrder = 1;
  arrows.count = 0;
  group.add(plane, arrows);
  group.visible = false;
  let texture: DataTexture | null = null;
  let last: FieldInput | null = null;
  const matrix = new Matrix4(), quat = new Quaternion(), up = new Vector3(0, 1, 0), dir = new Vector3(), pos = new Vector3(), size = new Vector3(), color = new Color();
  const pa = new Float32Array(MAX_ARROWS), pb = new Float32Array(MAX_ARROWS), age = new Float32Array(MAX_ARROWS), life = new Float32Array(MAX_ARROWS);
  const vu = new Float32Array(MAX_ARROWS), vv = new Float32Array(MAX_ARROWS), sp = new Float32Array(MAX_ARROWS), vel = [0, 0, 0], eye = new Vector3(), look = new Vector3();
  let alive = 0, pending = 0, vmax = 0, key = '', fluidCells = new Uint32Array(0), occupied = new Uint8Array(0);

  const sample = (s: SliceLike, x: number, y: number): boolean => {
    const { w, h, data } = s, ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h || data[(ix + w * iy) * STRIDE + 3] !== 0) return false;
    const fx = x - 0.5, fy = y - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    vel[0] = vel[1] = vel[2] = 0;
    for (let c = 0; c < 4; c++) {
      const cx = Math.min(w - 1, Math.max(0, x0 + (c & 1))), cy = Math.min(h - 1, Math.max(0, y0 + (c >> 1))), o = (cx + w * cy) * STRIDE;
      if (data[o + 3] !== 0) continue;
      const k = ((c & 1) ? tx : 1 - tx) * ((c >> 1) ? ty : 1 - ty) * s.toMs;
      vel[0] += data[o + 4] * k; vel[1] += data[o + 5] * k; vel[2] += data[o + 6] * k;
    }
    return true;
  };

  const remove = (i: number) => {
    const j = --alive;
    pa[i] = pa[j]; pb[i] = pb[j]; age[i] = age[j]; life[i] = life[j]; vu[i] = vu[j]; vv[i] = vv[j]; sp[i] = sp[j];
  };

  const tick = (input: FieldInput, dt: number, bin: number, target: number) => {
    const { slice } = input, { u, v } = frame(input), gw = Math.ceil(slice.w / bin), gh = Math.ceil(slice.h / bin), cellOf = (x: number, y: number) => Math.floor(x / bin) + gw * Math.floor(y / bin);
    if (occupied.length < gw * gh) occupied = new Uint8Array(gw * gh); else occupied.fill(0, 0, gw * gh);
    for (let i = 0; i < alive; i++) {
      if (!sample(slice, pa[i], pb[i]) || (dt > 0 && (age[i] += dt) >= life[i])) { remove(i--); continue; }
      vu[i] = vel[0] * u[0] + vel[1] * u[1] + vel[2] * u[2];
      vv[i] = vel[0] * v[0] + vel[1] * v[1] + vel[2] * v[2];
      sp[i] = Math.hypot(vel[0], vel[1], vel[2]);
      pa[i] += (vu[i] * dt) / input.meta.dx; pb[i] += (vv[i] * dt) / input.meta.dx;
      const c = cellOf(pa[i], pb[i]);
      if (occupied[c] && dt === 0) { remove(i--); continue; }
      if (occupied[c]) life[i] = Math.min(life[i], age[i] + a.fadeS);
      occupied[c] = 1;
    }
    for (let tries = (target - alive) * a.spawnTries; alive < target && tries > 0 && fluidCells.length > 0; tries--) {
      const cell = fluidCells[Math.floor(Math.random() * fluidCells.length)], x = (cell % slice.w) + Math.random(), y = Math.floor(cell / slice.w) + Math.random(), c = cellOf(x, y);
      if (occupied[c] || !sample(slice, x, y)) continue;
      occupied[c] = 1;
      pa[alive] = x; pb[alive] = y; vu[alive] = vv[alive] = sp[alive] = 0;
      life[alive] = a.lifeS[0] + Math.random() * (a.lifeS[1] - a.lifeS[0]);
      age[alive++] = dt > 0 ? 0 : a.fadeS;
    }
  };

  const layout = (camera: Camera) => {
    if (!last?.arrows || !arrows.visible) return;
    const input = last, { slice, meta } = input, { u, v, base } = frame(input), axis = slice.axis;
    camera.getWorldPosition(eye);
    camera.getWorldDirection(look);
    const t = (base[axis] - eye.getComponent(axis)) / look.getComponent(axis), rel = [0, 0, 0];
    const hit = Number.isFinite(t) && t > 0 ? look.multiplyScalar(t).add(eye) : look.set(base[0], base[1], base[2]);
    [0, 1, 2].forEach((k) => (rel[k] = (hit.getComponent(k) - base[k]) / meta.dx));
    const ha = Math.min(slice.w, Math.max(0, rel[0] * u[0] + rel[1] * u[1] + rel[2] * u[2])), hb = Math.min(slice.h, Math.max(0, rel[0] * v[0] + rel[1] * v[1] + rel[2] * v[2]));
    pos.set(base[0] + (u[0] * ha + v[0] * hb) * meta.dx, base[1] + (u[1] * ha + v[1] * hb) * meta.dx, base[2] + (u[2] * ha + v[2] * hb) * meta.dx);
    const spacing = Math.min(a.spacingM[1], Math.max(a.spacingM[0], eye.distanceTo(pos) * a.spacingPerM)), bin = Math.max(1, spacing / meta.dx);
    tick(input, pending, bin, Math.min(input.maxArrows, Math.round(fluidCells.length / (bin * bin))));
    pending = 0;
    const full = a.length * spacing, lut = lutOf('velocity');
    for (let i = 0; i < alive; i++) {
      const ratio = Math.sqrt(Math.min(1, sp[i] / Math.max(vmax, 1e-9))), len = full * ratio;
      dir.set(u[0] * vu[i] + v[0] * vv[i], u[1] * vu[i] + v[1] * vv[i], u[2] * vu[i] + v[2] * vv[i]);
      const flat = dir.lengthSq() < 1e-16, fade = Math.min(1, age[i] / a.fadeS, (life[i] - age[i]) / a.fadeS, Math.max(0, ratio / a.minLen - 1));
      quat.setFromUnitVectors(up, flat ? up : dir.normalize());
      pos.set(base[0] + (u[0] * pa[i] + v[0] * pb[i]) * meta.dx, base[1] + (u[1] * pa[i] + v[1] * pb[i]) * meta.dx, base[2] + (u[2] * pa[i] + v[2] * pb[i]) * meta.dx);
      pos.addScaledVector(dir, -len / 2);
      arrows.setMatrixAt(i, matrix.compose(pos, quat, size.set(len, len, len)));
      const k = lutIndex(sp[i], 0, vmax);
      color.setRGB(lut[k] / 255, lut[k + 1] / 255, lut[k + 2] / 255, SRGBColorSpace);
      tint.setXYZW(i, color.r, color.g, color.b, flat ? 0 : Math.max(0, fade));
    }
    arrows.count = alive;
    arrows.instanceMatrix.needsUpdate = true;
    tint.needsUpdate = true;
  };
  arrows.onBeforeRender = (_renderer, _scene, camera) => layout(camera);

  const frame = ({ slice, meta }: FieldInput) => {
    const u = U_AXIS[slice.axis], v = V_AXIS[slice.axis], base = [...meta.origin];
    base[slice.axis] += (slice.index + 0.5) * meta.dx;
    return { u, v, base };
  };

  return {
    group,
    update(input) {
      const { slice, meta, scalar, scale } = input, { w, h, data } = slice, n = w * h;
      const { u, v, base } = frame(input), position = geometry.getAttribute('position');
      [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([a, b], k) =>
        position.setXYZ(k, base[0] + (u[0] * a * w + v[0] * b * h) * meta.dx, base[1] + (u[1] * a * w + v[1] * b * h) * meta.dx, base[2] + (u[2] * a * w + v[2] * b * h) * meta.dx));
      position.needsUpdate = true;

      const ranges: Ranges = {}, scalarValues = new Float32Array(n), speeds = new Float32Array(n);
      let fluid = 0;
      for (let i = 0; i < n; i++) {
        if (data[i * STRIDE + 3] !== 0) continue;
        scalarValues[fluid] = scalar === 'dust' ? data[i * STRIDE + 1] : data[i * STRIDE];
        speeds[fluid++] = Math.hypot(data[i * STRIDE + 4], data[i * STRIDE + 5], data[i * STRIDE + 6]) * slice.toMs;
      }
      const limits = (layer: Layer, values: Float32Array): [number, number] => {
        const range: [number, number] = scale[layer].auto ? autoRange(values, fluid, layer) : [scale[layer].min, scale[layer].max];
        ranges[layer] = range;
        return range;
      };

      plane.visible = scalar !== null;
      if (scalar) {
        const [min, max] = limits(scalar, scalarValues), lut = lutOf(scalar), offset = scalar === 'dust' ? 1 : 0;
        if (!texture || texture.image.width !== w || texture.image.height !== h) {
          texture?.dispose();
          texture = new DataTexture(new Uint8Array(4 * n), w, h, RGBAFormat, UnsignedByteType);
          texture.magFilter = texture.minFilter = NearestFilter;
          texture.colorSpace = SRGBColorSpace;
          planeMaterial.map = texture;
          planeMaterial.needsUpdate = true;
        }
        const pixels = texture.image.data as Uint8Array;
        for (let i = 0; i < n; i++) {
          const solid = data[i * STRIDE + 3] !== 0, k = solid ? 0 : lutIndex(data[i * STRIDE + offset], min, max);
          pixels[4 * i] = lut[k]; pixels[4 * i + 1] = lut[k + 1]; pixels[4 * i + 2] = lut[k + 2];
          pixels[4 * i + 3] = solid ? 0 : scalar === 'dust' ? Math.round(255 * (cfg.dustMinAlpha + ((1 - cfg.dustMinAlpha) * k) / 765)) : 255;
        }
        texture.needsUpdate = true;
      }

      arrows.visible = input.arrows;
      if (input.arrows) {
        const [, max] = limits('velocity', speeds), next = `${slice.axis}:${slice.index}:${w}:${h}:${meta.dx}`;
        vmax = key === next && vmax > 0 ? vmax + (max - vmax) * a.maxSmooth : max;
        if (key !== next) alive = 0;
        key = next;
        if (fluidCells.length !== fluid) fluidCells = new Uint32Array(fluid);
        for (let i = 0, f = 0; i < n; i++) if (data[i * STRIDE + 3] === 0) fluidCells[f++] = i;
      } else {
        alive = 0;
        key = '';
      }
      last = input;
      group.visible = scalar !== null || input.arrows;
      return ranges;
    },
    advance(simSeconds) {
      pending = Math.min(a.fadeS, pending + simSeconds);
    },
    pick(ray) {
      if (!last || !group.visible) return null;
      const { slice, meta } = last, { u, v, base } = frame(last), axis = slice.axis;
      const o = ray.origin.toArray(), d = ray.direction.toArray();
      if (Math.abs(d[axis]) < 1e-9) return null;
      const distance = (base[axis] - o[axis]) / d[axis];
      if (distance <= 0) return null;
      const rel = [0, 1, 2].map((k) => (o[k] + d[k] * distance - base[k]) / meta.dx);
      const a = Math.floor(rel[0] * u[0] + rel[1] * u[1] + rel[2] * u[2]), b = Math.floor(rel[0] * v[0] + rel[1] * v[1] + rel[2] * v[2]);
      if (a < 0 || b < 0 || a >= slice.w || b >= slice.h || slice.data[(a + slice.w * b) * STRIDE + 3] !== 0) return null;
      const cell = [0, 0, 0].map((_, k) => u[k] * a + v[k] * b);
      cell[axis] = slice.index;
      return { cell: cell[0] + meta.nx * (cell[1] + meta.ny * cell[2]), distance };
    },
    clear() {
      group.visible = false;
      last = null;
      alive = 0;
      key = '';
    },
    dispose() {
      texture?.dispose();
      geometry.dispose();
      planeMaterial.dispose();
      arrows.geometry.dispose();
      arrowMaterial.dispose();
    },
  };
}
