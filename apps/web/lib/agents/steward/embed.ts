/**
 * Server only. Gemini embeddings for the Steward's search: the sporting code is embedded once
 * (scripts/embed-sporting-code.ts, vectors committed to packages/data), and each ruling embeds
 * the incident description. Plain REST: one small call, no SDK needed.
 */
export const EMBED_MODEL = process.env.UNDERCUT_EMBED_MODEL ?? 'gemini-embedding-2';
export const EMBED_DIM = 256;

export type EmbedTask = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

export async function embedTexts(texts: string[], task: EmbedTask, key: string, timeoutMs: number): Promise<number[][]> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:batchEmbedContents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      requests: texts.map((text) => ({ model: `models/${EMBED_MODEL}`, content: { parts: [{ text }] }, taskType: task, outputDimensionality: EMBED_DIM })),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`embed ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { embeddings: { values: number[] }[] };
  return json.embeddings.map((e) => e.values);
}
