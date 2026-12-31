import { describe, expect, it } from 'vitest';
import { SPORTING_CODE } from '@undercut/data/sporting-code';
import { bm25Search, cosineSearch, describeIncident, tokens } from './search';
import { ruleOn, rulingAllowed } from './rules';
import type { CarAtIncident, ContactIncident, TrackLimitsIncident } from './types';

const car = (code: string, o: Partial<CarAtIncident> = {}): CarAtIncident => ({
  code,
  speedKph: 200,
  movedTowardM: 0,
  offTrackBefore: false,
  positionBefore: 4,
  positionAfter: 4,
  speedLossKph: 5,
  offTrackAfter: false,
  ...o,
});

const contact = (o: Partial<ContactIncident> = {}): ContactIncident => ({
  kind: 'contact',
  id: 'c1',
  lap: 3,
  timeS: 300,
  corner: 'Turn 1',
  closingKph: 20,
  layout: 'nose_to_tail',
  gapAlongM: 5,
  front: car('AAA', { positionBefore: 4 }),
  rear: car('YOU', { positionBefore: 5, positionAfter: 5 }),
  ...o,
});

const limits = (strike: number, forcedOff = false): TrackLimitsIncident => ({ kind: 'trackLimits', id: 't1', lap: 4, timeS: 400, corner: 'Turn 4', code: 'YOU', strike, forcedOff });

describe('steward rules', () => {
  it('blames the rear car for running into the back, scaled by consequence', () => {
    const light = ruleOn(contact());
    expect(light.guilty).toBe('YOU');
    expect(light.verdict).toBe('warning');
    expect(light.articles).toContain('2.1');
    const costly = ruleOn(contact({ front: car('AAA', { positionBefore: 4, positionAfter: 6 }) }));
    expect(costly.verdict).toBe('time_5s');
    const heavy = ruleOn(contact({ closingKph: 40, front: car('AAA', { offTrackAfter: true }) }));
    expect(heavy.verdict).toBe('time_10s');
  });

  it('takes no further action for a tap with no effect', () => {
    const r = ruleOn(contact({ closingKph: 6 }));
    expect(r.verdict).toBe('no_further_action');
    expect(r.guilty).toBeNull();
  });

  it('calls side-by-side contact with a proper overlap a racing incident', () => {
    const r = ruleOn(contact({ layout: 'side_by_side', gapAlongM: 1, closingKph: 8 }));
    expect(r.verdict).toBe('no_further_action');
    expect(r.articles).toContain('1.2');
  });

  it('blames the car that moved into a car alongside', () => {
    const r = ruleOn(
      contact({ layout: 'side_by_side', gapAlongM: 1.5, front: car('AAA', { movedTowardM: 1.2 }), rear: car('YOU', { offTrackAfter: true, speedLossKph: 50 }) }),
    );
    expect(r.guilty).toBe('AAA');
    expect(r.articles).toContain('2.4');
    expect(r.verdict).toBe('time_5s');
  });

  it('blames a late lunge from too far back', () => {
    const r = ruleOn(contact({ layout: 'side_by_side', gapAlongM: 4, rear: car('YOU', { movedTowardM: 0.8 }), front: car('AAA', { positionAfter: 5 }) }));
    expect(r.guilty).toBe('YOU');
    expect(r.articles).toContain('2.3');
  });

  it('blames an unsafe rejoin over everything else', () => {
    const r = ruleOn(contact({ front: car('AAA', { offTrackBefore: true }), rear: car('YOU', { speedLossKph: 60 }) }));
    expect(r.guilty).toBe('AAA');
    expect(r.articles).toContain('2.6');
    expect(r.verdict).toBe('time_5s');
  });

  it('follows the track-limits scale', () => {
    expect(ruleOn(limits(3)).verdict).toBe('warning');
    expect(ruleOn(limits(4)).verdict).toBe('time_5s');
    expect(ruleOn(limits(5, true)).verdict).toBe('no_further_action');
  });

  it('only allows penalties the cited articles provide', () => {
    expect(rulingAllowed({ verdict: 'time_5s', articles: ['2.1'] })).toBe(true);
    expect(rulingAllowed({ verdict: 'drive_through', articles: ['2.1'] })).toBe(false);
    expect(rulingAllowed({ verdict: 'time_5s', articles: ['9.9'] })).toBe(false);
    expect(rulingAllowed({ verdict: 'no_further_action', articles: ['1.2'] })).toBe(true);
  });
});

describe('sporting code search', () => {
  it('tokenises and drops filler words', () => {
    expect(tokens('The car RAN into the back of another car!')).toEqual(['car', 'ran', 'back', 'another', 'car']);
  });

  it('finds the right article by keywords', () => {
    expect(bm25Search('rejoining the track unsafely after going off', 3)[0]!.id).toBe('2.6');
    expect(bm25Search('pit lane speed limit', 3)[0]!.id).toBe('4.1');
    expect(bm25Search('track limits fourth time penalty', 3).map((a) => a.id)).toContain('3.4');
  });

  it('ranks by cosine similarity', () => {
    const vecs = SPORTING_CODE.map((_, i) => (i === 5 ? [1, 0] : [0, 1]));
    expect(cosineSearch([0.9, 0.1], vecs, 1)[0]!.id).toBe(SPORTING_CODE[5]!.id);
  });

  it('describes an incident in plain words', () => {
    const d = describeIncident(contact({ front: car('AAA', { offTrackBefore: true }) }));
    expect(d).toMatch(/Turn 1/);
    expect(d).toMatch(/AAA/);
    expect(d).toMatch(/rejoin/i);
    expect(describeIncident(limits(4))).toMatch(/4th time beyond the track limits/);
  });
});
