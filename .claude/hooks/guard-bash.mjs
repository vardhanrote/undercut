// PreToolUse (Bash|PowerShell): block destructive or owner-only commands.
import { readFileSync } from 'node:fs';

const input = JSON.parse(readFileSync(0, 'utf8'));
const cmd = String(input.tool_input?.command ?? '');

const rules = [
  { re: /git\s+push\b.*(--force\b|--force-with-lease\b|\s-f\b)/, why: 'force-push is not allowed' },
  { re: /git\s+reset\s+--hard/, why: 'hard reset discards work; ask the owner' },
  { re: /\bvercel\b.*(--prod\b|\bpromote\b)/, why: 'production deploys are the owner\'s call' },
  { re: /rm\s+-rf?\s+(\/|~|\$HOME)(\s|$)/, why: 'refusing to delete root/home' },
  { re: /Remove-Item\b.*-Recurse\b.*\s(C:\\|~|\$HOME)(\s|$)/i, why: 'refusing to delete root/home' },
];

const hit = rules.find((r) => r.re.test(cmd));
if (hit) {
  console.error(`Blocked command: ${hit.why}.`);
  process.exit(2);
}
process.exit(0);
