import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { lensflare } from 'three/addons/tsl/display/LensflareNode.js';
import { float, pass, vec3, vec4 } from 'three/tsl';
import { PostProcessing, Vector3, type Camera, type Scene, type WebGPURenderer } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Box, Lighting } from '../look/lighting';
import { createShafts } from './shafts';

const cfg = editor.look.effects, [strength, radius, threshold] = cfg.bloom;
export interface Post { render(): void; renderAsync(): Promise<void>; set(on: boolean): void; setRoom(room: Box, haze: number): void; setField(shown: boolean): void }

// Sahna (HDR, 4x MSAA) -> hajmiy nur + bloom + linza chaqnashi -> yumshoq yuqori chegara -> sRGB. soft dan past ranglar o'zgarmaydi: maydon ranglari legendaga mos qoladi
export function createPost(renderer: WebGPURenderer, scene: Scene, camera: Camera, lighting: Lighting): Post {
  const post = new PostProcessing(renderer), scenePass = pass(scene, camera, { samples: 4 }), color = scenePass.getTextureNode('output'), shafts = createShafts(renderer, scenePass.getTextureNode('depth'), camera, lighting.sun);
  const glow = bloom(color, strength, radius, threshold), flare = lensflare((glow as unknown as { getTextureNode(): never }).getTextureNode(), { threshold: float(cfg.flare.threshold), ghostSamples: float(cfg.flare.samples), ghostSpacing: float(cfg.flare.spacing), ghostAttenuationFactor: float(cfg.flare.fade), downSampleRatio: cfg.flare.down, ghostTint: vec3(1, 0.85, 0.6) } as never);
  const total = color.rgb.add(shafts.node.rgb).add(glow.rgb).add(gaussianBlur(flare as never, null as never, 6).rgb.mul(cfg.flare.strength)), over = total.sub(cfg.soft).max(0), room = 1 - cfg.soft;
  post.outputNode = vec4(total.min(cfg.soft).add(over.div(over.add(cfg.shoulder)).mul(room)), 1);
  let on = true;
  return {
    render() { if (on) { shafts.sync(); post.render(); } else void renderer.render(scene, camera); },
    renderAsync: async () => { if (on) { shafts.sync(); await post.renderAsync(); } else await renderer.renderAsync(scene, camera); },
    set(next) { on = next; },
    setField(shown) { shafts.setShare(shown ? cfg.shaft.field : 1); }, // maydon ranglari yoqilganda nur xiralashadi: legenda buzilmaydi
    setRoom(b, haze) { shafts.setRoom(new Vector3(b.minX, 0, b.minZ), new Vector3(b.maxX, b.top, b.maxZ)); shafts.setHaze(haze); },
  };
}
