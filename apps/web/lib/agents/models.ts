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

/** No keys, or budget spent: every node goes straight to its rule-based fallback. */
export const NO_MODELS: ModelGateway = {
  available: false,
  structured: () => Promise.reject(new Error('no models')),
};

export function modelName(p: Provider): string {
  return p === 'groq' ? (process.env.UNDERCUT_GROQ_MODEL ?? 'llama-3.3-70b-versatile') : (process.env.UNDERCUT_GEMINI_MODEL ?? 'gemini-2.5-flash');
}

function make(p: Provider, key: string): BaseChatModel {
  return p === 'groq'
    ? new ChatGroq({ apiKey: key, model: modelName(p), temperature: 0.3, maxRetries: 0 })
    : new ChatGoogleGenerativeAI({ apiKey: key, model: modelName(p), temperature: 0.3, maxRetries: 0 });
}

/** Gateway from the server's own keys, or a visitor's key for one provider (sent per request). */
export function createGateway(keys: GatewayKeys = { groq: process.env.GROQ_API_KEY, gemini: process.env.GOOGLE_API_KEY }): ModelGateway {
  const have = (p: Provider) => Boolean(p === 'groq' ? keys.groq : keys.gemini);
  return {
    available: have('groq') || have('gemini'),
    async structured<T>(call: StructuredCall<T>) {
      const deadline = Date.now() + call.timeoutMs;
      let lastError: unknown = new Error('no model available');
      for (const p of ORDER[call.job].filter(have)) {
        const left = deadline - Date.now();
        if (left < 250) break;
        try {
          const model = make(p, (p === 'groq' ? keys.groq : keys.gemini)!);
          const runnable = model.withStructuredOutput(call.schema, { name: call.runName });
          const value = (await runnable.invoke(
            [
              { role: 'system', content: call.system },
              { role: 'user', content: call.user },
            ],
            { signal: AbortSignal.timeout(left), callbacks: call.callbacks, runName: call.runName },
          )) as T;
          return { value: call.schema.parse(value), model: `${p}:${modelName(p)}` };
        } catch (e) {
          lastError = e;
        }
      }
      throw lastError;
    },
  };
}
