import { describe, expect, it } from 'vitest';
import type { ContactIncident, TrackLimitsIncident } from '@/lib/steward/types';
import { mockModel, NO_MODELS } from '../testing/mockModel';
import { retrieve, ruleOnIncidents } from './node';

const car = (code: string, o = {}) => ({ code, speedKph: 210, movedTowardM: 0, offTrackBefore: false, positionBefore: 3, positionAfter: 3, speedLossKph: 0, offTrackAfter: false, ...o });
const rearEnd: ContactIncident = {
  kind: 'contact',
  id: 'c1',
  lap: 2,
  timeS: 200,
  corner: 'Turn 1',
  closingKph: 22,
  layout: 'nose_to_tail',
  gapAlongM: 5,
  front: car('AAA', { positionAfter: 4 }),
  rear: car('YOU', { positionBefore: 4, positionAfter: 3 }),
};
const limits: TrackLimitsIncident = { kind: 'trackLimits', id: 't1', lap: 5, timeS: 500, corner: 'Turn 4', code: 'YOU', strike: 4, forcedOff: false };

describe('steward node', () => {
  it('rules on the rules without models, retrieving by keywords', async () => {
    const r = await ruleOnIncidents(NO_MODELS, [rearEnd, limits], null);
    expect(r.retrieval).toBe('keywords');
    expect(r.rulings.map((x) => [x.verdict, x.guilty, x.source])).toEqual([
      ['time_5s', 'YOU', 'rules'],
      ['time_5s', 'YOU', 'rules'],
    ]);
    // The deciding articles are always among those shown.
    expect(r.found.c1).toContain('2.1');
    expect(r.found.t1).toContain('3.4');
  });

  it('keeps a valid model ruling', async () => {
    const models = mockModel({
      steward: { rulings: [{ incidentId: 'c1', verdict: 'time_5s', guilty: 'YOU', articles: ['2.1'], reasoning: 'YOU hit the back of AAA, who lost a place.' }] },
    });
    const r = await ruleOnIncidents(models, [rearEnd, limits], null);
    expect(r.rulings[0]).toMatchObject({ verdict: 'time_5s', guilty: 'YOU', source: 'mock:test' });
    // No ruling from the model for t1: that one comes from the rules.
    expect(r.rulings[1]!.source).toBe('rules');
    expect(models.calls[0]!.user).toMatch(/\[2\.1\] Causing a collision/);
  });

  it('rejects a penalty the cited article does not allow, an uninvolved driver, or an article not shown', async () => {
    const bad = [
      { incidentId: 'c1', verdict: 'drive_through', guilty: 'YOU', articles: ['2.1'], reasoning: 'x' },
      { incidentId: 'c1', verdict: 'time_5s', guilty: 'BBB', articles: ['2.1'], reasoning: 'x' },
      { incidentId: 'c1', verdict: 'time_5s', guilty: 'YOU', articles: ['4.3'], reasoning: 'x' },
    ];
    for (const b of bad) {
      const r = await ruleOnIncidents(mockModel({ steward: { rulings: [b] } }), [rearEnd], null);
      expect(r.rulings[0]!.source).toBe('rules');
    }
  });

  it('falls back to the rules on timeout or error', async () => {
    const slow = await ruleOnIncidents(mockModel({ steward: { delayMs: 60_000, value: { rulings: [] } } }), [rearEnd], null);
    expect(slow.rulings[0]!.source).toBe('rules');
    const err = await ruleOnIncidents(mockModel({ steward: new Error('429 quota') }), [rearEnd], null);
    expect(err.rulings[0]!.source).toBe('rules');
  });

  it('uses embeddings when they work and keywords when they fail', async () => {
    const one = Array.from({ length: 256 }, (_, i) => (i === 0 ? 1 : 0));
    expect((await retrieve(['x'], async () => [one])).method).toBe('embeddings');
    expect((await retrieve(['pit lane speed'], async () => Promise.reject(new Error('down')))).method).toBe('keywords');
  });
});
