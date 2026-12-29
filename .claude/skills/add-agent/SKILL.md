---
name: add-agent
description: Use when adding or significantly changing an Undercut pit-crew agent (a LangGraph.js node such as Strategist, Rival Analyst, Coach, Steward, or a Garage agent) — covers schema, prompt, tools, routing, fallback, radio priority and eval scenarios.
---

# Adding an Undercut agent

## Checklist (create a task per item)
1. **Define the contract first** in `apps/web/lib/agents/<agent>/schema.ts`: Zod input (the slice of race state it may see; in sensor mode, rival info comes ONLY from perception) and Zod output (structured result plus optional `radio?: { text, priority: 'urgent'|'normal'|'info' }`).
2. **Tools** in `tools.ts`: pure, typed functions. Anything that simulates calls `@undercut/sim-headless` with explicit seeds. Unit-test each tool (TDD).
3. **Prompt** in `prompt.ts` as a versioned constant (`export const PROMPT_V1 = ...`). Keep it short: role, what it may see, what it must output, radio style (≤ 15 words, lead with what matters, at most two numbers; example lines use placeholder codes, never real ones: models copy them).
4. **Node** in `node.ts`: model chosen per job (Groq fast model for radio-path agents, Gemini for deep reasoning), `withStructuredOutput(schema)`, timeout + fallback returning a rule-based result.
5. **Routing**: register it with the Race Engineer supervisor (route conditions) or the Garage graph. Update the graph diagram in `PLAN.md` §2.3/2.4.
6. **Radio Gate**: if it can speak, set its default priority and de-dup key.
7. **Tests**: node test with `mockModel` (happy path, timeout → fallback, malformed output → fallback).
8. **Evals**: ≥ 5 scenarios in `packages/evals/scenarios/<agent>/` (use the `sim-scenario` skill) with expected decisions; run `pnpm --filter @undercut/evals run eval -- --suite <agent>` and record the score in the PR.
9. **Trace**: confirm the node shows up named in Langfuse.

## Red flags
- Agent reads `sim.state.cars[i]` for a rival in sensor mode → contract violation.
- Free-text output parsed with regex → use the schema.
- No fallback path → the radio goes silent when quotas run out.
