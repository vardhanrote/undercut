// PreToolUse (Edit|Write): block edits to secrets, raw data and trained models.
import { readFileSync } from 'node:fs';

const input = JSON.parse(readFileSync(0, 'utf8'));
const path = String(input.tool_input?.file_path ?? '').replaceAll('\\', '/');

const rules = [
  { re: /(^|\/)\.env(\.[^/]*)?$/, why: 'secrets file (edit .env.example instead, or ask the owner)' },
  { re: /\/data\/raw\//, why: 'raw source data is read-only; write to data/processed/' },
  { re: /\.onnx$/, why: 'trained model; retrain with the train-vision skill' },
];

if (!path.endsWith('.env.example')) {
  const hit = rules.find((r) => r.re.test(path));
  if (hit) {
    console.error(`Blocked edit to ${path}: ${hit.why}.`);
    process.exit(2);
  }
}
process.exit(0);
