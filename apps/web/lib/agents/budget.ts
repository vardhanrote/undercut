/**
 * Server only. Keeps the public demo inside the free model quotas: each visitor's session
 * gets a budget of pit-crew calls, and the whole site a daily cap. Past either, the crew
 * runs as the rule-based basic engineer. Upstash Redis when configured; otherwise an
 * in-memory window (per server instance, good enough for local development).
 */
import { createHash } from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

/** Crew calls per session in a 30-minute window: about a 15-lap race's worth. */
export const SESSION_LIMIT = 30;
const SESSION_WINDOW_MS = 30 * 60 * 1000;
/**
 * Crew calls per day across the site, on the server's own keys. One crew call makes one or
 * two model calls; the free tiers give roughly 300 Groq requests a day (100 per model, three
 * models) plus Gemini's per-minute allowance, so keep well inside that.
 */
export const DAILY_LIMIT = 250;

export interface BudgetResult {
  ok: boolean;
  /** Calls left in this session's window. */
  remaining: number;
  reason?: 'session' | 'daily';
}

interface Limiter {
  limit(id: string): Promise<{ success: boolean; remaining: number }>;
}

class MemoryWindow implements Limiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}
  async limit(id: string) {
    const now = Date.now();
    const list = (this.hits.get(id) ?? []).filter((t) => now - t < this.windowMs);
    const success = list.length < this.max;
    if (success) list.push(now);
    this.hits.set(id, list);
    if (this.hits.size > 5000) this.hits.clear(); // a dev server never needs more
    return { success, remaining: Math.max(0, this.max - list.length) };
  }
}

let limiters: { session: Limiter; daily: Limiter; store: 'upstash' | 'memory' } | null = null;

/** The Upstash Redis client when configured (Vercel Marketplace; this project's prefix is UNDERCUT_BUDGET_). */
export function redisFromEnv(): Redis | null {
  const env = process.env;
  const url = env.UNDERCUT_BUDGET_KV_REST_API_URL ?? env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.UNDERCUT_BUDGET_KV_REST_API_TOKEN ?? env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
}

function getLimiters() {
  if (limiters) return limiters;
  const redis = redisFromEnv();
  if (redis) {
    limiters = {
      session: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(SESSION_LIMIT, '30 m'), prefix: 'undercut:crew:session' }),
      daily: new Ratelimit({ redis, limiter: Ratelimit.fixedWindow(DAILY_LIMIT, '1 d'), prefix: 'undercut:crew:daily' }),
      store: 'upstash',
    };
  } else {
    limiters = {
      session: new MemoryWindow(SESSION_LIMIT, SESSION_WINDOW_MS),
      daily: new MemoryWindow(DAILY_LIMIT, 24 * 60 * 60 * 1000),
      store: 'memory',
    };
  }
  return limiters;
}

export function budgetStore(): 'upstash' | 'memory' {
  return getLimiters().store;
}

/**
 * Spend one crew call for this visitor. `ownKey` calls (the visitor's own model key) skip
 * the site-wide cap but still count against the session.
 */
export async function spendBudget(sessionId: string, ip: string, ownKey: boolean): Promise<BudgetResult> {
  const l = getLimiters();
  try {
    // Never store a visitor's IP address: a short one-way hash is enough to tell them apart.
    const who = createHash('sha256').update(ip).digest('base64url').slice(0, 12);
    const s = await l.session.limit(`${sessionId}:${who}`);
    if (!s.success) return { ok: false, remaining: 0, reason: 'session' };
    if (!ownKey) {
      const d = await l.daily.limit('site');
      if (!d.success) return { ok: false, remaining: s.remaining, reason: 'daily' };
    }
    return { ok: true, remaining: s.remaining };
  } catch {
    // The limiter is down: fail closed to the basic engineer rather than spend quota blind.
    return { ok: false, remaining: 0, reason: 'daily' };
  }
}

/**
 * Garage sessions cost server CPU (about a minute of simulation each), and the free plan has
 * a few CPU-hours a month, so they have their own, smaller limits.
 */
export const GARAGE_SESSION_LIMIT = 3;
export const GARAGE_DAILY_LIMIT = 15;
let garageLimiters: { session: Limiter; daily: Limiter } | null = null;

export async function spendGarageRun(sessionId: string, ip: string): Promise<BudgetResult> {
  if (!garageLimiters) {
    const redis = redisFromEnv();
    garageLimiters = redis
      ? {
          session: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(GARAGE_SESSION_LIMIT, '30 m'), prefix: 'undercut:garage:session' }),
          daily: new Ratelimit({ redis, limiter: Ratelimit.fixedWindow(GARAGE_DAILY_LIMIT, '1 d'), prefix: 'undercut:garage:daily' }),
        }
      : { session: new MemoryWindow(GARAGE_SESSION_LIMIT, SESSION_WINDOW_MS), daily: new MemoryWindow(GARAGE_DAILY_LIMIT, 24 * 60 * 60 * 1000) };
  }
  try {
    const who = createHash('sha256').update(ip).digest('base64url').slice(0, 12);
    const s = await garageLimiters.session.limit(`${sessionId}:${who}`);
    if (!s.success) return { ok: false, remaining: 0, reason: 'session' };
    const d = await garageLimiters.daily.limit('site');
    if (!d.success) return { ok: false, remaining: s.remaining, reason: 'daily' };
    return { ok: true, remaining: s.remaining };
  } catch {
    return { ok: false, remaining: 0, reason: 'daily' };
  }
}
