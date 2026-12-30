import { describe, expect, it } from 'vitest';
import { planSpeech, rankVoice } from './voice';

const fixed = (v: number) => () => v;

describe('planSpeech', () => {
  it('splits a line into phrases with breaths between sentences', () => {
    const p = planSpeech('Gap is 1.2. Keep pushing, he is closing.', 'normal', fixed(0.9));
    expect(p.parts.map((x) => x.text)).toEqual(['Gap is 1.2.', 'Keep pushing,', 'he is closing.']);
    expect(p.parts[0]!.pauseMs).toBeGreaterThan(p.parts[1]!.pauseMs);
    expect(p.parts.at(-1)!.pauseMs).toBe(0);
  });

  it('keeps decimals inside a phrase', () => {
    const p = planSpeech('VAR 0.5 ahead.', 'normal', fixed(0.9));
    expect(p.parts).toHaveLength(1);
  });

  it('ends on a falling note and opens higher', () => {
    const p = planSpeech('Tyres look good, keep it steady.', 'normal', fixed(0.5));
    expect(p.parts[0]!.pitch).toBeGreaterThan(p.parts[1]!.pitch);
  });

  it('punches call words', () => {
    const p = planSpeech('Box, box. New mediums.', 'urgent', fixed(0.5));
    expect(p.parts[0]!.pitch).toBeGreaterThan(p.parts[2]!.pitch);
    expect(p.parts[0]!.volume).toBe(1);
  });

  it('sounds more urgent for urgent messages than for info', () => {
    const u = planSpeech('Defend now.', 'urgent', fixed(0.5)).parts[0]!;
    const i = planSpeech('Lap time is fine.', 'info', fixed(0.5)).parts[0]!;
    expect(u.rate).toBeGreaterThan(i.rate);
    expect(u.pitch).toBeGreaterThan(i.pitch);
  });

  it('sometimes eases in with an opener, never on urgent lines', () => {
    expect(planSpeech('Tyres look good.', 'info', fixed(0.1)).text).toMatch(/^(Okay|Right|Alright), tyres look good\.$/);
    expect(planSpeech('Box this lap.', 'urgent', fixed(0.1)).text).toBe('Box this lap.');
    expect(planSpeech('VAR is close.', 'info', fixed(0.1)).text).toBe('VAR is close.');
  });

  it('keeps every value in the speech engine range', () => {
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
      for (const pr of ['urgent', 'normal', 'info'] as const) {
        for (const part of planSpeech('Box, box! Push now, push.', pr, fixed(r)).parts) {
          expect(part.rate).toBeGreaterThanOrEqual(0.85);
          expect(part.rate).toBeLessThanOrEqual(1.3);
          expect(part.pitch).toBeGreaterThanOrEqual(0.8);
          expect(part.pitch).toBeLessThanOrEqual(1.2);
        }
      }
    }
  });
});

describe('rankVoice', () => {
  it('prefers a natural British male voice', () => {
    const voices = [
      { name: 'Microsoft David - English (United States)', lang: 'en-US' },
      { name: 'Google UK English Male', lang: 'en-GB' },
      { name: 'Microsoft Ryan Online (Natural) - English (United Kingdom)', lang: 'en-GB' },
      { name: 'Microsoft Hazel - English (United Kingdom)', lang: 'en-GB' },
    ];
    const best = [...voices].sort((a, b) => rankVoice(b) - rankVoice(a))[0]!;
    expect(best.name).toContain('Ryan');
  });

  it('rejects non-English voices', () => {
    expect(rankVoice({ name: 'Microsoft Hortense', lang: 'fr-FR' })).toBe(-1);
  });
});
