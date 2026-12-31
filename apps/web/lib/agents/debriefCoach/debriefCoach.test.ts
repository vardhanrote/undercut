import { describe, expect, it } from 'vitest';
import { summarise } from '@/lib/coach/debrief';
import type { CornerDelta } from '@/lib/coach/corners';
import { mockModel, NO_MODELS } from '../testing/mockModel';
import { writeDebrief } from './node';
import { DebriefSummarySchema } from './schema';

const corners = (t4: number): CornerDelta[] => [
  { corner: 'Turn 1', kind: 'slow', lossS: 0.1, brakeEarlyM: 5, minSpeedDeltaKph: -2, exitSpeedDeltaKph: -1 },
  { corner: 'Turn 4', kind: 'slow', lossS: t4, brakeEarlyM: 30, minSpeedDeltaKph: -4, exitSpeedDeltaKph: -3 },
];
const summary = summarise(
  [
    { lap: 1, timeS: 101, valid: true, corners: corners(0.6) },
    { lap: 2, timeS: 100, valid: true, corners: corners(0.4) },
  ],
  { track: 'Monza', position: 3, carCount: 8, driver: ['brakes early in slow corners (about 20 m)'] },
);

describe('debrief coach', () => {
  it('the browser summary passes the API schema', () => {
    expect(DebriefSummarySchema.safeParse(summary).success).toBe(true);
  });

  it('uses the model report, keeping only real corners in focus', async () => {
    const m = mockModel({ debriefCoach: { headline: 'Brake later into Turn 4', paragraphs: ['P3 and a 1:40.000 best.', 'Turn 4 costs half a second: brake 20 m later.'], focus: ['Turn 4', 'Turn 9'] } });
    const r = await writeDebrief(m, summary);
    expect(r.source).toBe('mock:test');
    expect(r.report.focus).toEqual(['Turn 4']);
  });

  it('falls back to the rules when the model invents a corner, fails or there are no keys', async () => {
    const invented = mockModel({ debriefCoach: { headline: 'x', paragraphs: ['Turn 12 is the problem.'], focus: [] } });
    expect((await writeDebrief(invented, summary)).source).toBe('rules');
    expect((await writeDebrief(mockModel({ debriefCoach: new Error('quota') }), summary)).source).toBe('rules');
    const none = await writeDebrief(NO_MODELS, summary);
    expect(none.report.headline).toBe('Turn 4 is where the lap time is');
  });
});
