import { defineConfig } from 'vitest/config';
import { gpuPlugin } from './scripts/gpu-plugin.mjs';

export default defineConfig({
  base: './', // GitHub Pages: sayt /airflow-3d/ ichida ochiladi
  plugins: [gpuPlugin()],
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/.tools/**'] } },
  build: { target: 'es2022' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
