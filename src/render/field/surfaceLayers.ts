import { color as tslColor, float, frontFacing, hash, instancedBufferAttribute, materialOpacity, mix, normalView, oscSine, positionViewDirection, positionWorld, time, vec3 } from 'three/tsl';
import {
  Box3, BufferAttribute, BufferGeometry, type Camera, CanvasTexture, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial,
  MeshLambertNodeMaterial, type Object3D, PlaneGeometry, Quaternion, Raycaster, Sprite, SpriteNodeMaterial, SRGBColorSpace, Vector3, type Ray,
} from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';
import { lutOf } from '../colormaps';

export interface VolumeLike { dims: [number, number, number]; factor: number; data: Float32Array; toMs: number }
export interface IsoLayer { mesh: Mesh; update(positions: Float32Array, normals: Float32Array, vertices: number, color: Color, opacity?: number): void; clear(): void; dispose(): void }
// face: 0..5 = -x, +x, -y, +y, -z, +z (direction from the fluid cell to its solid neighbor); x, y, z = point on the surface
export interface DepositSpot { cell: number; face: number; x: number; y: number; z: number; n?: Vec3; s?: number }
export type SurfaceProbe = (from: Vec3, dir: Vec3, far: number) => { distance: number; normal: Vec3 } | null;
export interface DepositLayer {
  group: Group; setSpots(spots: DepositSpot[], cellM: number): void;
  update(mgM2: Float32Array, coat: boolean, label: ((mgM2: number) => string) | null): { range: [number, number]; hot: number | null } | null;
  pick(ray: Ray): { index: number; distance: number } | null; clear(): void; dispose(): void;
}

const dep = editor.deposit, hot = dep.hot;
export const FACE_DIRS: [number, number, number][] = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];

// Fog: one light layer where the ray enters it (the exit side, i.e. the back face touching furniture and walls, is very light), denser towards its edge: both the room and the outline stay visible
export function createIsoLayer(order = 0): IsoLayer {
  let geometry = new BufferGeometry(), capacity = 0;
  const material = new MeshLambertNodeMaterial({ transparent: true, opacity: editor.volume.isoOpacity, side: DoubleSide, depthWrite: false }), rim = float(1).sub(normalView.dot(positionViewDirection).abs()).pow(editor.volume.rim.power);
  material.opacityNode = materialOpacity.mul(mix(1, editor.volume.rim.gain, rim)).min(editor.volume.rim.max).mul(frontFacing.select(1, editor.volume.rim.back));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = order;
  return {
    mesh,
    update(positions, normals, vertices, color, opacity = editor.volume.isoOpacity) {
      material.opacity = opacity;
      mesh.visible = vertices > 0;
      if (!vertices) return;
      if (vertices > capacity) {
        geometry.dispose();
        capacity = Math.ceil(vertices * editor.volume.isoGrow);
        geometry = mesh.geometry = new BufferGeometry();
        for (const name of ['position', 'normal']) geometry.setAttribute(name, new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage));
      }
      [positions, normals].forEach((data, k) => {
        const attribute = geometry.getAttribute(k ? 'normal' : 'position') as BufferAttribute;
        (attribute.array as Float32Array).set(data.subarray(0, vertices * 3));
        attribute.needsUpdate = true;
      });
      geometry.setDrawRange(0, vertices);
      material.color.copy(color);
    },
    clear() { mesh.visible = false; },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export function surfaceProbe(root: Object3D): SurfaceProbe {
  root.updateMatrixWorld(true);
  const list: { mesh: Mesh; box: Box3 }[] = [], ray = new Raycaster(), seg = new Box3(), a = new Vector3(), b = new Vector3(), n = new Vector3();
  root.traverse((o) => { if ((o as Mesh).isMesh && !o.userData.proxy) list.push({ mesh: o as Mesh, box: new Box3().setFromObject(o) }); });
  return (from, dir, far) => {
    ray.set(a.set(...from), b.set(...dir));
    ray.far = far;
    seg.makeEmpty().expandByPoint(a).expandByPoint(n.copy(b).multiplyScalar(far).add(a));
    let best: { distance: number; face?: { normal: Vector3 } | null; object: Object3D } | null = null;
    for (const { mesh, box } of list) {
      if (!box.intersectsBox(seg)) continue;
      const hit = ray.intersectObject(mesh, false)[0];
      if (hit?.face && (!best || hit.distance < best.distance)) best = hit;
    }
    if (!best?.face) return null;
    n.copy(best.face.normal).transformDirection(best.object.matrixWorld);
    return { distance: best.distance, normal: [n.x, n.y, n.z] };
  };
}

export function conformSpots(c: Vec3, face: number, dx: number, back: number, far: number, sub: number, probe: SurfaceProbe): { x: number; y: number; z: number; n: Vec3; s: number }[] {
  const d = FACE_DIRS[face], a = face >> 1, u = (a + 1) % 3, v = (a + 2) % 3, out: { x: number; y: number; z: number; n: Vec3; s: number }[] = [];
  for (let i = 0; i < sub; i++) for (let j = 0; j < sub; j++) {
    const o: Vec3 = [c[0] - d[0] * back, c[1] - d[1] * back, c[2] - d[2] * back];
    o[u] += ((i + 0.5) / sub - 0.5) * dx;
    o[v] += ((j + 0.5) / sub - 0.5) * dx;
    const hit = probe(o, d, back + far);
    if (!hit) continue;
    const n = hit.normal, dot = n[0] * d[0] + n[1] * d[1] + n[2] * d[2], flip = dot > 0 ? -1 : 1;
    if (Math.abs(dot) < dep.minCos) continue;
    out.push({ x: o[0] + d[0] * hit.distance, y: o[1] + d[1] * hit.distance, z: o[2] + d[2] * hit.distance, n: [n[0] * flip, n[1] * flip, n[2] * flip], s: dx / sub });
  }
  return out;
}

export function createDepositLayer(): DepositLayer {
  const group = new Group();
  group.visible = false;
  const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  let maps: MeshBasicNodeMaterial | null = null, coats: MeshBasicNodeMaterial | null = null, alpha: InstancedBufferAttribute | null = null;
  let mesh: InstancedMesh | null = null, spots: DepositSpot[] = [];
  const matrix = new Matrix4(), color = new Color(), quat = new Quaternion(), up = new Vector3(0, 1, 0), normal = new Vector3(), at = new Vector3(), scale = new Vector3();
  const raycaster = new Raycaster();
  const hotMat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: hot.offset, polygonOffsetUnits: hot.offset });
  hotMat.colorNode = tslColor(hot.color);
  hotMat.opacityNode = mix(hot.opacity[0], hot.opacity[1], oscSine(time.mul(hot.rate)));
  let hotMesh: InstancedMesh | null = null, markers: Sprite[] = [], dots: Sprite[] = [];
  const sprite = (s: DepositSpot, canvas: HTMLCanvasElement, height: number): Sprite => {
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const material = new SpriteNodeMaterial({ map, transparent: true, depthTest: false, depthWrite: false });
    material.sizeAttenuation = false;
    const made = new Sprite(material), d = FACE_DIRS[s.face];
    made.scale.set((height * canvas.width) / canvas.height, height, 1);
    made.position.set(s.x - d[0] * hot.liftM, s.y - d[1] * hot.liftM, s.z - d[2] * hot.liftM);
    made.renderOrder = dep.renderOrder + 2;
    return made;
  };
  const sheet = (): [HTMLCanvasElement, CanvasRenderingContext2D] => { const canvas = document.createElement('canvas'); return [canvas, canvas.getContext('2d') as CanvasRenderingContext2D]; };
  const marker = (s: DepositSpot, text: string): Sprite => {
    const [canvas, ctx] = sheet(), font = hot.font.replace('{px}', String(hot.fontPx));
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(text).width) + 2 * hot.padPx;
    canvas.height = hot.fontPx + 2 * hot.padPx;
    Object.assign(ctx, { font, fillStyle: hot.fg, strokeStyle: hot.halo, lineWidth: hot.padPx, lineJoin: 'round', textAlign: 'center', textBaseline: 'middle' });
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2);
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    return sprite(s, canvas, hot.markerH);
  };
  const dot = (s: DepositSpot): Sprite => {
    const [canvas, ctx] = sheet(), r = hot.fontPx / 2;
    canvas.width = canvas.height = 2 * r;
    Object.assign(ctx, { fillStyle: hot.bg, strokeStyle: hot.fg, lineWidth: r / 3 });
    ctx.arc(r, r, r * 0.75, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    return sprite(s, canvas, hot.dotH);
  };
  const placed: [number, number, number, number][] = [], ndc = new Vector3();
  const declutter = (camera: Camera) => {
    placed.length = 0;
    const p = camera.projectionMatrix.elements;
    markers.forEach((m) => {
      ndc.copy(m.position).project(camera);
      const w = m.scale.x * p[0], h = m.scale.y * p[5];
      let lift = (hot.dotH * p[5]) / 2;
      while (placed.some(([x, y, pw, ph]) => Math.abs(ndc.x - x) * 2 < w + pw && Math.abs(ndc.y + lift + h / 2 - y) * 2 < h + ph)) lift += h * hot.stack;
      placed.push([ndc.x, ndc.y + lift + h / 2, w, h]);
      m.center.set(0.5, -lift / h);
    });
  };
  const setMarkers = (list: Sprite[], points: Sprite[] = []) => {
    [...markers, ...dots].forEach((m) => { group.remove(m); m.material.map?.dispose(); m.material.dispose(); });
    markers = list;
    dots = points;
    if (list.length) group.add(...points, ...list);
  };

  return {
    group,
    setSpots(next, cellM) {
      spots = next;
      if (!mesh || mesh.instanceMatrix.count < next.length) {
        if (mesh) group.remove(mesh);
        if (hotMesh) group.remove(hotMesh);
        maps?.dispose(); coats?.dispose();
        const capacity = Math.max(1, Math.ceil(next.length * 1.25));
        alpha = new InstancedBufferAttribute(new Float32Array(capacity), 1);
        const base = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
        maps = new MeshBasicNodeMaterial(base);
        maps.opacityNode = instancedBufferAttribute(alpha);
        const grain = hash(positionWorld.mul(dep.grain).floor().dot(vec3(1, 57, 113)));
        coats = new MeshBasicNodeMaterial(base);
        coats.colorNode = tslColor(dep.coatColor).mul(mix(1 - dep.grainMix / 2, 1 + dep.grainMix / 2, grain));
        coats.opacityNode = instancedBufferAttribute(alpha).mul(mix(1 - dep.grainMix, 1, grain));
        mesh = new InstancedMesh(geometry, maps, capacity);
        mesh.frustumCulled = false;
        mesh.renderOrder = dep.renderOrder;
        mesh.setColorAt(0, color.set(0xffffff));
        hotMesh = new InstancedMesh(geometry, hotMat, capacity);
        hotMesh.frustumCulled = false;
        hotMesh.renderOrder = dep.renderOrder + 1;
        hotMesh.onBeforeRender = (_r, _s, camera) => declutter(camera);
        group.add(mesh, hotMesh);
      }
      setMarkers([]);
      next.forEach((s, k) => {
        const d = FACE_DIRS[s.face], size = s.s ?? cellM;
        quat.setFromUnitVectors(up, s.n ? normal.set(...s.n) : normal.set(-d[0], -d[1], -d[2]));
        at.set(s.x, s.y, s.z).addScaledVector(normal, dep.liftM);
        mesh?.setMatrixAt(k, matrix.compose(at, quat, scale.set(size, 1, size)));
      });
      mesh.count = 0;
      if (hotMesh) hotMesh.count = 0;
      mesh.instanceMatrix.needsUpdate = true;
    },
    update(mg, coat, label) {
      if (!mesh || !hotMesh || !maps || !coats || mg.length !== spots.length || spots.length === 0) return null;
      const positive = mg.filter((v) => v > 0).sort();
      if (positive.length === 0) { group.visible = false; return null; }
      const cut = Math.floor(positive.length * dep.percentile), lo = positive[cut], hi = Math.max(positive[positive.length - 1 - cut], lo + dep.minSpanMgM2);
      const logLo = Math.log10(lo), logSpan = Math.max(1e-9, Math.log10(hi) - logLo);
      const lut = lutOf('dust'), a = alpha as InstancedBufferAttribute, shade = lut.length / 3 - 1;
      mesh.material = coat ? coats : maps;
      mg.forEach((v, k) => {
        if (coat) {
          mesh?.setColorAt(k, color.set(0xffffff));
          return a.setX(k, v > 0 ? dep.coatAlpha[0] + (dep.coatAlpha[1] - dep.coatAlpha[0]) * Math.min(1, v / hi) ** dep.coatGamma : 0);
        }
        const f = v > 0 ? Math.min(1, Math.max(0, (Math.log10(v) - logLo) / logSpan)) : 0, i = 3 * Math.round((dep.shade[0] + (dep.shade[1] - dep.shade[0]) * f) * shade);
        mesh?.setColorAt(k, color.setRGB(lut[i] / 255, lut[i + 1] / 255, lut[i + 2] / 255, SRGBColorSpace));
        a.setX(k, v > 0 ? dep.alpha[0] + (dep.alpha[1] - dep.alpha[0]) * f : 0);
      });
      mesh.count = spots.length;
      a.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      const limit = positive[Math.min(positive.length - 1, Math.floor(positive.length * (1 - hot.share)))], order: number[] = [];
      if (label) mg.forEach((v, k) => { if (v > 0 && v >= limit) order.push(k); });
      order.sort((x, y) => mg[y] - mg[x]).forEach((k, n) => { mesh?.getMatrixAt(k, matrix); hotMesh?.setMatrixAt(n, matrix); });
      hotMesh.count = order.length;
      hotMesh.instanceMatrix.needsUpdate = true;
      const peaks: number[] = [], far = (a: DepositSpot, b: DepositSpot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > hot.gapM;
      for (const k of order) {
        if (peaks.length >= hot.peaks) break;
        if (peaks.every((p) => far(spots[p], spots[k]))) peaks.push(k);
      }
      setMarkers(label ? peaks.map((k) => marker(spots[k], label(mg[k]))) : [], label ? peaks.map((k) => dot(spots[k])) : []);
      group.visible = true;
      return { range: [lo, hi], hot: label ? limit : null };
    },
    pick(ray) {
      if (!mesh || !group.visible) return null;
      raycaster.ray.copy(ray);
      const hit = raycaster.intersectObject(mesh, false)[0];
      return hit?.instanceId !== undefined ? { index: hit.instanceId, distance: hit.distance } : null;
    },
    clear() { group.visible = false; },
    dispose() {
      geometry.dispose();
      maps?.dispose();
      coats?.dispose();
      hotMat.dispose();
      setMarkers([]);
    },
  };
}
