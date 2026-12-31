import type { Plugin } from 'vite';

export function parseGpuLine(line: string): { loadPct: number; usedMB: number; totalMB: number } | null;
export function gpuPlugin(): Plugin;
