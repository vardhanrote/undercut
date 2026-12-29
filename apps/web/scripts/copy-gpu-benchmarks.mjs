// Serves detect-gpu's benchmark data from our own origin instead of the unpkg CDN.
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('detect-gpu/package.json'));
const dest = join(import.meta.dirname, '..', 'public', 'gpu-benchmarks');
mkdirSync(dest, { recursive: true });
cpSync(join(pkgDir, 'dist', 'benchmarks'), dest, { recursive: true });
console.log('detect-gpu benchmarks copied to public/gpu-benchmarks');
