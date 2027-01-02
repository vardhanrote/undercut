# UNDERCUT: Autonomous Race Intelligence

*A broadcast-quality racing experience in the browser, run by a team of AI agents.*

> **Status: PLAN ONLY. Nothing gets built until you approve.**
> Drafted 2026-12-24.

---

## 0. Your machine and what it changes

| Part | What you have | What it means |
|---|---|---|
| GPU | Intel HD Graphics 5500 (integrated, about 1 GB shared memory), **no NVIDIA GPU** | No local model training and no local LLMs. Vision models get trained on **free cloud GPUs (Kaggle / Google Colab)**. |
| CPU | Intel Core i3-5005U, 2 cores / 4 threads (2015) | Slow builds. Keep the monorepo lean and only rebuild what changed. |
| RAM | 12 GB | Fine for development. Too little for local models like Ollama. |
| Tools | Node 26, Python 3.14, git. pnpm is missing. | Install pnpm with corepack. Use `uv` to pin **Python 3.12** for FastF1 and Ultralytics (3.14 support may lag). |

**This weakness becomes a strength:** your laptop is a typical low-end visitor device. If the live demo runs smoothly on it, it runs for almost everyone. "Runs at 60 fps with live vision on a 2015 i3 with integrated graphics" is a good line for your resume.

---

## 1. The final project

**Undercut** is a hosted web app. Anyone opens the link, drives an original racing car around a **circuit rebuilt from real F1 track data**, using only the **keyboard**, while a **team of AI agents works their pit wall**:

- They **watch** the race with computer vision that runs in the visitor's browser.
- They **talk** to the driver over two-way voice radio.
- They **plan strategy** while modelling what rival teams will do.
- Between sessions, they **tune the car on their own** by running their own test experiments.

### What a visitor does
1. **Land** on the page and pick a circuit (rebuilt from FastF1 position data) and a mode.
2. **Drive** a 10-lap race against 7 AI rivals with tyre wear, fuel, and 2026-style energy rules (harvest / deploy / overtake boost).
3. **Hear the radio**, e.g. *"Gap behind 0.7, he's quicker through 9 and 10. Harvest on the back straight, full deploy out of the hairpin. Box this lap, box."*
4. **Talk back** with push-to-talk on the **T** key (hold and speak; tap for a question menu): *"What's the gap to P2?"* / *"Can we go to the end on these tyres?"*
5. **Watch the live pit-wall panel**: what each agent is thinking, the vision overlay, strategy predictions.
6. **Debrief**: a corner-by-corner coaching replay, "what if you'd pitted on lap 4" re-runs, and a steward agent ruling on any contact.
7. **Garage**: describe a handling problem and watch the Setup Engineer agent run experiments and find a faster setup.
8. **Broadcast Lab** (bonus): upload a short real F1 clip and the same vision models detect and track cars in it.

### Which earlier ideas feed in

| Feature | From idea |
|---|---|
| Live AI pit crew and radio | Virtual Pit Crew (#1), Personal Race Engineer (#7) |
| Garage / autonomous setup tuning | Autonomous Setup Engineer (#2) |
| Rival Analyst predicting AI rivals' pit calls | Shadow Pit Wall |
| 2026 energy management and attack plans | Energy Ghost, Overtake Planner (#5) |
| Corner-by-corner coaching with annotated replay | Onboard Lap Coach (#3) |
| "What if" strategy re-simulation | What-If Engine (#6) |
| Steward ruling on contact and track limits | AI Stewards' Room |
| Broadcast Lab on real footage | Broadcast Race Intelligence (#4) |

### Rules for the game itself
- It should **look and feel like real F1**: real circuit layouts and elevation, modern open-wheel cars with a halo and DRS, broadcast-style graphics. **Every asset is our own work.** See §3.1 for the exact line.
- Circuits come from **real track geometry** (public data). Rivals are **fictional teams** with original liveries. No F1 or team logos and no trademarks inside the game.
- Broadcast Lab only processes clips the **visitor uploads**, entirely in their browser. **We host no copyrighted footage.**

---

## 2. System design

### 2.1 High-level architecture

```mermaid
flowchart LR
  subgraph Browser["Visitor's browser"]
    SIM["Sim core (TypeScript)\nfixed-step deterministic physics"]
    R3D["Three.js renderer\nF1-style cars + procedural trackside\nquality presets, keyboard input"]
    CV["Vision worker\nONNX Runtime Web (WASM)\ncar detection + track segmentation"]
    TAC["Tactical layer (no LLM)\nfeatures, triggers, radio budget"]
    UI["Pit-wall UI (Next.js)\nlive agent thoughts, overlays"]
    VOICE["Voice: Web Speech API\nTTS + push-to-talk"]
    SIM --> R3D --> CV --> TAC
    SIM -- "oracle state (for evals only)" --> TAC
    TAC --> UI
    VOICE <--> UI
  end

  subgraph Vercel["Vercel (Hobby, free)"]
    API["Next.js route handlers\n/api/radio  /api/garage  /api/debrief"]
    LG["LangGraph.js agent graphs"]
    HS["Headless sim runner\n(same sim core, no rendering)"]
    API --> LG --> HS
  end

  subgraph Free["Free services"]
    LLM["LLMs: Gemini free tier (reasoning)\nGroq free tier (fast radio)"]
    PG["Neon Postgres\ncheckpoints, driver profiles, experiment log"]
    RD["Upstash Redis\nrate limits, cache"]
    LF["Langfuse cloud\nagent traces"]
  end

  TAC -- "events (SSE back)" --> API
  LG --> LLM
  LG --> PG
  API --> RD
  LG --> LF

  subgraph Offline["Offline data and training"]
    FF["FastF1 / OpenF1 / Jolpica\nPython scripts"]
    KG["Kaggle / Colab free GPU\nYOLO training -> ONNX export"]
  end
  FF -- "tracks, tyre curves, pit loss JSON" --> SIM
  SIM -- "auto-labelled synthetic frames" --> KG
  KG -- "model .onnx" --> CV
```

### 2.2 Three speeds of control

Agents built on LLMs are too slow to steer a car, so the system works at three speeds. Getting this split right is the core agent-design skill this project shows off.

| Layer | Speed | Where | What it does | LLM? |
|---|---|---|---|---|
| **Reflex** | 60 Hz | Browser | Physics, rendering, rivals' driving, input | No |
| **Perception** | 5 to 10 Hz | Browser, Web Worker | Vision detection → tracking → gaps / closing speed / track-limit events | No (vision models) |
| **Tactical** | 2 Hz | Browser | Calculated values (tyre-cliff forecast, energy state, pit window), **event triggers**, radio priority queue | No |
| **Strategic** | When an event fires (about 1 to 4 times per lap) | Server | Agents reason, plan, talk, remember | **Yes** |

**Events** that wake the agents: lap completed, gap crosses a threshold, a rival pits, tyre cliff predicted within 2 laps, pit window opens, track-limit warning, contact, energy store critical, **the driver presses push-to-talk**.

### 2.3 The live pit crew (LangGraph.js)

As built in Weeks 5 and 7. The supervisor's routing is **code, not an LLM**: the tactical event decides which specialists to ask (fast, free, testable), and they run **in parallel** (LangGraph `Send`). The Rival Analyst and the Driving Coach joined in Week 7, and the driver can now talk to the crew (hold T and speak, or tap T and press 1 to 4).

```mermaid
flowchart TD
  TL["Tactical layer (browser, 2 Hz)\nTriggerEngine -> event\n(incl. driver questions)"] -->|"POST /api/radio\n(budget check)"| RR["engineerRoute\n(code: event -> specialists)"]
  RR -->|"Send, in parallel"| ST["Strategist\nGemini, 8 s (3 s urgent)"]
  RR -->|"Send, in parallel"| TE["Tyre and Energy\nGroq, 2 s"]
  RR -->|"Send, in parallel"| RA["Rival Analyst\nGroq, 2 s\n(pit window, rival pitted, battles)"]
  RR -->|"Send, in parallel"| CO["Driving Coach\nGroq, 2 s\n(each clean lap, 'my driving?')"]
  RR -->|"nothing to ask"| ES
  ST --> ES["engineerSpeak\nGroq, 2 s + guard rails"]
  TE --> ES
  ES -->|"SSE: thoughts, radio, done"| RG["Radio Gate (browser)\npriority, de-dup, 2 per lap"]
  RG --> OUT["Radio card + speech"]
  RA --> ES
  CO --> ES
```

**How it stays up on free tiers** (each step falls back to the next):
1. Every node has a rule-based fallback; the engineer always has a correct draft line from the basic engineer.
2. Guard rails on the engineer's line: at most 18 words and 3 figures, must say "Box" when the strategist boxes, and priority always comes from the tactical event, never the model.
3. The model gateway rotates through several models per provider (Groq: `gpt-oss-20b`, `gpt-oss-120b`, `qwen3.8-27b`; Gemini: `3.5-flash-lite`, `3.1-flash-lite`) and benches a model that hits a limit: until the next UTC day for daily limits, a minute for per-minute ones.
4. Budget: 30 crew calls per visitor session in 30 minutes, 250 a day site-wide (Upstash). Past either, the radio card says "basic engineer".
5. Every crew call is traced in Langfuse (one trace per event: routing, each specialist, each model call).

| Agent | Job | Tools (typed functions) | Output |
|---|---|---|---|
| **Race Engineer** (supervisor) | Picks which specialists to ask, merges their views, decides **whether anything is worth saying** | `route()`, `read_race_log()`, `driver_profile()` | One short radio message, or nothing |
| **Strategist** | Pit timing, compound choice, safety-car-style reactions | `simulate_strategy(options)` (runs the **headless sim** across N seeds), `pit_loss(track)` | Ranked strategies with expected finishing position and confidence |
| **Tyre and Energy Engineer** | Tyre wear and grip forecast, 2026-style harvest/deploy plan per straight | `tyre_forecast()` (curves calibrated on OpenF1 laps), `energy_plan(lap)` | Lap-by-lap tyre life; where to deploy and where to harvest |
| **Rival Analyst** | Models **what each rival's strategist will do** from what it observed (tyre age, pace drop, gaps) | `rival_history()`, `predict_rival_pit(rival)` | "Car 4 is likely to pit within 2 laps (0.7)". Scored against what really happened. |
| **Driving Coach** | Live tips for each corner, compared with a reference lap | `corner_delta(corner)`, `reference_trace(corner)` | "Brake 8 m later into Turn 4" |
| **Radio Gate** (code, not an LLM) | At most about 2 messages per lap, urgent first, drops duplicates, interrupts for safety | n/a | The message queue |

**Agent-design techniques this shows (strong resume material):**
- A supervisor routing to specialists, with **structured outputs** (Zod schemas) at every edge
- **Tool use** that runs real simulations, not just lookups
- **Short-term memory** (race log) and **long-term memory** (driver profile across visits: "brakes early in slow corners")
- **Agents modelling what other agents will do** (Rival Analyst), measured against ground truth
- **Using the right model for each job**: a fast Groq model for radio, a Gemini model for strategy reasoning
- **Handling failure**: timeouts → canned radio lines; when the free quota runs out → rule-based "basic engineer" mode
- **Two-way voice** with the driver able to interrupt

### 2.4 Garage: the autonomous Setup Engineer

```mermaid
flowchart LR
  P["Driver complaint\n'understeer on entry, slow corners'"] --> H["Hypothesis agent\nreads telemetry + past experiments"]
  H --> C["Choose a setup change\n(front wing, ARB, diff, pressures, brake bias)"]
  C --> R["Run headless sim\n5 laps x 3 seeds, AI driver"]
  R --> A["Analyst agent\nlap delta, understeer metric,\ntyre temps, consistency"]
  A --> K{"Critic agent\nbetter, and statistically real?"}
  K -- "keep" --> L[("Experiment log\nPostgres")]
  K -- "revert" --> L
  L --> H
  K -- "budget used or converged" --> F["Final report + setup sheet\n+ chart of what was tried"]
```

- Every experiment is **saved** (LangGraph Postgres checkpointer), so a session survives a refresh and visitors can watch it live.
- **Budget:** at most 12 experiments. The headless sim simulates 5 laps in about 1 to 2 seconds inside a Vercel function.
- The critic needs an improvement **bigger than lap-to-lap noise** (measured across seeds) before keeping a change. Rigour like this impresses reviewers.

**As built in Week 8** (`/garage`, `lib/agents/setupEngineer`, `lib/garage`, `packages/sim/src/setup.ts`):
- **A setup that matters:** wings (downforce vs drag), anti-roll bars (balance), ride height (downforce vs bottoming), brake bias and tyre pressure (grip vs overheating and wear) map onto the car's grip per axle, drag and wear. The test driver is **balance-aware** (it slows for whichever axle gives up first), so understeer really costs time. Base setup = the race car, bit for bit.
- **Graph:** baseline → hypothesis → experiment → (loop) → writeReport, LangGraph `StateGraph`, streamed to the page over SSE. Each experiment: 5 laps × 3 seeds, metrics from lap 2, lap times corrected to stint-average tyre wear. The hypothesis is the model's (Gemini, rules if it fails or the budget is spent; guard rails reject out-of-range, no-op or repeated changes); rules alone also tune well (momentum after a keep, half-step back after a revert).
- **Critic:** Welch t-test; keep only a gain ≥ 0.02 s and ≥ 2 standard errors, with no extra track excursions. Stops at 12 experiments or 4 reverts in a row after 6.
- **Changed from the plan:** no Postgres checkpointer (no new service): the session streams live and finished experiments are cached in Upstash Redis by setup (seeds are derived from the setup, so the same setup gives the same answer). A full session uses about 30 s of CPU, so it has its own limit: 3 per visitor per 30 min, 15 per day.
- The car on the turntable animates the wing angles and ride height as the agent changes them; the chart shows every experiment (kept, reverted, ±2 SE). "Race with this setup" carries the setup into the next race on that track.

**As built in Week 7: Driving Coach, driver profile, talk to the crew.**
- The game records the player's own telemetry (speed, throttle, brake) at every 2 m of the lap (`lib/coach/recorder.ts`). The **reference lap** is the car's limit speed at every point (`buildSpeedProfile`), so it exists for every track and car without recording anyone. Braking zones come from the track's corners plus that profile: a chicane is one zone, flat-out kinks are skipped (Monza: 7 zones, Bahrain: 9).
- `corner_delta` per zone: time lost, brake point against the reference (metres early or late), apex and exit speed. The rule-based coach turns the worst corner into one tip: brake later (asks for about 60% of the gap, never all of it), brake earlier (running deep), carry speed, or power on earlier. The model words the tip and may link it to a known habit; the corner, the fix and the amount stay the rules' (the eval caught a model choosing the wrong fix 2 times in 18).
- **Driver profile** (long-term memory): running averages per kind of corner (slow, medium, fast) and per corner of each track, kept in the visitor's own browser (localStorage, nothing on a server; "Forget my driving" in the debrief clears it). After 3 clean laps it gives the crew up to three habits ("Brakes early in slow corners (about 20 m)").
- **Talk to the crew**: T opens four questions (gaps, tyres, box, my driving); the answer comes over the radio from the specialist who knows (the strategist for box, the coach for driving), and the crew always answers a question, even when it would otherwise stay quiet. **Hold T and speak**: the clip (at most 6 s, Opus) goes to `/api/voice`, which passes it to **Groq Whisper** (`whisper-large-v3-turbo`, the same free Groq key; never stored) with a racing-words hint, and keyword rules map the transcript to one of the four questions (about 0.3 s; anything else gets "Didn't catch that"). Each call counts against the visitor's crew budget.

### 2.5 Debrief agents (after the race)

**As built in Week 7:** "Watch the debrief" on the results screen. The **AI Director** (rule-based, `lib/replay/director.ts`) scores the 10 Hz race recording (about 4 MB for 15 laps): overtakes (the player's count double), contact, the winner's finish, and close battles, weighted by gap, place and whether the player is in them. It picks up to 6 non-overlapping 10 s highlights and cuts each one between broadcast cameras (a long-lens trackside camera planted ahead of the car, chase, helicopter, onboard), replayed in the 3D scene. Beside it: the **debrief coach**'s report (Gemini, 8 s, rule-based fallback; guard rails drop any report that names a corner that isn't there), a map with each braking zone coloured by time lost per clean lap, every lap time, and what the crew remembers. Still to build: the Steward.

**As built in Week 8: What-If.** The game packs the whole race world (cars, AI drivers, rival pit walls, RNG) at the start of each of the player's laps (a few hundred kB each; unpacked bit for bit, tested over 3000 steps). In the debrief the player picks a lap and a call (softs, mediums, hards, no stop); a Web Worker races that snapshot to the flag twice with a bot matched to the player's best lap: once following the player's real stops and once with the alternative, so only the decision differs ("No stop from lap 1: P3, your plan with the same bot: P8").

**As built in Week 8: pit-wall view** (P during the race): live speed trace against the best clean lap and the reference with throttle/brake strips, every car's tyre stints, the strategist's options, rival pit predictions with confidence, and the crew's thought feed.

- **Lap Coach:** splits your lap into corners (using track metadata), compares it with the AI reference lap, then writes a coaching report and an **annotated 2D replay** (your line vs the ideal line, braking markers).
- **What-If Engine:** the strategist re-runs the race from any lap with a different decision (deterministic replay plus the alternative), e.g. "Pitting on lap 4 would have finished P3, not P5."
- **Steward:** on contact or repeated track limits, it looks up the game's own short **sporting code** (written by us, searched with RAG) plus vision evidence frames, then gives a ruling and its reasoning.

**As built in Week 9: Steward** (`lib/steward`, `lib/agents/steward`, `packages/data/src/sportingCode.ts`). Our own 25-article sporting code (racing incidents, causing a collision with a penalty guide by speed and consequence, overtaking into a corner, moving across, rejoining, track limits, pit lane, flags). Its articles are embedded once with Gemini (`gemini-embedding-2`, 256 dimensions, vectors committed); BM25 keyword search is the fallback. During the race a witness watches the player's contacts (closing ≥ 3 m/s) and third-plus track-limits strikes, and after 5 s records the evidence: closing speed, nose-to-tail or side by side, who steered across, who was alongside, places and speed lost (against the reference lap), and who left the track. In the debrief a rule-based steward rules at once; then one model call (Gemini, then Groq) rules on every incident with the retrieved articles plus the rules' own. Guard rails: only articles it was shown, a penalty the cited article allows, and an involved driver; otherwise that ruling falls back to the rules. Each incident gets a replay highlight ("Watch it"). Vision evidence frames are not used yet: the evidence is the race recording.

**As built in Week 9: Broadcast Lab** (`/lab`). Drop in a video or image: car-det runs in a worker in the visitor's browser (nothing is uploaded), with the Kalman tracker numbering cars, model time, frames a second and cars per frame. About 6 frames a second at 155 ms a frame on 4 threads on the dev machine. car-det has only seen UNDERCUT frames, so accuracy on real broadcast footage is not measured yet; a fine-tune on real footage is a Week 10 option.

**As built in Week 9: Engineering page** (`/engineering`). The system diagram with a real headless race running in the page (the game's sim, tactical layer and routing, no model calls): each tactical event pulses to the specialists it would wake. Then the four speeds, the eval table and links to the code.

**As built in Week 10: performance pass** (owner's laptop, i3-5005U with HD 5500, Low at 1366 × 768, measured by forcing the GPU to finish each frame, since a hidden browser window throttles live fps). Cars: every set of parts that moves together is merged into one mesh per material, and a rival's far level is merged whole (`packages/car/src/merge.ts`): 281 draw calls down to 130. Venue: meshes over 8,000 triangles are split into 300 m cells so the camera can skip them (`packages/trackside/src/three/chunk.ts`): 253k triangles drawn down to 144k. HUD: no `backdrop-filter` blur on Low. Frame work 10.4 ms median / 15.4 ms p90 before, 8.6 / 11.1 after. `?perf` on `/drive` shows a live meter, and `window.__undercutPerf()` returns frame stats. Live on the laptop (2 Jan 2027, Low, full screen): 60 fps, p95 18.9 ms, 11 frames over 33 ms in 10 s, 129 draw calls, 90k triangles.

**As built in Week 10: cinematic renderer** (`/dev/render`, dev only). Races an AI-driven race headless with poses recorded at 60 Hz, picks a varied reel from the AI Director (the start, the finish, at most one highlight per pair of cars), then renders every frame on High at 1920 × 1080, supersampled 1.5×, with the R3F frame loop stepped by hand so each frame gets exactly 1/30 s. Title card, captions and end card are drawn from the design tokens, encoded to H.264 with WebCodecs and `mp4-muxer`, and saved to `renders/` (git-ignored). The first film: Bahrain at night, 5 laps, 76 s, 53 MB, about 40 to 140 ms a frame on the laptop.

### 2.6 Computer vision

**Why vision when the simulator already knows everything?** The agents run in **sensor mode**: they only know what the cameras see, like a real team that can't read the other cars' data. A toggle switches to **oracle mode** (the true game state). The app measures how far decisions in the two modes differ. That's an honest, measurable result for the README.

| Model | Task | Classes | Training data |
|---|---|---|---|
| `car-det` (YOLO nano, 320 px input) | Find and track rival cars in the chase cam and mirror views | car (+ livery colour → team, using a cheap colour histogram) | **Synthetic frames rendered by our own sim, labelled automatically** from the true state (unlimited free labels) |
| `track-seg` (YOLO-seg nano) | Track / kerb / grass / run-off segmentation → **track-limit detection** | 4 classes | Synthetic, labelled automatically |
| Broadcast Lab | The same `car-det`, fine-tuned on a mix of synthetic and real F1 images | car | Synthetic + a free **Roboflow Universe** F1 dataset (check its licence) |

**Pipeline:** sim → frame-and-label exporter → dataset zip → **Kaggle notebook (free GPU)** → train → export ONNX (8-bit quantised, about 3 to 6 MB) → `public/models/` → **ONNX Runtime Web in a Web Worker** (WebGPU if available, WASM fallback, which your HD 5500 will use) → **our own TypeScript tracker** (IoU plus Kalman, in the spirit of ByteTrack) → distance from bounding-box height with known camera settings → gap and closing-speed estimates → tactical layer.

**Metrics to publish:** detection accuracy (mAP@50) on synthetic vs real test sets, frame rate on your laptop, how far vision-estimated gaps are from the true gaps, and how often sensor-mode and oracle-mode agents agree.

**As built in Week 6:**
- **Sensor cameras.** Two cameras, front (just ahead of the nose) and rear-facing (behind the wing), render at 320 x 160 each and are stacked into one 320 x 320 detector input. One inference covers both views.
- **Per-camera distance calibration.** Distances are calibrated separately for each camera.
- **Track-seg.** It runs on every third frame. When the ground just ahead of the nose is mostly run-off or grass for two runs in a row, that counts as an excursion. In sensor mode these replace race control's track-limit strikes.
- **Sensor mode inputs.** In sensor mode the crew's car ahead and car behind come from the cameras. The timing screen is used only beyond camera range (about 120 m); a car the cameras miss inside that range is unknown to the crew.
- **Live scoring.** An oracle trigger engine runs alongside the sensor one. `SensorScore` reports gap error, how often the cameras saw a car, naming accuracy, and event agreement, live in the vision panel.

### 2.7 Data pipeline (all free)

| Source | Used for | How |
|---|---|---|
| **FastF1** (Python) | Circuit centreline from car X/Y, corner numbers (`get_circuit_info`), reference speed/throttle/brake traces, tyre-wear curves fitted from stint lap times, pit loss per track | Offline script → `packages/data/tracks/*.json` (committed, small) |
| **OpenF1** (free REST) | Stretch: Race Replay Lab (positions, pits, team-radio metadata) | Fetched and cached when needed |
| **Jolpica** (free Ergast replacement) | Typical strategies per circuit (priors for the Strategist) | Offline script |
| **Roboflow Universe** | Real F1 images for Broadcast Lab fine-tuning | Manual download, licence recorded in `MODELS.md` |

> **Update (week 1, Dec 2026):** FastF1 turned out to be unusable because its upstream (livetiming.formula1.com) now returns 401. Track data comes from **OpenF1** instead (`laps`, `location` with x/y/z in 1/10 m, `car_data` for speed/throttle/brake), with corners, marshal posts, rotation and pit loss from the free **MultiViewer** circuit API. Wherever this plan says FastF1, read OpenF1 + MultiViewer. Tyre-wear curves will be fitted from OpenF1 `laps` + `stints`.

FastF1 gives the line cars actually drove, not the track edges, so **track width is approximated** (constant about 12 to 15 m, wider at known run-off areas). This gets written down openly in the README.

### 2.8 Tech stack

| Area | Choice | Why |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | Shared sim core for browser and server; only rebuilds what changed (matters on your CPU) |
| App | Next.js (App Router) + TypeScript + Tailwind | Hosting and API in one deploy |
| 3D | Three.js via react-three-fiber + drei + postprocessing; WebGPU renderer on capable devices | Broadcast-quality visuals on good GPUs, still playable on integrated graphics (§3.7) |
| 3D assets | Blender (free) for the car and hero props; Poly Haven / ambientCG (CC0) for HDRIs and textures; KTX2 textures and meshopt compression | Free, licences tracked in `ASSETS.md` |
| Motion | Motion (Framer Motion) for UI, GSAP ScrollTrigger for the landing page story | Broadcast-style wipes and live animations |
| Fonts | Titillium Web, Barlow Condensed, JetBrains Mono (all free, OFL) | A motorsport feel without the proprietary F1 font |
| Audio | Web Audio API engine synthesis driven by RPM; CC0 sound effects | Free, reacts live to the car |
| Agents | **LangGraph.js** + Zod | Widely recognised; graphs, checkpointing, human-in-the-loop |
| LLMs | Gemini free tier (strategy, debrief), Groq free tier (radio), with fallback between them | Free; no keys exposed to the browser |
| Vision inference | ONNX Runtime Web in a Web Worker | Runs on the visitor's device, so no GPU server costs |
| Vision training | Ultralytics YOLO on Kaggle/Colab | Free GPU. Ultralytics is AGPL-3.0, so the **repo must be open source** (fine for a portfolio). |
| Voice | Web Speech API (speech-to-text in Chrome/Edge, text-to-speech everywhere) with typed input as fallback | Free and built into the browser |
| Storage | Neon Postgres (free), Upstash Redis (free), added through the Vercel Marketplace | Free tiers, one-click setup |
| Observability | Langfuse cloud (free hobby tier) | A public trace link to show in the README |
| Hosting | Vercel Hobby (free, non-commercial) | Fits a portfolio |
| Tests | Vitest (sim, tactical layer, agents with a mock LLM), Playwright (end-to-end), pytest (data scripts) | |

### 2.9 Keeping a public demo alive on free tiers
- Each anonymous session gets a **budget of LLM calls** (Upstash rate limiter). Past it, the agents fall back to the rule-based engineer, with a banner saying so.
- An optional **"bring your own key"** field (Gemini or Groq, stored only in the browser's sessionStorage).
- **Cache** answers to common debrief questions; choose the fast model for radio.
- A **recorded "watch a demo race"** replay, so the page is impressive even when quotas run out.
- Free-tier limits change. **Check them again when the project kicks off.**
- **Measured in December 2026** (Week 5): Groq's free tier allows **100 requests a day per model** (and 8,000 tokens a minute); Gemini Flash-Lite limits requests per minute and sometimes returns "high demand". `llama-3.3-70b` and Gemini 2.5 are no longer offered to new accounts. Hence the model rotation and the 250-a-day site cap in §2.3; a full 10-lap race uses roughly 10 to 15 crew calls.

---

## 3. Visual design and experience

**Target look:** what you'd get if a live TV race broadcast met an F1 team's engineering software. Realistic in feel, cleanly styled, never static. Every screen has something moving that's driven by live data.

### 3.1 "Real F1 feel": what we use and the line we don't cross

| ✅ We use (shared motorsport conventions) | ❌ We don't use (owned by someone) |
|---|---|
| Real circuit layouts **with real elevation** | The F1 logo, wordmark or official F1 font |
| Red-and-white kerbs, gravel traps, tyre barriers, catch fencing, marshal posts | Real team names, logos, liveries, sponsors |
| Modern open-wheel proportions: halo, multi-element wings, DRS, 18" wheels | A copy of any real team's car |
| 5 red start lights, purple/green/yellow sector timing, 3-letter driver codes | Real driver names or likenesses |
| Tyre compound colours (red / yellow / white / green / blue) | Assets or UI copied or cloned from the official F1 video games or the F1 TV graphics |

**Why:** an original design that *feels* authentic looks far more impressive to recruiters than a copy, and it keeps a public repo safe from trademark and copyright problems.

### 3.2 Brand identity
- **Name:** **UNDERCUT**, with the tagline *Autonomous Race Intelligence*. The undercut is the classic strategy move of pitting early to jump a rival, which is exactly what the agents do.
- **Wordmark:** wide, slanted capitals with one diagonal "cut" slicing through the U. Favicon/monogram: **U/**.
- **Colours** ("pit wall in daylight", since Dec 2026: light paddock surfaces, ink text, Racing Red as the one loud colour, plus the sport's timing conventions. The first dark theme read as a generic dark dashboard):

| Token | Hex | Use |
|---|---|---|
| Racing Red | `#E8002D` | Primary colour: buttons, selection, live indicators, focus |
| Carbon (page) | `#E6E6E6` | Page background, with a faint telemetry grid |
| Asphalt (panel) | `#FFFFFF` | Panels and HUD cards |
| Graphite (line) | `#C8C8C8` | Borders, inactive states |
| Signal (ink) | `#141414` | Text |
| Paper / Tarmac | `#FFFFFF` / `#161616` | Fixed white (text on red) and fixed dark (start-light gantry, tyre badges) |
| Sector Purple / Green / Yellow | `#A238FF` / `#00D26A` / `#FFD12E` | Fastest overall / personal best / slower |
| Tyres: Soft / Medium / Hard / Inter / Wet | `#FF2D2D` / `#FFD12E` / `#F4F4F6` / `#39B54A` / `#1E90FF` | Tyre icons, stint charts, sidewall stripes |
| ERS Deploy / Harvest | `#00E5FF` / `#FF9F1C` | Energy bar, telemetry |

- **Typography:** Titillium Web (headlines), Barlow Condensed (timing tower, labels), JetBrains Mono with fixed-width digits (telemetry numbers). All free, served with `next/font`.
- **Visual motifs:** red-and-white kerb dividers, heavy slanted uppercase headlines, 12° diagonal "speed cuts" on panels and transitions, kerb-stripe dividers, telemetry-graph-paper grids, chequered accents used sparingly.

### 3.3 Circuits that look real
- **Geometry:** the real centreline from FastF1 X/Y **plus elevation from the Z coordinate**, smoothed with splines. Banking is estimated from curvature (an approximation, stated openly).
- **Procedural trackside builder** (`packages/trackside`): generates the whole venue from the centreline plus the corner list:
  - **Asphalt** with a darker rubbered-in racing line, skid marks in braking zones, white edge lines, pit entry/exit lines
  - **Kerbs:** red-and-white at apexes and exits (placed from curvature peaks and the corner list), sausage kerbs where they belong
  - **Run-off:** gravel traps outside fast corners, tarmac run-off with painted stripes elsewhere
  - **Barriers:** armco, tyre walls, foam block barriers, catch fencing with posts
  - **Venue:** grandstands with an **animated crowd** (instanced; flags waving, camera flashes at night), a pit building with garages, pit-wall stands, the start/finish gantry with the **5-light rig**, a podium
  - **Marshal posts with LED flag panels** that light up live (yellow for incidents, blue flags)
  - **Track signs:** DRS detection/activation boards, 150/100/50 m braking boards, corner number boards
  - **Advertising boards** for **fictional brands** we design
  - **Surroundings:** terrain heightfield, instanced trees, sky; **day, golden hour and floodlit night**
- **Different character for each circuit:** run-off colours, vegetation, grandstand placement and lighting follow the real venue (e.g. a parkland feel for a Monza-type track, desert and floodlights for a Bahrain-type track).
- **Circuit cards** show real stats from public data: length, corners, DRS zones, laps.

### 3.4 Cars that look like F1 cars
- **An original 3D model** with modern single-seater proportions:
  - Multi-element front wing with endplates, halo, sculpted sidepods, floor edge
  - Engine cover with shark fin, beam wing, and a **rear wing whose DRS flap visibly opens**
  - 18" wheels with covers, **sidewall stripes in the compound colour**, a flashing rain light, the T-cam pod
- **Moving details:**
  - Wheels spin and steer; suspension compresses
  - Brake discs **glow** under heavy braking
  - **Sparks from the floor plank** over kerbs and bumps
  - Tyre smoke when wheels lock up
  - Heat haze behind the car (High preset and up)
- **Where the model comes from:**
  - **A (recommended):** we model it in **Blender** (free, about 3 days with a tutorial). Fully ours, no licence risk.
  - **B:** start from a generic CC0/CC-BY open-wheel model after checking its licence, and confirming it isn't a ripped game asset or a replica of a real team's car. **I'll ask you before downloading anything.**
  - **Levels of detail:** your car about 30k triangles, rivals about 8k, distant cars about 2k.
- **A livery system for 8 fictional teams:** base colour, accent, number and fictional sponsor decals. It also gives the vision models varied training data for free.

### 3.5 Cameras and the broadcast feel
- **Driving cameras:** chase (default), T-cam above the airbox, cockpit with the halo and steering-wheel display, nose cam.
- **Start sequence:** grid, five red lights coming on one by one with sound, **lights out**.
- **Replays with an AI Director** (from the Broadcast Race Intelligence idea): TV-style trackside cameras, long lens on straights, a helicopter shot. The Director cuts to the best battle, an overtake or an incident. A rule-based cut scorer plus an agent that picks highlights.

### 3.6 Interface and motion

**Race HUD** (broadcast-inspired, original design):

| Element | Behaviour |
|---|---|
| **Timing tower** (left) | Position, team colour bar, 3-letter code, gap/interval, tyre compound and age; rows **slide past each other on overtakes** |
| **Sector strip** | Mini-sectors light up purple/green/yellow as you drive |
| **Steering-wheel dash** (bottom centre) | Speed, gear, **shift-light LEDs**, ERS bar (cyan deploy / amber harvest), DRS state, brake bias |
| **Tyre widget** | 4 tyres coloured by temperature, wear % |
| **Track map** | Live car dots on the real layout, your mini-sector colours |
| **Team radio card** | Engineer name, team colour, **animated waveform**, subtitles typed in sync with the speech |
| **Battle card** | "P4 ⟷ P5 · 0.42 s · closing 0.1 s/lap" when the gap is under 1 s |
| **Alerts** | Flags, fastest lap, steward penalty notices, pit-window banner |
| **Vision overlay** (toggle) | Bounding boxes, track IDs, estimated distance, track-limit highlight |

**Pit-wall view** (split screen, like a team's engineering screen): live telemetry traces against the reference lap, a **stint timeline** for every car in compound colours, the Strategist's options with probability bars, Rival Analyst predictions, and a **live stream of agent "thought" cards** (each agent has its own role colour and icon), plus the vision feed.

**Pages, and what moves on each:**

| Page | Motion |
|---|---|
| **Landing** | Full-screen **real-time 3D night scene**: cars streak through a floodlit corner with light trails as the camera flies through. Headline reveals, a scrolling live telemetry ticker, and a scroll story showing the agents working. The **"Lights out" button** runs the 5-light sequence, then drops you into circuit select. |
| **Circuit select** | Circuits **draw themselves** as glowing lines, then rotate in 3D with exaggerated real elevation; stats count up |
| **Team select** | Cars on a rotating platform; liveries morph between teams |
| **Race** | The HUD above, plus live 3D |
| **Debrief** | Broadcast replay with the AI Director; telemetry traces play along the lap; coaching cards pin to corners |
| **Garage** | Car on a turntable under studio lights; **setup changes animate on the car** (wing angle, ride height); the experiment timeline fills in live as the agent works |
| **Broadcast Lab** | The uploaded clip with live detection boxes and tracks |
| **Engineering** (for recruiters) | Interactive system diagram with **real events pulsing through it**, eval results, links to Langfuse traces |

- **Motion system:** Motion for UI, GSAP for scroll, react-three-fiber for 3D. Shared timing tokens: about 250 ms broadcast-style diagonal wipes, fast in and slow out. Page transitions use the 12° speed cut. Respects `prefers-reduced-motion`.
- **Sound:** an engine synthesised live from RPM with Web Audio (smooth additive V6 harmonics, exhaust roar, turbo whistle), a team radio voice with phrase-by-phrase intonation and a radio hiss bed, gear-shift pops, tyre squeal, crowd ambience, the radio squelch/beep. Muted until the visitor presses a clear sound toggle, because browsers block autoplay.

### 3.7 Rendering performance (so it still runs on your laptop)

| Preset | For | What's on |
|---|---|---|
| **Low** | Integrated graphics (your HD 5500) | 0.75 render scale, baked lighting, blob shadows under cars, FXAA, aggressive levels of detail, sprite crowd, vision at 5 Hz |
| **Medium** | Typical laptops | Player-car shadow, bloom, SMAA |
| **High** | Gaming laptops | Dynamic shadows, ambient occlusion, motion blur, heat haze, wet-track reflections |
| **Ultra** | Desktop GPUs (WebGPU) | Three.js WebGPU renderer, full resolution, denser crowd and props |

- Chosen automatically with `detect-gpu`, adjustable by the visitor; resolution scales down automatically if fps drops.
- Lighting baked in Blender; KTX2 textures; meshopt geometry; instancing for barriers, crowd and trees.
- **Being honest:** your laptop will show Low/Medium. Because the simulator is deterministic, we can **re-render any race frame by frame at Ultra quality** into a cinematic showcase video even on your machine. It just takes longer.

---

## 4. Evaluation (what makes this more than a demo)

| Eval | How | Target |
|---|---|---|
| **Engineer radio** (Weeks 5 and 7) | 15 fixed race situations (Week 7 added a coaching tip and two driver questions) run through the live crew; each line checked in code: box calls and false box calls, car ahead vs behind, unknown or misused driver codes, invented numbers, length, priority. `pnpm --filter @undercut/evals run eval -- --suite engineer` | 100% (45/45 on 31 Dec 2026; 12/12 on 30 Dec) |
| **Strategy scenarios** | 30 scripted, deterministic race situations with known best calls; run in CI with real LLM calls (on a schedule) | ≥ 80% optimal or near-optimal |
| **Rival prediction** | Predicted rival pit lap vs actual, from public timing data only, at the start of every rival lap in headless races. `pnpm --filter @undercut/evals run rival-accuracy` | 89.7% within ±1 lap (744 predictions, 67 stops, 8 races of 15 laps, 31 Dec 2026); 83.9% when the stop is 0 to 2 laps away; no false stops |
| **Driving Coach** (Week 7) | 6 fixed laps (braking early, running deep, slow apex, slow exit, clean lap, two corners losing time), checked in code: corner, fix, amount, the line names the corner, 15 words. `pnpm --filter @undercut/evals run eval -- --suite coach` | 100% (18/18 on 31 Dec 2026, prompt V2) |
| **Rival Analyst** (Week 7) | 6 fixed situations (undercut threat, overcut chance, fresh tyres, far rival, last lap, pace drop), checked in code. `pnpm --filter @undercut/evals run eval -- --suite rival` | 100% (18/18 on 31 Dec 2026) |
| **Radio quality** | An LLM judge scores brevity, correctness and usefulness, on a rubric | Tracked over time |
| **Sensor vs oracle agreement** | The same scenarios in both modes | Report % agreement |
| **Vision** | mAP@50 on synthetic and real test sets; fps on the i3 laptop | ≥ 10 fps perception, steady 60 fps render on "low" |
| **Latency** | Event → speech, 95th percentile | < 2.5 s |
| **Garage** (Week 8) | 6 complaints on 2 tracks, rules only; the final setup re-run against the base on 6 held-out seeds the tuning never saw. `pnpm --filter @undercut/evals run garage` | 1.06 ± 0.50 s a lap faster (worst session 0.49 s; claimed and held-out gains agree within 0.04 s), 31 Dec 2026 |
| **Steward** (Week 9) | 11 incidents (rear-ends light, heavy and costly; a late lunge; a rival moving across; side by side; a light tap; unsafe rejoin; track limits warning, penalty and forced off): verdict, who is penalised, the article cited. `pnpm --filter @undercut/evals run eval -- --suite steward` | 22/22 (100%), every ruling by a model (Gemini); retrieval finds the deciding article in the top 4 for 77% (embeddings) vs 80% (BM25), so the rules' articles are always added, 31 Dec 2026 |

---

## 5. Repo structure (planned)

```
undercut/
  apps/web/                 Next.js app (UI, API routes, agent graphs run here)
    app/(game)/ app/garage/ app/lab/ app/api/
    lib/agents/             LangGraph graphs, nodes, prompts, Zod schemas
    lib/tactical/           triggers, features, radio gate (pure TS, unit-tested)
    workers/vision.worker.ts
    public/models/          *.onnx (via Git LFS or a release download)
    components/hud/ components/pitwall/ components/scene/
    styles/tokens.css       design tokens (colours, type, motion timings)
  packages/trackside/       procedural venue builder (kerbs, run-off, barriers, stands)
  packages/car/             car model loader, LODs, livery system, animations
  assets/                   Blender sources (.blend), textures, audio; ASSETS.md licences
  packages/sim/             deterministic physics, tyres, energy, AI drivers (no DOM)
  packages/sim-headless/    batch runner used by the Strategist and Garage tools
  packages/data/            track JSON, tyre curves, sporting code (RAG source)
  packages/evals/           scenarios, judges, CI runner
  tools/data-py/            FastF1 / Jolpica scripts (uv, Python 3.12)
  tools/vision-py/          dataset export, Kaggle notebook, ONNX export
  .claude/                  settings.json (hooks), hooks/, skills/
  CLAUDE.md  CONTEXT.md  MODELS.md  README.md
```

---

## 6. Milestones (about 10 weeks, solo)

The higher visual bar adds about 2 weeks.

| Week | Deliverable | Demo at the end of the week |
|---|---|---|
| 1 | Design system (tokens, fonts, wordmark), monorepo, FastF1 → 2 circuits **with elevation**, deterministic sim core with tests, **Vercel deploy from day 1** | A plain grey-box lap on a real layout + landing page skeleton, live URL |
| 2 | Trackside builder: asphalt, kerbs, run-off, barriers, grandstands, pit building, gantry, lighting, quality presets | **Drive a circuit that looks like a real venue** |
| 3 | F1-style car in Blender + levels of detail + livery system + animations (DRS, sparks, brake glow); 7 AI rivals; tyre/energy models | A full race with 8 F1-style cars |
| 4 | Broadcast HUD, start lights, cameras, engine audio, **3D landing hero**, circuit and team select with motion | **It looks like a broadcast** |
| 5 | Tactical layer + LangGraph pit crew v1 (Engineer, Strategist, Tyre/Energy) + radio over SSE + text-to-speech + rate limits + Langfuse | **The engineer talks to you during the race** |
| 6 | Synthetic data exporter → train `car-det` and `track-seg` on Kaggle → ONNX in a worker → tracker → sensor/oracle toggle | Vision overlay live; agents run on what the cameras see |
| 7 | Rival Analyst, Driving Coach, push-to-talk, driver profile, debrief with AI Director replays | **MVP: this is the minimum that's portfolio-ready** |
| 8 | Garage Setup Engineer (animated car), What-If Engine, pit-wall view | Watch the agent tune the car by itself |
| 9 | Steward with RAG, Broadcast Lab, eval suite in CI, Engineering page | Rule on an incident; detect cars in a real clip |
| 10 | Performance pass on your laptop, polish, **cinematic video rendered at Ultra**, README, blog post | Launch |
| | **Progress:** weeks 1 to 6 are live (Week 6: models trained on Kaggle, two sensor cameras sharing one inference, worker, tracker, camera gaps, track-seg excursions, the vision panel (V) and the cameras/true-data switch; real-time fps on the owner's laptop is still to measure). Week 7 is live (Rival Analyst, Driving Coach, driver profile, talk to the crew with Groq Whisper, debrief with AI Director replays). Week 8 is live (the garage with the autonomous Setup Engineer, What-If re-runs in the debrief, the pit-wall view). Week 9 is live (the Steward with RAG over our sporting code, the Broadcast Lab, CI on GitHub Actions, the Engineering page). Week 10 is live (the performance pass, the cinematic renderer and the v1.0 film, the README and the blog post). Live on the owner's laptop, Low: 60 fps, p95 18.9 ms, about one frame a second over 33 ms; the `?perf` strip now breaks slow frames down to find the cause. | |
| Stretch | Race Replay Lab on OpenF1: the Shadow Pit Wall predicts real teams' pit stops from past races | |

---

## 7. Risks and how we handle them

| Risk | How we handle it |
|---|---|
| Free LLM quotas run out because of public visitors | Per-session budget, rule-based fallback, bring-your-own-key option, recorded demo race |
| Vision too slow on low-end devices | 320 px input, runs at 5 Hz, 8-bit quantised, a toggle to turn it off, oracle fallback |
| Synthetic-trained model fails on real footage | Fine-tune on mixed data; publish the gap honestly as a finding |
| Physics rabbit hole | A simple bicycle model with a grip-circle tyre model; tune for fun, not realism |
| LLM latency | Event-driven calls, fast model for radio, canned lines for urgent calls |
| Scope creep | Hard MVP line at week 7; everything after is optional |
| Realistic visuals vs low-end hardware | Four quality presets, baked lighting, levels of detail, adaptive resolution; test on your laptop every week |
| Modelling the car takes too long | Time-box Blender to 3 days; fallback is a licence-checked CC0/CC-BY base model, customised |
| Trademark or copyright problems | Original assets only (§3.1); every third-party asset and its licence goes in `ASSETS.md` |
| Big downloads hurt first load | The 3D scene loads lazily after the landing page paints; compressed textures and geometry; a target of under 15 MB for the first race |

---

## 8. Claude Code setup for this project

Drafts are in this folder:
- [`CLAUDE.md`](CLAUDE.md): project instructions
- [`claude-setup/settings.json`](claude-setup/settings.json): hooks config
- [`claude-setup/hooks/`](claude-setup/hooks/): hook scripts
- [`claude-setup/skills/`](claude-setup/skills/): 4 custom project skills

At kickoff they get copied into the repo's `.claude/`. Until then they're inactive on purpose.

### 8.1 Hooks

| Hook | Event | What it does |
|---|---|---|
| `protect-files.mjs` | PreToolUse (Edit, Write) | Blocks edits to `.env*` (except `.env.example`), `data/raw/`, and `*.onnx` models |
| `guard-bash.mjs` | PreToolUse (Bash, PowerShell) | Blocks `git push --force`, `git reset --hard`, `vercel --prod`, and `rm -rf` of root or home. **Production deploys stay your decision.** |
| `format.mjs` | PostToolUse (Edit, Write) | Prettier for TS/JSON/MD/CSS, ruff for Python, on the edited file only |
| `check-on-stop.mjs` | Stop | If TS files changed, runs `turbo typecheck test:unit --affected`. On failure, Claude must fix it before finishing. Includes a guard against loops. |

### 8.2 Skills

**Custom skills (drafted):**

| Skill | When it's used |
|---|---|
| `add-agent` | Adding a new specialist agent: schema, prompt, tools, routing, eval scenarios, radio priority |
| `sim-scenario` | Writing a deterministic race scenario for evals and tests |
| `train-vision` | Synthetic export → Kaggle training → ONNX export → in-browser benchmark → model manifest |
| `import-track` | FastF1 → track JSON with corners, width approximation, pit loss |

**Already installed, and how we use them:**

| Plugin / skill | Use |
|---|---|
| superpowers: `writing-plans`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `requesting-code-review` | Weekly plan → TDD on sim and tactical code → verify before claiming done |
| mattpocock-skills: `domain-modeling` | Keep `CONTEXT.md`, a glossary of racing terms (stint, undercut, harvest, delta…) |
| mattpocock-skills: `codebase-design` | Clean boundaries between sim, tactical layer and agents |
| `frontend-design` | Make the pit-wall UI look professional, not templated |
| `dataviz` | Telemetry traces, strategy charts, garage experiment charts |
| vercel: `deploy`, `env`, `vercel-functions`, `vercel-storage`, `marketplace` | Deploys, env vars, function limits, provisioning Neon and Upstash |
| built-in browser (`run`, `verification`) | Claude play-tests the game, reads console errors, checks screenshots |
| `code-review`, `security-review` | Before each milestone merge (key leaks, API abuse) |

### 8.3 Plugins
Everything needed is **already installed**: superpowers, vercel, frontend-design, mattpocock-skills, dataviz. Nothing new to add. `claude-platform` docs aren't needed because we use Gemini and Groq.

### 8.4 Connectors and MCP tools

| Connector / MCP | Status | Use |
|---|---|---|
| **Vercel MCP** (from the vercel plugin) | Installed, **needs sign-in: run `/mcp` and authorise** | Deployments, logs, env |
| **Built-in browser** | Ready | Play-testing, end-to-end checks, perf screenshots |
| **GitHub** via the `gh` CLI | Install `gh` if missing | Repo, PRs, Actions for evals |
| Context7 MCP (optional, third party) | Not installed | Up-to-date docs for LangGraph.js, onnxruntime-web, three.js |
| Neon / Upstash MCP (optional) | Not installed | Database inspection. The Vercel CLI covers most of it. |
| Gmail, Calendar, Drive, Sheets | Connected | **Not needed. I'll leave them unused** for this project. |

---

## 9. Decisions I need from you before kickoff
1. **Name:** **UNDERCUT: Autonomous Race Intelligence**. Alternatives: *Pitwall OS*, *Parc Fermé*, *Delta Intelligence*.
2. **Car model:** A (we model it in Blender, recommended) or B (licence-checked base model)?
3. **Agent framework:** LangGraph.js (recommended, widely recognised) or Mastra (newer, TypeScript-native)?
4. **Open-source repo** (needed for the Ultralytics AGPL licence): OK?
5. **Accounts you'll create yourself** (free): GitHub, Vercel, Google AI Studio (Gemini key), Groq, Kaggle, Langfuse, plus Neon and Upstash through Vercel.
6. **First 2 circuits:** I suggest **Monza** (a daytime parkland track, fast, energy-heavy) + **Bahrain/Sakhir** (a floodlit night race, perfect for the landing hero). Street circuits like Monaco or Singapore need whole city blocks modelled, so they come later.
7. **Approve this plan → I start Week 1.**
