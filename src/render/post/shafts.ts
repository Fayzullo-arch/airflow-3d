import { Fn, float, getViewPosition, Loop, rtt, screenCoordinate, texture, uniform, uv, vec2, vec3, vec4, type ShaderNodeObject } from 'three/tsl';
import { Color, DepthTexture, LessCompare, Matrix4, Vector2, Vector3, type Camera, type DirectionalLight, type Node, type TextureNode, type WebGPURenderer } from 'three/webgpu';
import editor from '../../../config/editor.json';

const cfg = editor.look.effects.shaft;
export interface Shafts { node: ShaderNodeObject<Node>; sync(): void; setRoom(low: Vector3, high: Vector3): void; setHaze(haze: number): void; setShare(share: number): void }

// Hajmiy yorug'lik: kamera nuri xona qutisi ichida steps ta bo'lakda yuriladi, har nuqtada quyosh soya xaritasi so'raladi; natija chorak piksellarda hisoblanib yumshatiladi
export function createShafts(renderer: WebGPURenderer, depth: ShaderNodeObject<TextureNode>, camera: Camera, sun: DirectionalLight): Shafts {
  const blank = new DepthTexture(1, 1), low = uniform(new Vector3()), high = uniform(new Vector3(1, 1, 1)), matrix = uniform(new Matrix4()), tint = uniform(new Color()), dir = uniform(new Vector3(0, 1, 0)), gain = uniform(0), world = uniform(new Matrix4()), unproject = uniform(new Matrix4()), eye = uniform(new Vector3());
  blank.compareFunction = LessCompare;
  const map = texture(blank);
  const march = Fn(() => {
    const at = uv(), z = depth.sample(at).r, view = getViewPosition(at, z, unproject), end = world.mul(vec4(view, 1)).xyz, ray = end.sub(eye), len = ray.length().toVar(), d = ray.div(len).toVar();
    const safe = vec3(d.x.abs().max(1e-5).mul(d.x.sign().add(0.5).sign()), d.y.abs().max(1e-5).mul(d.y.sign().add(0.5).sign()), d.z.abs().max(1e-5).mul(d.z.sign().add(0.5).sign()));
    const a = low.sub(eye).div(safe), b = high.sub(eye).div(safe), near = a.min(b), far = a.max(b), from = near.x.max(near.y).max(near.z).max(0).toVar(), to = far.x.min(far.y).min(far.z).min(len).toVar();
    const step = to.sub(from).max(0).div(cfg.steps).toVar(), noise = screenCoordinate.xy.dot(vec2(0.06711056, 0.00583715)).fract().mul(52.9829189).fract(), sum = float(0).toVar();
    Loop(cfg.steps, ({ i }) => {
      const p = eye.add(d.mul(from.add(step.mul(float(i).add(noise))))), c = matrix.mul(vec4(p, 1)).xyz, q = vec3(c.x, c.y.oneMinus(), c.z.mul(2).sub(1));
      sum.addAssign((map.sample(q.xy) as unknown as typeof map).compare(q.z).x);
    });
    const cos = d.dot(dir), g = float(cfg.g), phase = g.mul(g).oneMinus().div(g.mul(g).add(1).sub(g.mul(cos).mul(2)).max(0.01).pow(1.5));
    return vec4(tint.mul(sum.mul(step).mul(gain).mul(phase)), 1);
  });
  const half = rtt(march(), 8, 8, { depthBuffer: false } as never) as unknown as ShaderNodeObject<TextureNode> & { setSize(w: number, h: number): void };
  const px = uniform(new Vector2(1, 1)), size = new Vector2(), was = new Vector2(), soft = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => half.sample(uv().add(px.mul(vec2(x, y)))).rgb).reduce((s, v) => s.add(v) as never);
  let haze = 0, share = 1;
  return {
    node: soft.mul(0.25) as unknown as ShaderNodeObject<Node>,
    setRoom(a, b) { low.value.copy(a); high.value.copy(b); },
    setHaze(v) { haze = v; },
    setShare(v) { share = v; },
    sync() {
      renderer.getDrawingBufferSize(size).multiplyScalar(cfg.scale).ceil();
      if (!size.equals(was)) { was.copy(size); half.setSize(size.x, size.y); px.value.set(1 / size.x, 1 / size.y); }
      const shadow = sun.shadow, drawn = shadow.map?.depthTexture;
      if (drawn && map.value !== drawn) map.value = drawn;
      matrix.value.copy(shadow.matrix);
      dir.value.copy(sun.position).sub(sun.target.position).normalize();
      tint.value.copy(sun.color).multiplyScalar(sun.intensity);
      gain.value = drawn && sun.intensity > 0 ? cfg.gain * share * (1 + cfg.haze * haze) : 0;
      world.value.copy(camera.matrixWorld);
      unproject.value.copy(camera.projectionMatrixInverse);
      eye.value.setFromMatrixPosition(camera.matrixWorld);
    },
  };
}
