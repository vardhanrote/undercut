import { describe, expect, it } from 'vitest';
import { questionFrom } from './intent';

describe('spoken question to crew question', () => {
  const cases: [string, string | null][] = [
    ["What's the gap to the car ahead?", 'gap'],
    ['Who is behind me?', 'gap'],
    ['How far back is P3', 'gap'],
    ['How are the tyres?', 'tyres'],
    ['Can we go to the end on these tyres?', 'tyres'],
    ['My tires are gone, no grip', 'tyres'],
    ['Should I box?', 'box'],
    ['Do we pit this lap for new tyres?', 'box'],
    ['When is the stop?', 'box'],
    ['How am I driving?', 'pace'],
    ['Where am I losing time?', 'pace'],
    ['Any tips for the braking?', 'pace'],
    ['Thank you.', null],
    ['', null],
  ];
  for (const [text, q] of cases) it(`"${text}" -> ${q}`, () => expect(questionFrom(text)).toBe(q));
});
