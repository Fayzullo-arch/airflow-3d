import editor from '../../config/editor.json';
import { QUALITY_DX, type Project, type Quality } from '../contracts';
import type { VoxelGrid } from './voxelizer';
import type { VoxelRequest } from './worker';

export interface VoxelClient { request(project: Project, quality: Quality): void; dispose(): void }

export function createVoxelClient(onResult: (grid: VoxelGrid, quality: Quality, ms: number, project: Project) => void): VoxelClient {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let id = 0, timer = 0, started = 0;
  let pending: Quality = 'medium', asked: Project | null = null;
  worker.onmessage = ({ data }: MessageEvent<VoxelGrid & { id: number }>) => {
    if (data.id === id && asked) onResult({ types: data.types, aux: data.aux, meta: data.meta }, pending, performance.now() - started, asked);
  };
  return {
    request(project, quality) {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        pending = quality;
        asked = project;
        started = performance.now();
        const message: VoxelRequest = { id: ++id, project, dx: QUALITY_DX[quality] };
        worker.postMessage(message);
      }, editor.voxelDebounceMs);
    },
    dispose() {
      clearTimeout(timer);
      worker.terminate();
    },
  };
}
