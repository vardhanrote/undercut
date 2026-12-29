import { describe, expect, it } from 'vitest';
import { checkLine } from './checks';
import { makeView } from './scenario';

const view = makeView();
const facts = { view, inputNumbers: [2.1, 3.4, 5, 10] };

describe('radio line checks', () => {
  it('passes a clean line', () => {
    const r = checkLine({ text: 'VAR is 2.1 ahead. Battery is good, push now.', priority: 'normal' }, { say: 'must', mention: ['VAR'] }, facts);
    expect(r.failures).toEqual([]);
  });

  it('fails silence when a line is required, and a line when silence is right', () => {
    expect(checkLine(null, { say: 'must' }, facts).failures).toContain('silent');
    expect(checkLine({ text: 'All good.', priority: 'info' }, { say: 'never' }, facts).failures).toContain('spoke');
  });

  it('catches a car ahead described as behind, and the reverse', () => {
    expect(checkLine({ text: 'VAR is 2.1 behind, cover the inside.', priority: 'normal' }, { say: 'must' }, facts).failures).toContain('direction:VAR');
    expect(checkLine({ text: 'OKO, 3.4 in front. Chase him down.', priority: 'normal' }, { say: 'must' }, facts).failures).toContain('direction:OKO');
  });

  it('catches a driver code that is not in the race, and a missing mention', () => {
    const r = checkLine({ text: 'ZED is closing, cover.', priority: 'normal' }, { say: 'must', mention: ['OKO'] }, facts);
    expect(r.failures).toContain('unknown-code:ZED');
    expect(r.failures).toContain('missing:OKO');
  });

  it('catches the driver addressed by a rival code', () => {
    expect(checkLine({ text: 'MOR, stay out on mediums.', priority: 'normal' }, { say: 'must' }, facts).failures).toContain('addressed-as:MOR');
  });

  it('catches numbers not in the input, but allows rounding and corner numbers', () => {
    expect(checkLine({ text: 'Gap 7.3 to VAR.', priority: 'normal' }, { say: 'must' }, facts).failures).toContain('number:7.3');
    expect(checkLine({ text: 'VAR 2.1 ahead, Turn 4 is your chance.', priority: 'normal' }, { say: 'must' }, facts).failures).toEqual([]);
  });

  it('box checks: required box call with tyre, and no false box call', () => {
    expect(checkLine({ text: 'Box this lap.', priority: 'urgent' }, { say: 'must', box: 'soft' }, facts).failures).toContain('box:soft');
    expect(checkLine({ text: 'Box, box for softs.', priority: 'urgent' }, { say: 'must', box: 'soft' }, facts).failures).toEqual([]);
    expect(checkLine({ text: 'Box now.', priority: 'normal' }, { say: 'must', noBox: true }, facts).failures).toContain('false-box');
    expect(checkLine({ text: 'Box in two laps for hards.', priority: 'normal' }, { say: 'must', noBox: true }, facts).failures).toEqual([]);
    expect(checkLine({ text: "Stay out, don't box.", priority: 'normal' }, { say: 'must', noBox: true }, facts).failures).toEqual([]);
  });

  it('length and priority', () => {
    const long = 'This is a very long radio message that goes on and on with far too many words for a driver at speed.';
    expect(checkLine({ text: long, priority: 'info' }, { say: 'may' }, facts).failures).toContain('too-long');
    expect(checkLine({ text: 'Contact with OKO.', priority: 'info' }, { say: 'must', minPriority: 'urgent' }, facts).failures).toContain('priority');
  });
});
