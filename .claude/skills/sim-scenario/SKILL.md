---
name: sim-scenario
description: Use when writing a deterministic Undercut race scenario for agent evals, regression tests or demos (e.g. "undercut threat on lap 6", "tyre cliff with rival closing", "track-limits warning").
---

# Writing a race scenario

A scenario is a JSON/TS file in `packages/evals/scenarios/<suite>/<name>.ts` exporting:

```ts
export default defineScenario({
  id: 'strategy/undercut-threat-monza',
  track: 'monza-2025',
  seed: 4121,                     // fixed: same seed => same race
  startState: { lap: 6, player: { compound: 'M', tyreAgeLaps: 6, position: 3 }, /* rivals... */ },
  scriptedEvents: [{ atLap: 6.4, type: 'rivalPits', car: 2 }],
  mode: 'sensor',                 // or 'oracle'; run both for agreement metrics
  expect: {
    agent: 'strategist',
    decision: { action: 'pit', withinLaps: 1 },   // checked programmatically
    radioRubric: ['mentions rival pitted', 'gives a clear box/stay call'],  // LLM-judge
  },
});
```

## Rules
- Determinism: verify by running twice with `pnpm --filter @undercut/evals run replay -- <id>` and diffing the state hash.
- Prefer programmatic `expect.decision` checks; use `radioRubric` only for wording quality.
- Every scenario states WHY the expected answer is right in a comment (pit loss, tyre delta, gap math).
- Add a sensor-mode and oracle-mode variant when perception matters.
