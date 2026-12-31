import type { Project } from '../contracts';
import { voxelize } from './voxelizer';

export interface VoxelRequest { id: number; project: Project; dx: number }

const scope = self as unknown as { onmessage: ((event: MessageEvent<VoxelRequest>) => void) | null; postMessage(message: unknown, transfer: Transferable[]): void };

scope.onmessage = ({ data }) => {
  const grid = voxelize(data.project, data.dx);
  scope.postMessage({ id: data.id, ...grid }, [grid.types.buffer, grid.aux.buffer]);
};
