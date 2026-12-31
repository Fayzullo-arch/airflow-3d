import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

async function restricted(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId?.startsWith('no-restricted')).map((m) => m.ruleId ?? '');
}

describe('ESLint chegaralari', () => {
  it('src/ui dan three, solver, render va WebGPU taqiqlangan', async () => {
    expect(await restricted('src/ui/x.tsx', "import * as THREE from 'three';\nexport const a = THREE;\n")).toEqual(['no-restricted-imports']);
    expect(await restricted('src/ui/x.tsx', "import { WebGPURenderer } from 'three/webgpu';\nexport const a = WebGPURenderer;\n")).toEqual(['no-restricted-imports']);
    expect(await restricted('src/ui/x.tsx', "import { initGpu } from '../solver/gpu';\nexport const a = initGpu;\n")).toEqual(['no-restricted-imports']);
    expect(await restricted('src/ui/x.tsx', "import { buildScene } from '../render/scene';\nexport const a = buildScene;\n")).toEqual(['no-restricted-imports']);
    expect(await restricted('src/ui/x.tsx', 'export const a = navigator.gpu;\n')).toEqual(['no-restricted-properties']);
    expect(await restricted('src/ui/x.tsx', 'export const a = GPUBufferUsage.STORAGE;\n')).toEqual(['no-restricted-globals']);
  });
  it('src/solver va src/render dan react taqiqlangan', async () => {
    expect(await restricted('src/solver/x.ts', "import { useState } from 'react';\nexport const a = useState;\n")).toEqual(['no-restricted-imports']);
    expect(await restricted('src/render/x.ts', "import { createRoot } from 'react-dom/client';\nexport const a = createRoot;\n")).toEqual(['no-restricted-imports']);
    expect(await restricted('src/render/x.ts', "import { mountUi } from '../ui';\nexport const a = mountUi;\n")).toEqual(['no-restricted-imports']);
  });
  it('ruxsat etilgan importlar o‘tadi', async () => {
    expect(await restricted('src/ui/x.tsx', "import { t } from '../i18n';\nimport type { UiState } from '../contracts';\nexport const a: UiState | typeof t = t;\n")).toEqual([]);
    expect(await restricted('src/render/x.ts', "import { Scene } from 'three';\nexport const a = Scene;\n")).toEqual([]);
  });
});
