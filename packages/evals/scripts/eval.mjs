// pnpm --filter @undercut/evals run eval -- --suite engineer [--runs 3] [--only <id>]
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const env = { ...process.env, EVAL_SUITE: opt('suite', 'engineer'), EVAL_RUNS: opt('runs', '3'), EVAL_ONLY: opt('only', '') };
const r = spawnSync('vitest', ['run', '--config', 'vitest.eval.config.ts', 'src/run.eval.ts'], { stdio: 'inherit', env, shell: true });
process.exit(r.status ?? 1);
