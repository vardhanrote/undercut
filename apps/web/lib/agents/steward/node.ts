import type { Callbacks } from '@langchain/core/callbacks/manager';
import { ARTICLE_BY_ID, SPORTING_CODE, type Article } from '@undercut/data/sporting-code';
import VECTORS from '@undercut/data/sporting-code-vectors';
import { ruleOn, rulingAllowed } from '@/lib/steward/rules';
import { bm25Search, cosineSearch, describeIncident } from '@/lib/steward/search';
import type { Incident, Ruling } from '@/lib/steward/types';
import type { ModelGateway } from '../models';
import { STRATEGY_TIMEOUT_MS } from '../strategist/node';
import { embedTexts } from './embed';
import { STEWARD_PROMPT_V2 } from './prompt';
import { StewardOutputSchema } from './schema';

/** Articles retrieved per incident. */
export /** Up to 6 rulings of up to 300 characters each: the default 512-token cap truncates the JSON. */
const STEWARD_MAX_TOKENS = 1536;
const TOP_K = 4;
const EMBED_TIMEOUT_MS = 2500;

export type RetrievalMethod = 'embeddings' | 'keywords';
export type Embedder = (texts: string[]) => Promise<number[][]>;

const vectorsOk = VECTORS.ids.length === SPORTING_CODE.length && VECTORS.ids.every((id, i) => id === SPORTING_CODE[i]!.id);

/** Gemini embeddings when a key is there, else keyword search. */
export function geminiEmbedder(key: string | undefined): Embedder | null {
  return key && vectorsOk ? (texts) => embedTexts(texts, 'RETRIEVAL_QUERY', key, EMBED_TIMEOUT_MS) : null;
}

/**
 * search_sporting_code: the top articles for each incident description. Embeddings first (one
 * batched call for all incidents); keyword search (BM25) if there is no key or the call fails.
 */
export async function retrieve(descriptions: string[], embed: Embedder | null): Promise<{ articles: Article[][]; method: RetrievalMethod }> {
  if (embed) {
    try {
      const q = await embed(descriptions);
      return { articles: q.map((v) => cosineSearch(v, VECTORS.vectors, TOP_K)), method: 'embeddings' };
    } catch {
      // fall through to keywords
    }
  }
  return { articles: descriptions.map((d) => bm25Search(d, TOP_K)), method: 'keywords' };
}

/** The rules' articles join the retrieved ones, so the model always sees the rule that decides it. */
function withRuleArticles(found: Article[], rule: Omit<Ruling, 'source'>): Article[] {
  const out = [...found];
  for (const id of rule.articles) if (!out.some((a) => a.id === id)) out.push(ARTICLE_BY_ID.get(id)!);
  return out;
}

function drivers(i: Incident): string[] {
  return i.kind === 'contact' ? [i.front.code, i.rear.code] : [i.code];
}

export interface StewardResult {
  rulings: Ruling[];
  retrieval: RetrievalMethod;
  /** The articles shown to the model for each incident (for the UI and evals). */
  found: Record<string, string[]>;
}

/**
 * The Steward: one model call rules on every incident of the race, with the evidence and the
 * articles found for each. Guard rails: known incident, a driver who was involved, only articles
 * it was given, and a penalty those articles allow; otherwise that ruling falls back to the rules.
 */
export async function ruleOnIncidents(models: ModelGateway, incidents: Incident[], embed: Embedder | null, callbacks?: Callbacks): Promise<StewardResult> {
  const rules = incidents.map((i) => ruleOn(i));
  const descriptions = incidents.map(describeIncident);
  const { articles, method } = await retrieve(descriptions, embed);
  const shown = incidents.map((_, k) => withRuleArticles(articles[k]!, rules[k]!));
  const found = Object.fromEntries(incidents.map((i, k) => [i.id, shown[k]!.map((a) => a.id)]));
  if (!models.available) return { rulings: rules, retrieval: method, found };

  try {
    const user = incidents
      .map((i, k) => [`Incident ${i.id}`, `Evidence: ${descriptions[k]}`, 'Articles:', ...shown[k]!.map((a) => `[${a.id}] ${a.title}: ${a.text} (penalties: ${a.penalties.join(', ') || 'none'})`)].join('\n'))
      .join('\n\n');
    const r = await models.structured({ job: 'reasoning', schema: StewardOutputSchema, system: STEWARD_PROMPT_V2, user, timeoutMs: STRATEGY_TIMEOUT_MS, runName: 'steward', callbacks, maxTokens: STEWARD_MAX_TOKENS });
    const rulings = incidents.map((i, k): Ruling => {
      const m = r.value.rulings.find((x) => x.incidentId === i.id);
      const allowedIds = new Set(found[i.id]);
      const named = m?.guilty && m.guilty.toLowerCase() !== 'none' ? m.guilty : null;
      const guilty = m?.verdict === 'no_further_action' ? null : named;
      const ok =
        m &&
        m.articles.every((a) => allowedIds.has(a)) &&
        rulingAllowed(m) &&
        (m.verdict === 'no_further_action' || (guilty !== null && drivers(i).includes(guilty)));
      return ok ? { incidentId: i.id, verdict: m.verdict, guilty, articles: m.articles, reasoning: m.reasoning, source: r.model } : rules[k]!;
    });
    return { rulings, retrieval: method, found };
  } catch {
    return { rulings: rules, retrieval: method, found };
  }
}
