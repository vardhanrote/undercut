/**
 * Eval results shown on /engineering, copied from the runs recorded in docs/PLAN.md §4 (each
 * suite writes its JSON to packages/evals/results/). Update both together.
 */
export interface EvalResult {
  name: string;
  what: string;
  score: string;
  detail: string;
  date: string;
  /** Runs in CI: on every push to main (no models) or weekly (live models). */
  ci: 'push' | 'weekly' | 'manual';
  command: string;
}

export const EVALS: EvalResult[] = [
  {
    name: 'Engineer radio',
    what: '15 race situations through the whole pit crew; every line checked in code: box calls, ahead vs behind, driver codes, invented numbers, length.',
    score: '100%',
    detail: '45 of 45 lines',
    date: '31 Dec 2026',
    ci: 'weekly',
    command: 'pnpm --filter @undercut/evals run eval -- --suite engineer',
  },
  {
    name: 'Steward',
    what: '11 incidents (rear-ends, lunges, moving across, unsafe rejoins, track limits): verdict, who is penalised, and the article cited.',
    score: '100%',
    detail: '22 of 22 rulings, all by a model; search finds the deciding article 77% of the time by meaning, 80% by keywords, so the rules\u2019 articles are always added',
    date: '31 Dec 2026',
    ci: 'weekly',
    command: 'pnpm --filter @undercut/evals run eval -- --suite steward',
  },
  {
    name: 'Rival pit prediction',
    what: 'At the start of every lap of 8 headless races, predict each rival\u2019s next stop from public timing data only, then compare with when it really stopped.',
    score: '88.6%',
    detail: 'within \u00b11 lap; 83.4% when the stop is 0 to 2 laps away; no false stops',
    date: '31 Dec 2026',
    ci: 'push',
    command: 'pnpm --filter @undercut/evals run rival-accuracy',
  },
  {
    name: 'Garage',
    what: '6 handling complaints on 2 tracks; the final setup re-run against the base setup on 6 seeds the tuning never saw.',
    score: '1.06 s',
    detail: 'a lap faster (\u00b1 0.50 s across sessions; worst 0.49 s)',
    date: '31 Dec 2026',
    ci: 'push',
    command: 'pnpm --filter @undercut/evals run garage',
  },
  {
    name: 'Driving coach',
    what: '6 laps with a known mistake (braking early, running deep, slow apex, slow exit, a clean lap, two corners): corner, fix and amount.',
    score: '100%',
    detail: '18 of 18 tips',
    date: '31 Dec 2026',
    ci: 'weekly',
    command: 'pnpm --filter @undercut/evals run eval -- --suite coach',
  },
  {
    name: 'Rival analyst',
    what: '6 situations (undercut threat, overcut chance, fresh tyres, far rival, last lap, pace drop).',
    score: '100%',
    detail: '18 of 18',
    date: '31 Dec 2026',
    ci: 'weekly',
    command: 'pnpm --filter @undercut/evals run eval -- --suite rival',
  },
  {
    name: 'Car detector',
    what: 'car-det (YOLO11n) on 4,000 frames rendered by the game; the browser bench runs it live in the race.',
    score: '0.77',
    detail: 'mAP@50 on synthetic test frames; 74% recall, 86% precision in the live race; 6.9 Hz on a 2015 i3 laptop',
    date: '31 Dec 2026',
    ci: 'manual',
    command: 'see MODELS.md',
  },
];
