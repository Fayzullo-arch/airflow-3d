import { Group, PointLight } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Project } from '../../contracts';

const cfg = editor.lamp;
export interface LampLights { sync(project: Project): void }

// The lights stay in the scene: a new PointLight on every rebuild would recompile every material and grow GPU memory
export function createLampLights(view: { overlay: Group; invalidate(): void }): LampLights {
  const pool: PointLight[] = [];
  let built: Project | null = null;
  return {
    sync(project) {
      if (project === built) return;
      built = project;
      const lit = project.heaters.filter((h) => (h.kind === 'lamp' || h.kind === 'sconce') && h.on && h.powerW > 0).sort((a, b) => b.powerW - a.powerW).slice(0, cfg.maxLights);
      while (pool.length < lit.length) {
        const light = new PointLight(cfg.color, 0, cfg.reachM, 2);
        pool.push(light);
        light.userData.scenery = true;
        view.overlay.add(light);
      }
      pool.forEach((light, k) => {
        const h = lit[k];
        light.intensity = h ? h.powerW * cfg.lumenScale : 0;
        if (!h) return;
        const out = h.kind === 'sconce' ? h.size[2] : 0, turn = (h.rotY * Math.PI) / 180;
        light.position.set(h.pos[0] + Math.sin(turn) * out, h.pos[1] + h.size[1] * (h.kind === 'sconce' ? 0.7 : 0.1), h.pos[2] + Math.cos(turn) * out);
      });
      if (pool.length) view.invalidate();
    },
  };
}
