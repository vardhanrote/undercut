import { describe, expect, it } from 'vitest';
import { rivalAnalystFallback, rivalAnalystInput } from '@/lib/agents/rivalAnalyst/tools';
import { checkRival } from './checks';
import type { RivalScenario } from './scenario';

declare global {
  interface ImportMeta {
    glob<T>(pattern: string, options: { eager: true }): Record<string, T>;
  }
}

const files = import.meta.glob<{ default: RivalScenario }>('../scenarios/rival/*.ts', { eager: true });

/** Every scenario's expected answer must follow from the strategy model alone: it proves the "why". */
describe('rival scenarios are right by the strategy model', () => {
  for (const { default: s } of Object.values(files)) {
    it(s.id, () => {
      const out = rivalAnalystFallback(rivalAnalystInput(s.view, s.event.type));
      expect(checkRival(out, s.expect)).toEqual([]);
    });
  }
});

import { drivingCoachFallback, drivingCoachInput } from '@/lib/agents/drivingCoach/tools';
import { checkCoach } from './checks';
import type { CoachScenario } from './scenario';

const coachFiles = import.meta.glob<{ default: CoachScenario }>('../scenarios/coach/*.ts', { eager: true });

describe('coach scenarios are right by the rule-based coach', () => {
  for (const { default: s } of Object.values(coachFiles)) {
    it(s.id, () => {
      expect(checkCoach(drivingCoachFallback(drivingCoachInput(s.view)), s.expect)).toEqual([]);
    });
  }
});
