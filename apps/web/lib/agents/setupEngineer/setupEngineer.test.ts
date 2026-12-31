import { describe, expect, it } from 'vitest';
import { BASE_SETUP, setupDiff } from '@undercut/sim';
import { mockModel, NO_MODELS } from '../testing/mockModel';
import { buildGarage, garageInput, GARAGE_RECURSION_LIMIT, type GarageStateType } from './node';
import { acceptHypothesis, reportNumbersOk } from './tools';
import { setupKey } from '@/lib/garage/rules';

const always = async () => true;

async function run(models: Parameters<typeof buildGarage>[0]['models'], budget: number, complaint = 'understeer in fast corners') {
  const g = buildGarage({ models, spend: always });
  return (await g.invoke(garageInput('monza', complaint, budget), { recursionLimit: GARAGE_RECURSION_LIMIT })) as GarageStateType;
}

describe('setup engineer guard rails', () => {
  const tested = new Set([setupKey(BASE_SETUP)]);
  it('accepts one in-range change', () => {
    const ok = acceptHypothesis({ field: 'rearWing', to: 4, why: '', expect: '' }, BASE_SETUP, tested);
    expect(ok?.change).toEqual({ field: 'rearWing', from: 6, to: 4 });
  });
  it('rejects out-of-range values, no-ops and repeats', () => {
    expect(acceptHypothesis({ field: 'rearWing', to: 14, why: '', expect: '' }, BASE_SETUP, tested)).toBeNull();
    expect(acceptHypothesis({ field: 'rearWing', to: 6, why: '', expect: '' }, BASE_SETUP, tested)).toBeNull();
    const t2 = new Set([...tested, setupKey({ ...BASE_SETUP, rearWing: 4 })]);
    expect(acceptHypothesis({ field: 'rearWing', to: 4, why: '', expect: '' }, BASE_SETUP, t2)).toBeNull();
  });
  it('catches invented numbers in the report', () => {
    const facts = { gainPerLapS: 0.42, base: BASE_SETUP };
    expect(reportNumbersOk({ headline: '0.42 s a lap faster', paragraphs: ['Rear wing down from 6.'] }, facts)).toBe(true);
    expect(reportNumbersOk({ headline: '0.9 s a lap faster', paragraphs: ['x'] }, facts)).toBe(false);
  });
});

describe('garage graph', () => {
  it('runs on the rules with no models: baseline, experiments, report', async () => {
    const s = await run(NO_MODELS, 2);
    expect(s.log).toHaveLength(3);
    expect(s.log[0]!.change).toBeNull();
    expect(s.report?.source).toBe('rules');
    expect(s.log.every((e) => e.source === 'rules')).toBe(true);
    // The best setup is the base plus only the kept changes.
    const kept = s.log.filter((e) => e.change && e.verdict.keep).length;
    expect(setupDiff(BASE_SETUP, s.best).length).toBeLessThanOrEqual(kept);
  }, 60_000);

  it('uses the model hypothesis when valid, the rules when it repeats itself', async () => {
    const m = mockModel({
      setupEngineer: { field: 'frontWing', to: 8, why: 'high-speed understeer', expect: 'better fast corners' },
      setupReport: { headline: 'Done', paragraphs: ['Front wing up.'] },
    });
    const s = await run(m, 2);
    expect(s.log[1]!.source).toBe('mock:test');
    expect(s.log[1]!.change).toEqual({ field: 'frontWing', from: 6, to: 8 });
    // Same answer again is either a no-op (kept) or a repeat (reverted): the rules step in.
    expect(s.log[2]!.source).toBe('rules');
    expect(s.report?.source).toBe('mock:test');
  }, 60_000);

  it('falls back to the rules when the model times out or invents numbers', async () => {
    const m = mockModel({
      setupEngineer: { delayMs: 60_000, value: {} },
      setupReport: { headline: '3.7 s faster', paragraphs: ['Trust me.'] },
    });
    const s = await run(m, 2);
    expect(s.log.slice(1).every((e) => e.source === 'rules')).toBe(true);
    expect(s.report?.source).toBe('rules');
  }, 60_000);
});
