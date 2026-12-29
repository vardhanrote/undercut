# UNDERCUT: Autonomous Race Intelligence

Drive an original single-seater with your keyboard on circuits rebuilt from real F1 data, while a team of AI agents runs your pit wall.

**Status: build 0.1 (week 1).** You can drive Monza and Bahrain with real layout and elevation, with lap and sector timing, track limits and a broadcast-style HUD. The AI pit wall, computer vision and voice radio come next ([plan](docs/PLAN.md)).

## Run it locally

Requires Node 22+ and pnpm (`corepack enable`).

```powershell
pnpm install
pnpm dev
```

Open http://localhost:3000. Controls: arrow keys or WASD to drive, Space for DRS (in DRS zones only), R to put the car back on the track.

```powershell
pnpm turbo run typecheck test:unit
```

## Repository

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js 16 app: landing page, drive page (React Three Fiber), HUD |
| `packages/sim` | Pure, deterministic vehicle and race simulation (fixed 1/120 s step, seeded RNG) |
| `packages/data` | Circuit JSON: centreline, elevation, corners, sectors, DRS zones, reference lap |
| `tools/data-py` | Python importer that builds the circuit JSON from OpenF1 and MultiViewer |

## Deploy to Vercel (free Hobby plan)

1. Push this repository to GitHub.
2. On vercel.com, sign up and choose **Add New → Project**, then import the repository.
3. Set **Root Directory** to `apps/web`. Vercel detects Next.js and the pnpm workspace on its own; leave the build settings at their defaults.
4. Deploy. Each push gets a preview URL; production follows the main branch.

From the command line instead: `npm i -g vercel@latest`, then `vercel login`, then run `vercel` from the repository root and choose `apps/web` when it asks for the project's directory.

## Data and credits

Circuit geometry, elevation and reference laps come from [OpenF1](https://openf1.org) (free, unofficial F1 timing data). Corner numbers, marshal posts and pit-lane loss come from the free MultiViewer circuit API. UNDERCUT is an unofficial fan project, not affiliated with Formula 1, the FIA or any team. All in-game names, cars and liveries are original.

## Licence

AGPL-3.0-or-later.
