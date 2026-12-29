// Runs the Blender build script headless and writes the GLB the web app serves.
// Finds Blender in BLENDER, the default Windows install folder, F:/Tools/Blender, or on PATH.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../../apps/web/public/cars/car.glb');
mkdirSync(dirname(out), { recursive: true });

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  for (const base of ['C:/Program Files/Blender Foundation', 'F:/Tools/Blender/Blender Foundation']) {
    if (!existsSync(base)) continue;
    const versions = readdirSync(base).filter((d) => d.startsWith('Blender')).sort().reverse();
    for (const v of versions) {
      const exe = join(base, v, 'blender.exe');
      if (existsSync(exe)) return exe;
    }
  }
  return 'blender';
}

execFileSync(findBlender(), ['-b', '--factory-startup', '-P', join(here, 'build_car.py'), '--', '--out', out], { stdio: 'inherit' });
