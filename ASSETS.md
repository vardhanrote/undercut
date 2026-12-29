# Third-party assets and data

Every asset or data file that ships with UNDERCUT and wasn't made for the project, with its source and licence.

| Asset | Used for | Source | Licence |
| --- | --- | --- | --- |
| GPU benchmark tables (`apps/web/public/gpu-benchmarks/`, copied at build time) | Choosing the graphics preset automatically | [detect-gpu](https://github.com/pmndrs/detect-gpu) 5.0.70 | MIT |
| Circuit geometry, elevation, reference laps (`packages/data/tracks/`) | Circuit layouts and the landing-page lap replay | [OpenF1](https://openf1.org) | Free, unofficial data |
| Corner numbers, marshal posts, pit loss (`packages/data/tracks/`) | Corner boards, marshal posts | MultiViewer circuit API | Free, unofficial data |

## Made for UNDERCUT

- **Trackside brands** (`packages/trackside/src/brands.ts`: Quellar, Vantor Fuel, Nordhale, Halvard, Cirrex, Talvik, Aurelux): invented names and artwork, drawn procedurally. Not real companies.
- **Venue geometry** (barriers, stands, pit building, gantry, trees): generated procedurally from the track data.
- **The car** (`apps/web/public/cars/car.glb`): an original single-seater modelled for UNDERCUT by the script `packages/car/blender/build_car.py` in Blender (free, GPL; the tool's licence does not apply to what it makes). Rebuild with `pnpm --filter @undercut/car build:model`.
- **Teams, drivers and liveries** (`packages/data/src/teams.ts`): invented names and colour schemes. Not real teams or drivers.
- **Race sound** (`apps/web/lib/game/audio.ts`): engine, gear shifts, tyre squeal, crowd and start-light tones are synthesised live with the Web Audio API. No audio files.
