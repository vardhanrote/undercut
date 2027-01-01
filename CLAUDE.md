# UNDERCUT (Autonomous Race Intelligence): project instructions for Claude

UNDERCUT is a hosted web app. Visitors drive an original F1-style car with the keyboard on circuits rebuilt from real F1 track data (layout plus elevation), with broadcast-quality visuals, while a LangGraph.js team of AI agents runs their pit wall: strategy, tyres/energy, rival prediction, coaching, and voice radio. Agents see the race through in-browser computer vision ("sensor mode"). Full design: `PLAN.md` (visuals: §3). Racing terms: `CONTEXT.md`.

## Design rules (visual quality is a core feature)
- Use the design tokens in `apps/web/styles/tokens.css` (Racing Red `#E8002D`, Carbon, Asphalt, sector purple/green/yellow, tyre compound colours). Never hard-code colours.
- Fonts: Titillium Web (headlines), Barlow Condensed (timing/labels), JetBrains Mono with tabular digits (numbers). Nothing else.
- **Nothing static:** every screen has live, data-driven motion. Use the shared motion tokens (about 250 ms broadcast wipes, 12° speed-cut transitions) and respect `prefers-reduced-motion`.
- **Real F1 feel, original assets:** no F1/FIA/team logos, no official F1 font, no real team names, liveries, sponsors or driver names, and nothing copied from the official F1 games or the F1 TV graphics. Every third-party asset (CC0/CC-BY) goes in `ASSETS.md` with its source and licence. Ask the owner before downloading any asset.
- 3D: change the car through `packages/car` and the venue through `packages/trackside` (procedural from track JSON). Keep triangle budgets (player car ≈30k, rivals ≈8k, distant ≈2k) and use KTX2 textures.
- Every visual change must hold 60 fps on the **Low** preset on the owner's laptop and look right on **High**. Use the `frontend-design` skill for new UI.

## Commands
- Install: `pnpm install`
- Dev server: `pnpm dev` (http://localhost:3000)
- Typecheck changed code: `pnpm turbo run typecheck --affected`
- Unit tests: `pnpm turbo run test:unit --affected` (single package: `pnpm --filter @undercut/sim test:unit`)
- E2E: `pnpm --filter web test:e2e` (Playwright)
- Agent evals (real LLM calls, uses quota): `pnpm --filter @undercut/evals run eval -- --suite strategy`
- Python data scripts: `cd tools/data-py && python -m uv run python import_track.py --year 2025 --circuit Monza --id monza --name "Autodromo Nazionale Monza" --country Italy --width 13 --time-of-day day` (set `UV_PYTHON_INSTALL_DIR=C:/Users/ADMIN/.uv/python` and `UV_PROJECT_ENVIRONMENT=C:/Users/ADMIN/.uv/venvs/undercut-data` first: short paths avoid the Windows 260-character path limit)

## Architecture rules (do not break)
1. **`packages/sim` is pure and deterministic.** No DOM, no `Date.now()`, no `Math.random()`. Use the seeded RNG and a fixed 1/120 s timestep. Same seed + same inputs = same race, bit for bit. Browser, headless runner and evals all rely on this.
2. **Four speeds, kept separate:** reflex (sim, 60 Hz) → perception (vision worker, 5–10 Hz) → tactical (`lib/tactical`, pure TS, no LLM) → strategic (LangGraph, server only). Never call an LLM from the per-frame path.
3. **Agents only see what they're allowed to.** In sensor mode, agent inputs come from perception output, never from the sim's true state about rivals. The oracle state is for evals and the sensor/oracle comparison only.
4. **Every agent edge uses a Zod schema.** Structured output in, structured output out. Radio text is the only free text, and it goes through the Radio Gate.
5. **LLM keys stay on the server.** The browser never imports `lib/agents/**`. A visitor's own key (if given) lives only in sessionStorage and is sent per request.
6. **Every LLM call has a fallback:** timeout (radio 2 s, strategy 8 s) → canned line or rule-based result. Quota exhausted → "basic engineer" mode.
7. **Free tiers only.** Don't add paid services or SDKs. Ask before adding any new external service.

## Conventions
- TypeScript strict; no `any` without a comment explaining why. ESM everywhere.
- Agent code: `apps/web/lib/agents/<agent>/{node.ts,prompt.ts,schema.ts,tools.ts}` plus scenarios in `packages/evals/scenarios/<agent>/`. Use the `add-agent` skill.
- Prompts are versioned constants; changing one means running that agent's eval suite.
- Units: SI inside the sim (m, s, kg, rad). Convert only in the UI.
- In-game names are fictional: no F1/FIA/team logos or trademarks inside the game.
- Vision models: `apps/web/public/models/`, listed in `MODELS.md` with dataset, licence, mAP and fps. Never edit `.onnx` by hand: retrain with the `train-vision` skill.

## Testing and verification
- TDD for `packages/sim`, `lib/tactical`, the Radio Gate and agent tools. Agent nodes are tested with a mock LLM (`lib/agents/testing/mockModel.ts`).
- Before saying a UI change works: run the dev server, open it in the built-in browser, drive at least one lap, check the console for errors.
- Performance target is the owner's laptop (Intel HD 5500, i3-5005U): 60 fps render on the "low" preset, ≥ 5 Hz perception. Don't merge changes that regress frame time: open `/drive/<track>?perf` on Low and read `window.__undercutPerf()` (keep the window in view; a hidden window throttles frames).

## Environment
- Windows 11, PowerShell. Python via `uv` pinned to 3.12 (system Python 3.14 is too new for some ML libraries).
- Keep the repo at a short path (`C:\Users\ADMIN\Projects\undercut`): deep paths break turbo and Python packages on Windows.
- Track data comes from **OpenF1** (laps, car location x/y/z, car telemetry) and **MultiViewer** (corners, marshal posts, pit loss). FastF1 cannot be used: its upstream, livetiming.formula1.com, returns 401.
- Vision training runs on Kaggle/Colab, never locally (no NVIDIA GPU).
- Secrets: `.env.local` (git-ignored, protected by a hook). Template: `.env.example`. Use `vercel env pull` to sync.

## Git and deploys
- Branch per milestone task; small commits. Never force-push.
- Preview deploys are fine. **Production deploys (`vercel --prod`) only when the owner says so.**
