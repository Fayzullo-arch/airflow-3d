import tseslint from 'typescript-eslint';

const uiMessage = 'src/ui: Three.js, WebGPU, solver va render importi taqiqlangan (CLAUDE.md 11).';
const engineMessage = 'src/solver va src/render: React va UI importi taqiqlangan (CLAUDE.md 11).';
const gpuGlobals = ['GPUDevice', 'GPUAdapter', 'GPUBuffer', 'GPUTexture', 'GPUCanvasContext', 'GPUBufferUsage', 'GPUTextureUsage', 'GPUShaderStage'];

export default tseslint.config(
  { ignores: ['dist', 'node_modules', '.tools', 'scripts'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['three', 'three/*', '@webgpu/*', '**/solver', '**/solver/**', '**/render', '**/render/**', '**/dev', '**/dev/**'],
          message: uiMessage,
        }],
      }],
      'no-restricted-properties': ['error', { object: 'navigator', property: 'gpu', message: uiMessage }],
      'no-restricted-globals': ['error', ...gpuGlobals.map((name) => ({ name, message: uiMessage }))],
    },
  },
  {
    files: ['src/solver/**/*.ts', 'src/render/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['react', 'react/*', 'react-dom', 'react-dom/*', '**/ui', '**/ui/**'],
          message: engineMessage,
        }],
      }],
    },
  },
);
