# Building an AI pit wall that isn't allowed to cheat

*UNDERCUT, ten weeks of building a browser racing game with a team of AI agents on the pit wall. Also at https://undercut-henna-five.vercel.app/blog.*

A racing game already knows everything: every car's position to the millimetre, every tyre's wear, every gap. So an "AI race engineer" in a game is usually a thin layer that reads the answers off the simulator and phrases them nicely. I wanted to build the opposite: a pit crew that has to work things out the way a real team does, from what it can see, with models that are slow, rate-limited and sometimes wrong, inside a game that has to hold 60 frames a second on a 2015 laptop.

That's UNDERCUT. You drive an original single-seater with the keyboard on circuits rebuilt from real F1 position data. A LangGraph.js crew runs your strategy, tyres and energy, watches your rivals, coaches your driving and talks to you on the radio. After the race a Steward rules on your incidents and the debrief replays the highlights with broadcast cameras. It runs entirely on free tiers.

Here is what I learned building it.

## Four speeds, and the models never touch a frame

The first decision shaped everything else. A model call takes somewhere between 300 ms and 8 s. A frame takes 16 ms. So the system is split into four layers that run at their own speed and never wait on each other:

- **Reflex, 120 Hz:** a pure, deterministic physics simulator. No DOM, no clock, no `Math.random()`: a seeded RNG and a fixed time step. Same inputs, same race, bit for bit.
- **Perception, 5–10 Hz:** two small YOLO models in a Web Worker.
- **Tactical, 2 Hz:** plain TypeScript rules that turn the race into events ("the car behind is within a second", "your tyres will fall off a cliff in two laps") and decide whether an event is worth waking the crew for.
- **Strategic, on events:** the LangGraph crew on the server. The Race Engineer routes each event, in code rather than with a model call, to the specialists it needs, and their structured answers pass through a Radio Gate that ranks and de-duplicates what gets said.

The tactical layer turned out to be the most important piece. It keeps the free quota for the moments that matter. And when the quota runs out, it speaks for the crew: the radio gets quieter and simpler, but it never goes silent. Every model call has a timeout and a rule-based fallback, and every edge in the graph has a Zod schema, so a model that returns nonsense is caught and replaced, not spoken.

## The crew can only see what the cameras see

In "sensor mode" (the default) the crew gets no rival data from the simulator at all. Two cameras on the car, one facing forward and one back, render small frames that a car detector and a track-surface model read in a worker. Gaps come from the size of the boxes, identities from livery colours, track-limit excursions from the segmentation mask.

I had no labelled footage to train on, and didn't want any copyrighted footage in the project. But the simulator can render unlimited perfectly labelled frames of itself. So the game has a dev-only exporter that renders frames from every camera angle at every time of day, with exact boxes and class masks. The models were trained on that in a free Kaggle notebook. car-det reaches mAP@50 0.77 on held-out synthetic frames and 74% recall live in the race.

An oracle engine runs alongside the sensor one, and the vision panel (press V) shows how often the two agree: gap error, detection rate, naming accuracy, and whether they fired the same events. Sometimes the crew is wrong because a car was hidden behind another one. That is the point.

The honest caveat: car-det has only ever seen frames rendered by the game. The Broadcast Lab lets you drop a clip of your own into the same detector, and on real broadcast footage it will miss cars. I published that as a finding rather than hide it.

## Determinism pays three times

Making the simulator deterministic felt like a purist's choice at first. It paid for itself three times:

1. **Evals.** An agent scenario is a race state plus a seed. The same scenario produces the same race every time, so a failing eval is a real regression, not noise.
2. **What-If.** The debrief can pack the whole race world at the start of any lap and re-race it in a worker with one decision changed: pit a lap earlier, a different tyre, no stop. Only the decision differs, so "pitting on lap 4 would have finished P3, not P5" is an actual result, not a guess.
3. **[The film](https://github.com/vardhanrote/undercut/releases/download/v1.0/undercut-bahrain-night.mp4).** My laptop can't run the High preset live. But a race can be recorded and re-rendered frame by frame at 1080p on High, supersampled, with the AI Director choosing the highlights and cutting between broadcast cameras, then encoded to MP4 in the browser with WebCodecs. The showcase film was made that way, on the same 2015 laptop.

## Evals checked in code, not by another model

Each agent has fixed scenarios with known right answers, and the checks are code: did the engineer say "box" when it should have, did it name the right car as ahead or behind, did it invent a number, did the Steward penalise the right driver and cite an article that allows that penalty. I avoided LLM-as-judge for anything that can be checked directly.

The evals caught real problems that reading outputs by eye would have missed:

- The first Steward prompt sometimes blamed the victim when a rival moved across. The fix was to ask for fault first and penalty size second, and to write the evidence more plainly ("steered 1.2 m across towards VAR").
- Gemini's structured output rejects a JSON-schema type list, which is what a bare `z.string().nullable()` becomes. The call fails with a 400 and the gateway quietly falls back to Groq, so everything "works" and nobody notices. A unit test now fails the build if any agent schema contains one.
- The Steward's answer for a race with six incidents overflowed the 512-token output cap and was cut off mid-sentence, then failed to parse. Each call can now ask for its own cap.

Current scores: the engineer 45/45 radio lines, the Steward 33/33 rulings (all by a model), the Coach and Rival Analyst 18/18 each, rival pit prediction within one lap 88.6% of the time, and the garage's setup changes are 1.06 s a lap faster on seeds the tuning never saw. The evals without models run in CI on every push to main; the live ones run weekly on GitHub Actions.

## RAG over a rulebook we wrote ourselves

The Steward rules from UNDERCUT's own 25-article sporting code: racing incidents, causing a collision (with a penalty guide by speed and consequence), moving across, rejoining, track limits. Articles are embedded once with Gemini embeddings and the vectors are committed; each incident is described in plain English from the race recording and embedded at ruling time, with BM25 keyword search as the fallback.

The measured result surprised me: semantic search found the deciding article in the top four 77% of the time, keyword search 80%. A 25-article code written in consistent language is exactly where keywords do well. So the Steward always adds the articles the rule-based steward would cite, and guard rails reject any ruling that cites an article it wasn't shown, gives a penalty the article doesn't allow, or penalises someone who wasn't involved. Retrieval is a helper here, not the judge.

## Free tiers only

Every service is a free tier: Groq and Gemini for models, Upstash Redis for a per-visitor call budget, Langfuse for traces, Vercel for hosting. The model gateway rotates through several models per provider and benches one that hits a limit: until the next UTC day for a daily limit, a minute for a per-minute one. A visitor can paste their own key, which lives only in their browser's session storage. With no keys at all, the game still has a full rule-based crew.

## Making it run on a 2015 laptop

The target machine is an i3-5005U with Intel HD 5500 graphics. Measuring frames by forcing the GPU to finish each one showed three costs, none of them where I expected:

- **Draw calls, not triangles, in the cars.** Each car was 36 to 45 separate meshes. Merging every set of parts that moves together (the body, each wheel, the DRS flap) into one mesh per material, and merging a distant car completely, took the scene from 281 draw calls to 130.
- **Culling that never happened.** The venue is built procedurally and merged circuit-wide, which keeps draw calls low but means the camera can never skip anything: every triangle of the circuit was drawn every frame. Splitting the heavy meshes into 300 m cells cut the triangles drawn from 253k to 144k.
- **Frosted glass.** Fifteen HUD panels used `backdrop-filter: blur()` over a canvas that changes every frame, so the GPU re-blurred each of them 60 times a second. The Low preset now drops the blur.

Frame work went from a median of 10.4 ms to 8.6 ms, and the slowest 10% of frames from 15.4 ms to 11.1 ms, at the laptop's full 1366 × 768.

## What I'd do differently

I'd write the eval scenarios before the agents, not after. Every agent got better the week its scenarios were written, and the ones written last (the Steward) improved fastest because the checks made failures concrete. And I'd measure performance from week one on the slowest machine, not the fastest: the three big costs above were all cheap to fix and expensive to find late.

**Try it:** https://undercut-henna-five.vercel.app. **Watch the film:** [76 seconds at Bahrain by night](https://github.com/vardhanrote/undercut/releases/download/v1.0/undercut-bahrain-night.mp4), every frame rendered on that 2015 laptop. The code, the design document, the model cards and every eval are open source under AGPL-3.0.
