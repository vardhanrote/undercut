// Stop: if TypeScript changed, typecheck + unit-test affected packages.
// Exit 2 sends the errors back to Claude so it fixes them before finishing.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const input = JSON.parse(readFileSync(0, 'utf8'));
if (input.stop_hook_active) process.exit(0); // already retried once: don't loop

const status = spawnSync('git status --porcelain', { shell: true, encoding: 'utf8' }).stdout ?? '';
if (!/\.(ts|tsx)$/m.test(status)) process.exit(0);

const r = spawnSync('pnpm turbo run typecheck test:unit --affected --output-logs=errors-only', {
  shell: true,
  encoding: 'utf8',
});
if (r.status !== 0) {
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-4000);
  console.error(`Typecheck/unit tests failed on affected packages:\n${out}`);
  process.exit(2);
}
process.exit(0);
