import { Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, Scene, StorageBufferAttribute, WebGPURenderer } from 'three/webgpu';
import { float, int, storage, uv, vec3 } from 'three/tsl';

export interface SliceView {
  sharedDevice: boolean;
  target: GPUBuffer | null;
  reason: string;
  render(): void;
  dispose(): void;
}

type BackendLike = { device?: GPUDevice; get(object: unknown): { buffer?: GPUBuffer } };

export async function createSliceView(canvas: HTMLCanvasElement, device: GPUDevice, nx: number, ny: number): Promise<SliceView> {
  const renderer = new WebGPURenderer({ canvas, device, antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(canvas.width, canvas.height, false);
  await renderer.init();
  const backend = renderer.backend as unknown as BackendLike;
  const sharedDevice = backend.device === device;

  const count = nx * ny;
  const attribute = new StorageBufferAttribute(new Float32Array(count), 1);
  const field = storage(attribute, 'float', count).toReadOnly();
  const ix = int(uv().x.mul(nx)).clamp(0, nx - 1);
  const iy = int(uv().y.mul(ny)).clamp(0, ny - 1);
  const v = field.element(iy.mul(nx).add(ix)).clamp(0, 1);
  const material = new MeshBasicNodeMaterial();
  material.colorNode = vec3(v, v.mul(float(1).sub(v)).mul(2), float(1).sub(v));

  const scene = new Scene();
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const render = () => { void renderer.render(scene, camera); };
  await renderer.renderAsync(scene, camera);

  const target = backend.get(attribute).buffer ?? null;
  const reason = !sharedDevice ? 'the renderer created another GPUDevice' : !target ? 'three storage buffer not found' : '';
  return { sharedDevice, target, reason, render, dispose: () => renderer.dispose() };
}
