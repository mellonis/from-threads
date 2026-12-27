import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  worker: { format: 'es' },
  build: { target: 'es2022' },
});
