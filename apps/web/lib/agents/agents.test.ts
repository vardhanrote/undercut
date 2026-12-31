import { describe, expect, it } from 'vitest';
import { computeFeatures } from '@/lib/tactical/features';
import type { TacticalEvent, TacticalEventType } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import { engineerSpeak } from './engineer/node';
import { raceFacts, route } from './engineer/tools';
import { buildPitCrew } from './graph';
import type { CrewStateType } from './state';
import { strategistNode } from './strategist/node';
import { nearbyRivals, simulateStrategy, strategistFallback, strategistInput } from './strategist/tools';
import { NO_MODELS, mockModel } from './testing/mockModel';
import { energyPlan, tyreForecast } from './tyreEnergy/tools';

function view(over: Partial<TacticalView> = {}): TacticalView {
  return {
    trackId: 'monza',
    trackName: 'Monza',
    lap: 5,
    totalLaps: 10,
    position: 5,
    carCount: 8,
    raceTimeS: 500,
    tyre: { compound: 'medium', wear: 0.95, laps: 8, wearPerLap: 0.12, cliff: 0.75 },
    energy: { store: 0.5, mode: 'balanced' },
    ahead: { code: 'VAR', gapS: 2.1, closingSPerLap: 0.1, compound: 'soft', tyreLaps: 2 },
    behind: { code: 'OKO', gapS: 3.4, closingSPerLap: 0, compound: 'hard', tyreLaps: 4 },
    lastLapS: 99.5,
    bestLapS: 97.9,
    baseLapS: 97.5,
    pitLossS: 25,
    wearScale: 4,
    lapLengthM: 5762,
    stops: 0,
    inPit: false,
    boxRequested: null,
    trackLimitStrikes: 0,
    field: [
      { code: 'VAR', position: 4, compound: 'soft', tyreLaps: 2, stops: 1, inPit: false, gapToPlayerS: -2.1 },
      { code: 'YOU', position: 5, compound: 'medium', tyreLaps: 8, stops: 0, inPit: false, gapToPlayerS: 0 },
      { code: 'OKO', position: 6, compound: 'hard', tyreLaps: 4, stops: 0, inPit: false, gapToPlayerS: 3.4 },
      { code: 'FER', position: 1, compound: 'hard', tyreLaps: 8, stops: 0, inPit: false, gapToPlayerS: -14 },
    ],
    ...over,
  };
}
const ev = (type: TacticalEventType, priority: TacticalEvent['priority'] = 'normal', detail: TacticalEvent['detail'] = {}): TacticalEvent => ({
  type,
  priority,
  key: `${type}-1`,
  at: 500,
  detail,
});
function state(v: TacticalView, e: TacticalEvent, over: Partial<CrewStateType> = {}): CrewStateType {
  return { event: e, view: v, features: computeFeatures(v), consult: [], reports: {}, thoughts: [], radio: null, ...over };
}

describe('agent tools', () => {
  it('simulate_strategy returns the best plans first with deltas', () => {
    const opts = simulateStrategy(view());
    expect(opts[0]!.deltaS).toBe(0);
    expect(opts[0]!.stops[0]!.afterLap).toBe(1); // dead tyre: box now
    for (let i = 1; i < opts.length; i++) expect(opts[i]!.deltaS).toBeGreaterThanOrEqual(opts[i - 1]!.deltaS);
  });

  it('nearby rivals are the cars within 6 s, not the player or the leader', () => {
    expect(nearbyRivals(view()).map((r) => r.code)).toEqual(['VAR', 'OKO']);
  });

  it('energy plan: harvest when flat, deploy in a fight, balanced otherwise', () => {
    expect(energyPlan(view({ energy: { store: 0.1, mode: 'deploy' } })).mode).toBe('harvest');
    expect(energyPlan(view({ ahead: { code: 'VAR', gapS: 0.6, closingSPerLap: 0.2, compound: 'soft', tyreLaps: 2 } })).mode).toBe('deploy');
    expect(energyPlan(view()).mode).toBe('balanced');
  });

  it('tyre forecast classifies the set', () => {
    expect(tyreForecast(view()).state).toBe('cliff');
    expect(tyreForecast(view({ tyre: { compound: 'hard', wear: 0.05, laps: 1, wearPerLap: 0.07, cliff: 0.8 } })).state).toBe('fresh');
  });

  it('race facts say plainly who is ahead and behind, and tyre age versus tyre life', () => {
    const v = view();
    const facts = raceFacts(v, computeFeatures(v)).join(' | ');
    if (v.ahead) expect(facts).toContain(`Car ahead: ${v.ahead.code}`);
    if (v.behind) expect(facts).toContain(`Car behind: ${v.behind.code}`);
    expect(facts).toMatch(/laps old/);
    expect(facts).toMatch(/laps? (left )?(before|to) the cliff|past the cliff/);
    expect(facts).not.toMatch(/\d\.\d{2,}/); // figures rounded to one decimal
  });

  it('route: strategy events go to the strategist, battles to tyres/energy and the rival analyst, contact to nobody', () => {
    const v = view();
    const f = computeFeatures(v);
    expect(route(ev('boxNow', 'urgent'), v, f)).toEqual(['strategist']);
    expect(route(ev('gapBehind'), v, f)).toEqual(['tyreEnergy', 'rivalAnalyst']);
    expect(route(ev('pitWindow'), v, f)).toEqual(['strategist', 'rivalAnalyst']);
    expect(route(ev('contact', 'urgent'), v, f)).toEqual([]);
    expect(route(ev('rivalPitted', 'normal', { code: 'VAR', compound: 'hard' }), v, f)).toEqual(['strategist', 'rivalAnalyst']);
    expect(route(ev('rivalPitted', 'normal', { code: 'FER', compound: 'hard' }), v, f)).toEqual(['rivalAnalyst']);
    expect(route(ev('pitWindow'), view({ lap: 10 }), computeFeatures(view({ lap: 10 })))).toEqual([]);
  });

  it('strategist fallback follows the model and never boxes on the last lap', () => {
    expect(strategistFallback(strategistInput(view(), 'boxNow')).call).toBe('box_this_lap');
    expect(strategistFallback(strategistInput(view({ lap: 10 }), 'boxNow')).call).toBe('stay_out');
  });
});

const BOX_HARD = { call: 'box_this_lap', compound: 'hard', boxInLaps: 1, confidence: 0.9, reason: '0.95 wear, 6 laps left: hards to the end.' };

describe('strategist node', () => {
  it('uses the model when it answers in time', async () => {
    const out = await strategistNode(mockModel({ strategist: BOX_HARD }))(state(view(), ev('boxNow', 'urgent')));
    expect(out.reports?.strategist?.compound).toBe('hard');
    expect(out.thoughts?.[0]?.source).toBe('mock:test');
  });

  it('falls back to the strategy model on a timeout', async () => {
    const out = await strategistNode(mockModel({ strategist: { delayMs: 99_999, value: BOX_HARD } }))(state(view(), ev('boxNow', 'urgent')));
    expect(out.reports?.strategist?.call).toBe('box_this_lap');
    expect(out.thoughts?.[0]?.source).toBe('rules');
  });

  it('falls back on malformed output', async () => {
    const out = await strategistNode(mockModel({ strategist: { call: 'maybe', confidence: 3 } }))(state(view(), ev('pitWindow')));
    expect(out.thoughts?.[0]?.source).toBe('rules');
  });

  it('overrules a model that boxes on the last lap', async () => {
    const out = await strategistNode(mockModel({ strategist: BOX_HARD }))(state(view({ lap: 10 }), ev('lap', 'info')));
    expect(out.reports?.strategist?.call).toBe('stay_out');
  });
});

describe('engineer node', () => {
  const boxReports = { strategist: BOX_HARD as never };

  it('speaks the model line when it is short and keeps the box call', async () => {
    const m = mockModel({ engineer: { say: true, text: 'Box, box. Hards this lap, P5 after the stop.', priority: 'urgent' } });
    const out = await engineerSpeak(m)(state(view(), ev('boxNow', 'urgent'), { reports: boxReports }));
    expect(out.radio?.text).toBe('Box, box. Hards this lap, P5 after the stop.');
    expect(out.radio?.box).toBe('hard');
    expect(out.radio?.source).toBe('agent');
  });

  it('rejects a model line that drops the box call, and uses the rule line', async () => {
    const m = mockModel({ engineer: { say: true, text: 'Tyres are tired, keep pushing.', priority: 'normal' } });
    const out = await engineerSpeak(m)(state(view(), ev('boxNow', 'urgent'), { reports: boxReports }));
    expect(out.radio?.text).toMatch(/^Box, box/);
    expect(out.radio?.source).toBe('basic');
  });

  it('rejects a rambling line', async () => {
    const long = 'So the situation is that we think it might be a good idea to consider perhaps changing strategy at some point soon maybe';
    const out = await engineerSpeak(mockModel({ engineer: { say: true, text: long, priority: 'info' } }))(state(view(), ev('lap', 'info', { lap: 5 })));
    expect(out.radio?.source).toBe('basic');
  });

  it('rejects a line that is a dump of figures', async () => {
    const dump = '1, 10, 7, 6.1, Deploy energy, maintain attack.';
    const out = await engineerSpeak(mockModel({ engineer: { say: true, text: dump, priority: 'normal' } }))(state(view(), ev('lap', 'info', { lap: 5 })));
    expect(out.radio?.text).not.toBe(dump);
    expect(out.radio?.source).toBe('basic');
  });

  it('can decide to say nothing', async () => {
    const out = await engineerSpeak(mockModel({ engineer: { say: false, text: '', priority: 'info' } }))(state(view(), ev('lap', 'info', { lap: 5 })));
    expect(out.radio).toBeNull();
  });

  it('keeps the event priority even when the model raises it', async () => {
    const out = await engineerSpeak(mockModel({ engineer: { say: true, text: 'P5, VAR 2.1 ahead.', priority: 'urgent' } }))(state(view(), ev('lap', 'info', { lap: 5 })));
    expect(out.radio?.priority).toBe('info');
  });

  it('never lowers the priority of an urgent event', async () => {
    const out = await engineerSpeak(mockModel({ engineer: { say: true, text: 'Contact with VAR, check the wing.', priority: 'info' } }))(
      state(view(), ev('contact', 'urgent', { with: 'VAR' })),
    );
    expect(out.radio?.priority).toBe('urgent');
  });
});

describe('pit crew graph', () => {
  it('a box event runs the strategist then the engineer, and returns a box call', async () => {
    const m = mockModel({ strategist: BOX_HARD, engineer: { say: true, text: 'Box, box. Hards this lap.', priority: 'urgent' } });
    const out = await buildPitCrew(m).invoke({ event: ev('boxNow', 'urgent', { compound: 'hard' }), view: view() });
    expect(out.radio?.box).toBe('hard');
    expect(out.thoughts.map((t) => t.agent)).toEqual(['engineer', 'strategist', 'engineer']);
    expect(m.calls.map((c) => c.runName)).toEqual(['strategist', 'engineer']);
  });

  it('consults both specialists in parallel on a lap with the pit window open', async () => {
    const m = mockModel({
      strategist: BOX_HARD,
      tyreEnergy: { tyre: 'cliff', lapsToCliff: 0, energyMode: 'balanced', advice: 'Past the cliff, 5% life.' },
      engineer: { say: true, text: 'Box, box. Hards.', priority: 'urgent' },
    });
    const out = await buildPitCrew(m).invoke({ event: ev('lap', 'info', { lap: 5 }), view: view() });
    expect(Object.keys(out.reports).sort()).toEqual(['strategist', 'tyreEnergy']);
    expect(out.thoughts.filter((t) => t.agent === 'engineer')).toHaveLength(2); // route once, speak once
  });

  it('with no model keys, the basic engineer still talks', async () => {
    const out = await buildPitCrew(NO_MODELS).invoke({ event: ev('gapBehind', 'normal', { code: 'OKO', gap: 0.7 }), view: view() });
    expect(out.radio?.source).toBe('basic');
    expect(out.radio?.text).toContain('OKO');
    expect(out.reports.rivalAnalyst).toBeDefined(); // the rule-based rival model still ran
  });
});
