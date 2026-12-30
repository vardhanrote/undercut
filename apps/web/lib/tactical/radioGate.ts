import type { Priority } from './triggers';

export interface RadioMessage {
  id: string;
  text: string;
  priority: Priority;
  /** Messages with the same key within DEDUPE_S of each other are said once. */
  key: string;
  /** Session clock (s) when the message was made. */
  createdAt: number;
  /** Who wrote it: an agent, or the rule-based basic engineer. */
  source?: 'agent' | 'basic';
}

const RANK: Record<Priority, number> = { urgent: 0, normal: 1, info: 2 };
const STALE_S: Record<Priority, number> = { urgent: 12, normal: 12, info: 8 };
const DEDUPE_S = 60;
const PER_LAP = 2;

/**
 * The radio's discipline (code, not an LLM): urgent first, at most two other messages a
 * lap, no repeats, and nothing read out after the moment has passed.
 */
export class RadioGate {
  private queue: RadioMessage[] = [];
  private said = new Map<string, number>();
  private budgetLap = -1;
  private spent = 0;

  /** Queue a message. Returns false if it repeats something said recently. */
  offer(m: RadioMessage, lap: number): boolean {
    void lap;
    const last = this.said.get(m.key);
    if (last !== undefined && m.createdAt - last < DEDUPE_S) return false;
    this.queue = this.queue.filter((q) => q.key !== m.key); // a newer take replaces a queued one
    this.queue.push(m);
    return true;
  }

  /** The next message to say now, or null. Call when the radio is free. */
  next(now: number, lap: number): RadioMessage | null {
    if (lap !== this.budgetLap) {
      this.budgetLap = lap;
      this.spent = 0;
    }
    this.queue = this.queue.filter((m) => now - m.createdAt <= STALE_S[m.priority]);
    const ready = this.queue
      .filter((m) => m.priority === 'urgent' || this.spent < PER_LAP)
      .sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.createdAt - b.createdAt);
    const m = ready[0];
    if (!m) return null;
    this.queue = this.queue.filter((q) => q !== m);
    if (m.priority !== 'urgent') this.spent++;
    this.said.set(m.key, now);
    return m;
  }

  /** Messages waiting, for the pit-wall panel. */
  get pending(): readonly RadioMessage[] {
    return this.queue;
  }
}
