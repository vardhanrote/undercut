import { describe, expect, it } from 'vitest';
import { ruleOn } from '@/lib/steward/rules';
import { bm25Search, describeIncident } from '@/lib/steward/search';
import { checkSteward } from './checks';
import type { StewardScenario } from './scenario';

const files = import.meta.glob<{ default: StewardScenario }>('../scenarios/steward/*.ts', { eager: true });
const scenarios = Object.values(files).map((m) => m.default);

/** No model calls: the rule-based steward (the fallback) must get every scenario right. */
describe('steward scenarios on the rules', () => {
  it('has scenarios', () => expect(scenarios.length).toBeGreaterThanOrEqual(10));
  for (const s of scenarios) {
    it(s.id, () => expect(checkSteward(ruleOn(s.incident), s.expect)).toEqual([]));
  }
  it('keyword search finds a relevant article for most incidents', () => {
    const hits = scenarios.filter((s) => bm25Search(describeIncident(s.incident), 4).some((a) => s.expect.articles.includes(a.id))).length;
    expect(hits / scenarios.length).toBeGreaterThanOrEqual(0.6);
  });
});
