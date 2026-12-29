import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const web = fileURLToPath(new URL('../../apps/web', import.meta.url));

/** Unit tests for the eval checks themselves: no model calls. */
export default defineConfig({
  resolve: { alias: { '@': web } },
  test: { include: ['src/**/*.test.ts'] },
});
