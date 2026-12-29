import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const web = fileURLToPath(new URL('../../apps/web', import.meta.url));
// Model keys come from the web app's pulled env (vercel env pull apps/web/.env.local).
const envFile = `${web}/.env.local`;
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** Live evals: real model calls, so one file, run in sequence, with generous timeouts. */
export default defineConfig({
  resolve: { alias: { '@': web } },
  test: {
    include: ['src/run.eval.ts'],
    testTimeout: 10 * 60_000,
    fileParallelism: false,
    reporters: ['default'],
  },
});
