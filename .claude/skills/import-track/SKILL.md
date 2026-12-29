---
name: import-track
description: Use when adding a new circuit to Undercut from OpenF1 and MultiViewer data, or regenerating track geometry, corner metadata, reference laps, tyre curves or pit loss for an existing one.
---

# Importing a circuit

Run from `tools/data-py` (uv, Python 3.12; HTTP cache in `tools/data-py/.cache` with hashed short filenames, git-ignored). Set `UV_PYTHON_INSTALL_DIR=C:/Users/ADMIN/.uv/python` and `UV_PROJECT_ENVIRONMENT=C:/Users/ADMIN/.uv/venvs/undercut-data` first (Windows path-length limit). FastF1 is not usable: livetiming.formula1.com returns 401.

1. `python -m uv run python import_track.py --year 2025 --circuit <OpenF1 circuit_short_name, e.g. Sakhir> --id <track id> --name "<Full name>" --country <Country> --width <m> --time-of-day day|night` (fastest qualifying lap from OpenF1 location + car_data; corners and marshal posts from MultiViewer)
   - Centreline: the fastest qualifying lap's X/Y, resampled every 2 m and smoothed.
   - Corners: `session.get_circuit_info().corners` (number, distance, angle).
   - Width: constant 13 m, plus overrides in `track_overrides.yaml` (document approximations).
   - Reference trace: speed/throttle/brake vs distance (scaled later to our car).
2. `uv run python fit_tyres.py --year 2025 --event "<Event Name>"` → wear curves per compound from race stints (filter out laps with safety cars, in/out laps).
3. `uv run python pit_loss.py ...` → median pit-lane time loss.
4. Output goes to `packages/data/tracks/<id>.json`; validate with `pnpm --filter @undercut/data test:unit` (closed loop, no self-intersection, corners in order).
5. Drive it in the dev server and screenshot for the PR.

Never commit the HTTP cache or raw downloads (`data/raw/` is hook-protected).
