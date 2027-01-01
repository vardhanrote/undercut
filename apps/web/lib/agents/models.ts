/**
 * Server only: the browser never imports lib/agents (LLM keys stay on the server).
 *
 * One gateway for every model call. Each job has a preferred provider and falls back to the
 * other: Groq's fast model for radio, Gemini for strategy reasoning. Calls are cut off at a
 * deadline; the caller then uses its rule-based fallback.
 */
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatGroq } from '@langchain/groq';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { Callbacks } from '@langchain/core/callbacks/manager';
import type { z } from 'zod';

export type ModelJob = 'radio' | 'reasoning';
export type Provider = 'groq' | 'gemini';

export interface StructuredCall<T> {
  job: ModelJob;
  schema: z.ZodType<T>;
  system: string;
  user: string;
  timeoutMs: number;
  /** Shown in traces, e.g. "strategist". */
  runName: string;
  callbacks?: Callbacks;
  /** Output token cap when the job's default is too small (a long structured answer). */
  maxTokens?: number;
}

export interface ModelGateway {
  /** False when no provider has a key: callers go straight to their fallback. */
  readonly available: boolean;
  structured<T>(call: StructuredCall<T>): Promise<{ value: T; model: string }>;
}

export interface GatewayKeys {
  groq?: string;
  gemini?: string;
}

const ORDER: Record<ModelJob, Provider[]> = { radio: ['groq', 'gemini'], reasoning: ['gemini', 'groq'] };

/**
 * Free tiers are small and counted per model: Groq allows about 100 requests a day for each
 * model, Gemini limits requests per minute. So each provider has a list of models, tried in
 * order; one that runs out is benched (until the next UTC day, or for a minute) and skipped.
 */
const DEFAULT_MODELS: Record<Provider, string[]> = {
  groq: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'],
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
};

function modelList(p: Provider): string[] {
  const env = p === 'groq' ? process.env.UNDERCUT_GROQ_MODELS ?? process.env.UNDERCUT_GROQ_MODEL : process.env.UNDERCUT_GEMINI_MODELS ?? process.env.UNDERCUT_GEMINI_MODEL;
  const list = env ? env.split(',').map((m) => m.trim()).filter(Boolean) : [];
  return list.length ? list : DEFAULT_MODELS[p];
}

/** No keys, or budget spent: every node goes straight to its rule-based fallback. */
export const NO_MODELS: ModelGateway = {
  available: false,
  structured: () => Promise.reject(new Error('no models')),
};

/** The provider's first model, for labels and reports. */
export function modelName(p: Provider): string {
  return modelList(p)[0]!;
}

/**
 * Groq counts the output a request may use against its per-minute token limit, so cap it: a
 * radio answer is a few dozen tokens. gpt-oss models also spend hidden reasoning tokens; low
 * effort keeps them (and latency) down.
 */
const MAX_TOKENS: Record<ModelJob, number> = { radio: 256, reasoning: 512 };

/** Builds a chat model; swapped for a fake in tests. */
export interface StructuredModel {
  withStructuredOutput(
    schema: z.ZodType<unknown>,
    config: { name: string },
  ): { invoke(input: { role: string; content: string }[], options: { signal: AbortSignal; callbacks?: Callbacks; runName: string }): Promise<unknown> };
}
export type ModelFactory = (p: Provider, model: string, key: string, job: ModelJob, maxTokens?: number) => StructuredModel;

// LangChain's overloaded generic withStructuredOutput doesn't narrow to StructuredModel, hence the cast.
const realFactory: ModelFactory = (p, model, key, job, maxTokens = MAX_TOKENS[job]): StructuredModel =>
  (p === 'groq'
    ? new ChatGroq({ apiKey: key, model, temperature: 0.3, maxRetries: 0, maxTokens, ...(model.startsWith('openai/gpt-oss') ? { reasoningEffort: 'low' as const } : {}) })
    : new ChatGoogleGenerativeAI({ apiKey: key, model, temperature: 0.3, maxRetries: 0, maxOutputTokens: maxTokens })) as BaseChatModel as unknown as StructuredModel;

/** How long a model sits out after this error, in ms from now; 0 = not a quota error. */
function benchFor(e: unknown, now: number): number {
  const msg = String((e as Error)?.message ?? e);
  if (!/\b429\b|rate limit|quota|RESOURCE_EXHAUSTED/i.test(msg)) return 0;
  if (/per day|RPD|daily|per_day|PerDay/i.test(msg)) {
    const next = new Date(now);
    next.setUTCHours(24, 0, 0, 0);
    return next.getTime() - now;
  }
  return 60_000;
}

/** Benched models, shared by every gateway on this server instance. */
const SHARED_BENCH = new Map<string, number>();

export interface GatewayOptions {
  factory?: ModelFactory;
  models?: Partial<Record<Provider, string[]>>;
  now?: () => number;
  bench?: Map<string, number>;
}

/** Gateway from the server's own keys, or a visitor's key for one provider (sent per request). */
export function createGateway(
  keys: GatewayKeys = { groq: process.env.GROQ_API_KEY, gemini: process.env.GOOGLE_API_KEY },
  opts: GatewayOptions = {},
): ModelGateway {
  const factory = opts.factory ?? realFactory;
  const now = opts.now ?? Date.now;
  // A test's fake models get their own bench; real ones share the server's.
  const bench = opts.bench ?? (opts.factory ? new Map<string, number>() : SHARED_BENCH);
  const keyOf = (p: Provider) => (p === 'groq' ? keys.groq : keys.gemini);
  const listOf = (p: Provider) => opts.models?.[p] ?? modelList(p);
  return {
    available: Boolean(keys.groq || keys.gemini),
    async structured<T>(call: StructuredCall<T>) {
      const deadline = Date.now() + call.timeoutMs;
      let lastError: unknown = new Error('no model available');
      for (const p of ORDER[call.job]) {
        const key = keyOf(p);
        if (!key) continue;
        for (const name of listOf(p)) {
          const id = `${p}:${name}`;
          if ((bench.get(id) ?? 0) > now()) continue;
          const left = deadline - Date.now();
          if (left < 250) throw lastError;
          try {
            const runnable = factory(p, name, key, call.job, call.maxTokens).withStructuredOutput(call.schema, { name: call.runName });
            const value = (await runnable.invoke(
              [
                { role: 'system', content: call.system },
                { role: 'user', content: call.user },
              ],
              { signal: AbortSignal.timeout(left), callbacks: call.callbacks, runName: call.runName },
            )) as T;
            return { value: call.schema.parse(value), model: id };
          } catch (e) {
            lastError = e;
            const ms = benchFor(e, now());
            if (ms) bench.set(id, now() + ms);
            if (process.env.UNDERCUT_DEBUG_MODELS) console.warn(`[models] ${call.runName} via ${id}${ms ? ` (benched ${Math.round(ms / 60000)} min)` : ''}: ${String((e as Error)?.message ?? e).slice(0, 200)}${process.env.UNDERCUT_DEBUG_MODELS === 'full' ? `\n…${String((e as Error)?.message ?? e).slice(-300)}` : ''}`);
          }
        }
      }
      throw lastError;
    },
  };
}
