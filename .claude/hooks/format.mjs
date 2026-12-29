// PostToolUse (Edit|Write): format only the file that was just edited.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const input = JSON.parse(readFileSync(0, 'utf8'));
const file = input.tool_input?.file_path;
if (!file) process.exit(0);

const run = (cmd) => spawnSync(cmd, { shell: true, stdio: 'ignore' });

if (/\.(ts|tsx|js|mjs|cjs|json|md|css)$/.test(file)) {
  run(`pnpm exec prettier --write --log-level silent "${file}"`);
} else if (/\.py$/.test(file)) {
  run(`uv run --project tools/data-py ruff format "${file}"`);
}
process.exit(0); // formatting never blocks
