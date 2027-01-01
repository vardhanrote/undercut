# UNDERCUT: Autonomous Race Intelligence

Drive an original single-seater with your keyboard on circuits rebuilt from real F1 data, while a team of AI agents runs your pit wall: strategy, tyres and energy, rival prediction, coaching and stewarding, on team radio you can talk back to. The agents can see the race only through in-browser computer vision, like a real team that can't read the other cars' data.

**Play it:** https://undercut-henna-five.vercel.app · **Watch the film:** [76 s, Bahrain at night](https://github.com/vardhanrote/undercut/releases/download/v1.0/undercut-bahrain-night.mp4) · **How it works:** [/engineering](https://undercut-henna-five.vercel.app/engineering) · **Write-up:** [/blog](https://undercut-henna-five.vercel.app/blog)

Everything runs on free tiers. No sign-in.

## What's in it

- **Two circuits** (Monza, Bahrain) rebuilt from OpenF1 position data, elevation included, in day, golden hour and night. Seven AI rivals, tyre wear and compounds, a battery with energy modes, pit stops, DRS, track limits and contact.
- **An AI pit crew** (LangGraph.js): a Race Engineer routes each race event to the specialists it needs (Strategist, Tyres & Energy, Rival Analyst, Driving Coach) and speaks through a Radio Gate that ranks and de-duplicates messages. Hold T and ask it things.
- **Sensor mode:** two cameras on the car feed YOLO11n models (cars, track surface) running in a Web Worker; the crew gets gaps and rivals from the boxes, never the simulator's truth. The vision panel (V) scores sensor against truth live.
- **Debrief:** AI Director highlights replayed with broadcast cameras, a coaching report, the **Steward** ruling on your incidents from our own sporting code (RAG), and the **What-If Engine** re-racing from any lap with a different call.
- **Garage:** tell the Setup Engineer what the car is doing; it runs experiments in the headless simulator and keeps only changes bigger than the noise (Welch t-test).
- **Broadcast Lab:** drop in a clip and the race's car detector and tracker run on it, entirely in your browser.

## Numbers

| What | Result |
| --- | --- |
| Engineer radio eval (15 situations, checked in code) | 45/45 |
| Steward eval (11 incidents: verdict, who, which article) | 33/33, every ruling by a model |
| Rival pit prediction (8 headless races) | 88.6% within ±1 lap |
| Garage (held-out seeds) | 1.06 ± 0.50 s a lap faster |
| Driving Coach / Rival Analyst evals | 18/18 each |
| car-det (synthetic test frames) | mAP@50 0.77; 74% recall, 86% precision live |
| Low preset on a 2015 laptop (i3-5005U, HD 5500), 1366 × 768 | 8.6 ms median frame work, 130 to 300 draw calls |

Details and dates: [docs/PLAN.md §4](docs/PLAN.md), [MODELS.md](MODELS.md). The evals without models run in CI on every push to main; the agent evals with live models run weekly.

**Known limits, said plainly:** track width is approximated (the data has the racing line, not the track edges); car-det has only ever seen frames rendered by the game, so on real broadcast footage it will miss cars; semantic search over the sporting code finds the deciding article 77% of the time against 80% for keyword search, so the Steward always adds the rules' own articles.

## How it's built

Four speeds, kept apart so a model call can never stall a frame:

| Layer | Rate | Where | What |
| --- | --- | --- | --- |
| Reflex | 120 Hz | Browser | `packages/sim`: pure, deterministic physics (seeded RNG, fixed step). Same inputs, same race, bit for bit. |
| Perception | 5–10 Hz | Web Worker | ONNX Runtime (WASM, threads when cross-origin isolated), Kalman tracker |
| Tactical | 2 Hz | Browser | `lib/tactical`: rules that decide when the crew is worth waking, and speak for it when models are out of quota |
| Strategic | on events | Server | `lib/agents`: LangGraph nodes, Zod schemas on every edge, Groq for radio and Gemini for reasoning, timeouts and rule-based fallbacks |

The determinism pays for itself three times: evals replay exact scenarios, the What-If Engine re-races a snapshot with one decision changed, and the showcase film is re-rendered frame by frame at high quality on a laptop that can't play it live (`/dev/render`, dev only).

## Run it locally

Requires Node 22+ and pnpm (`corepack enable`).

```powershell
pnpm install
pnpm dev
```

Open http://localhost:3000. Arrow keys or WASD to drive, Space for DRS, Q for the energy mode, hold E for overtake, B to box (again to pick the tyre), C for cameras, P for the pit wall, V for the vision panel, hold T to talk, M for sound, R to reset the car.

Model keys are optional: without them the crew runs as the rule-based "basic engineer". To use models, copy the names in `.env.example` into `apps/web/.env.local` and fill in free keys from Groq and Google AI Studio (or `vercel env pull apps/web/.env.local` if you have the Vercel project).

```powershell
pnpm turbo run typecheck test:unit
pnpm --filter @undercut/evals run eval -- --suite steward
```

## Repository

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js 16 app: game (React Three Fiber), HUD, debrief, garage, lab, engineering page, API routes for the agents |
| `packages/sim` | The deterministic vehicle and race simulation |
| `packages/car` | The car: Blender build script, GLB loading, liveries, levels of detail |
| `packages/trackside` | The venue, built procedurally from track data: surfaces, barriers, stands, crowd, trees, sky |
| `packages/data` | Circuit JSON (centreline, elevation, corners, sectors, DRS), teams, the sporting code |
| `packages/evals` | Agent eval scenarios and runners |
| `tools/data-py` | Builds circuit JSON from OpenF1 and MultiViewer |
| `tools/vision-py` | Vision training (synthetic frames from the game, trained on Kaggle) |

## Data and credits

Circuit geometry, elevation and reference laps come from [OpenF1](https://openf1.org) (free, unofficial F1 timing data). Corner numbers, marshal posts and pit-lane loss come from the free MultiViewer circuit API. Third-party assets and their licences are listed in [ASSETS.md](ASSETS.md). UNDERCUT is an unofficial fan project, not affiliated with Formula 1, the FIA or any team. All in-game names, cars and liveries are original.

## Licence

AGPL-3.0-or-later.
