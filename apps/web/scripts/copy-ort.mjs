// Serves ONNX Runtime Web's WebAssembly files from our own origin (no CDN), for the vision worker.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
// The package doesn't export package.json, so find dist/ from its main entry.
let dist = dirname(require.resolve('onnxruntime-web'));
while (!dist.endsWith('dist')) dist = dirname(dist);
const dest = join(import.meta.dirname, '..', 'public', 'ort');
mkdirSync(dest, { recursive: true });
// Plain WASM only: the target laptops have no WebGPU, and the WebGPU build is twice the size.
const wanted = /^ort-wasm-simd-threaded\.(wasm|mjs)$/;
const files = readdirSync(dist).filter((f) => wanted.test(f));
for (const f of files) copyFileSync(join(dist, f), join(dest, f));
console.log(`onnxruntime-web: ${files.length} files copied to public/ort`);
