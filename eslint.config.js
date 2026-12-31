import tseslint from 'typescript-eslint';

const uiMessage = 'src/ui must not import Three.js, WebGPU, the solver or the renderer.';
const engineMessage = 'src/solver and src/render must not import React or the UI.';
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
