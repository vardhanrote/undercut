/**
 * Embeds every article of the sporting code with Gemini and writes the vectors next to it
 * (packages/data/src/sportingCode.vectors.json). Re-run after editing the code:
 *   node apps/web/scripts/embed-sporting-code.ts
 */
import { writeFileSync } from 'node:fs';
import { SPORTING_CODE, articleText } from '../../../packages/data/src/sportingCode.ts';
import { EMBED_DIM, EMBED_MODEL, embedTexts } from '../lib/agents/steward/embed.ts';

process.loadEnvFile(new URL('../.env.local', import.meta.url));
const key = process.env.GOOGLE_API_KEY;
if (!key) throw new Error('GOOGLE_API_KEY missing from apps/web/.env.local');

const vectors = await embedTexts(SPORTING_CODE.map(articleText), 'RETRIEVAL_DOCUMENT', key, 30_000);
const round = (v: number[]) => v.map((x) => Number(x.toFixed(5)));
const out = { model: EMBED_MODEL, dim: EMBED_DIM, ids: SPORTING_CODE.map((a) => a.id), vectors: vectors.map(round) };
writeFileSync(new URL('../../../packages/data/src/sportingCode.vectors.json', import.meta.url), JSON.stringify(out));
console.log(`Embedded ${vectors.length} articles with ${EMBED_MODEL} (${vectors[0]!.length} dims).`);
