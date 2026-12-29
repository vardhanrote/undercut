"""Import a circuit into UNDERCUT track JSON from free public APIs.

Sources (both free, no key):
  * OpenF1 (api.openf1.org): session, fastest lap, X/Y/Z car position and car telemetry.
  * MultiViewer circuit info (api.multiviewer.app): corners, rotation, marshal posts, pit loss.

(FastF1's upstream, livetiming.formula1.com, started returning 401 in late 2026,
so this script reads OpenF1 directly.)

Geometry: the fastest qualifying lap's X/Y/Z (raw units are 1/10 m) is closed into
a loop, fitted with a periodic cubic spline, smoothed, and resampled every STEP_M metres.

Usage:
  uv run python import_track.py --year 2025 --circuit Monza --id monza \
      --name "Autodromo Nazionale Monza" --country Italy --width 13 --time-of-day day
"""

from __future__ import annotations

import argparse
import hashlib
import json
import time
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import quote

import numpy as np
import requests
from scipy.interpolate import CubicSpline
from scipy.signal import savgol_filter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT_DIR = ROOT / "packages" / "data" / "tracks"
CACHE_DIR = HERE / ".cache"
OPENF1 = "https://api.openf1.org/v1"
MULTIVIEWER = "https://api.multiviewer.app/api/v1"
STEP_M = 2.0
REF_STEP_M = 10.0
UNIT = 0.1  # raw position units -> metres
HEADERS = {"User-Agent": "undercut-data/0.1 (open-source portfolio project)"}


def get_json(url: str) -> object:
    """GET with a small on-disk cache so re-runs don't hit the APIs again."""
    CACHE_DIR.mkdir(exist_ok=True)
    key = CACHE_DIR / (hashlib.sha1(url.encode()).hexdigest()[:16] + ".json")  # short: Windows MAX_PATH
    if key.exists():
        return json.loads(key.read_text(encoding="utf-8"))
    for attempt in range(4):
        resp = requests.get(url, headers=HEADERS, timeout=60)
        if resp.status_code == 429:
            time.sleep(2 + attempt * 3)
            continue
        resp.raise_for_status()
        data = resp.json()
        key.write_text(json.dumps(data), encoding="utf-8")
        time.sleep(0.4)  # be polite to the free API
        return data
    raise RuntimeError(f"Rate limited: {url}")


def ts(iso: str) -> float:
    return datetime.fromisoformat(iso).timestamp()


def window_url(endpoint: str, session_key: int, driver: int, start: datetime, end: datetime) -> str:
    a = quote(start.isoformat())
    b = quote(end.isoformat())
    return (
        f"{OPENF1}/{endpoint}?session_key={session_key}&driver_number={driver}"
        f"&date%3E={a}&date%3C={b}"
    )


def arc_length(xy: np.ndarray) -> np.ndarray:
    seg = np.linalg.norm(np.diff(xy, axis=0), axis=1)
    return np.concatenate([[0.0], np.cumsum(seg)])


def periodic_resample(pts: np.ndarray, step: float) -> tuple[np.ndarray, float]:
    """Close the loop, fit a periodic spline over planar arc length, resample uniformly."""
    loop = np.vstack([pts, pts[:1]])
    s = arc_length(loop[:, :2])
    keep = np.concatenate([[True], np.diff(s) > 1e-6])
    loop, s = loop[keep], s[keep]
    loop[-1] = loop[0]
    spline = CubicSpline(s, loop, bc_type="periodic")
    length = float(s[-1])
    n = int(round(length / step))
    return spline(np.linspace(0.0, length, n, endpoint=False)), length


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int, required=True)
    ap.add_argument("--circuit", required=True, help="OpenF1 circuit_short_name, e.g. Monza, Sakhir")
    ap.add_argument("--id", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--country", required=True)
    ap.add_argument("--width", type=float, default=13.0)
    ap.add_argument("--time-of-day", default="day", choices=["day", "night"])
    args = ap.parse_args()

    sessions = get_json(
        f"{OPENF1}/sessions?year={args.year}&circuit_short_name={quote(args.circuit)}"
        f"&session_name=Qualifying"
    )
    if not sessions:
        raise SystemExit(f"No qualifying session for {args.circuit} {args.year}")
    session = sessions[0]
    skey = session["session_key"]

    laps = [lap for lap in get_json(f"{OPENF1}/laps?session_key={skey}") if lap.get("lap_duration")]
    lap = min(laps, key=lambda lap: lap["lap_duration"])
    lap_start = datetime.fromisoformat(lap["date_start"])
    lap_time = float(lap["lap_duration"])
    lap_end = lap_start + timedelta(seconds=lap_time)
    pad = timedelta(seconds=1.5)
    driver = lap["driver_number"]

    loc = get_json(window_url("location", skey, driver, lap_start - pad, lap_end + pad))
    car = get_json(window_url("car_data", skey, driver, lap_start - pad, lap_end + pad))
    if len(loc) < 100:
        raise SystemExit(f"Too few location samples ({len(loc)})")

    t_loc = np.array([ts(p["date"]) for p in loc])
    raw = np.array([[p["x"], p["y"], p["z"]] for p in loc], dtype=float) * UNIT
    t0, t1 = lap_start.timestamp(), lap_end.timestamp()

    def pos_at(t: float) -> np.ndarray:
        return np.array([np.interp(t, t_loc, raw[:, k]) for k in range(3)])

    # One lap of samples, start/finish points interpolated exactly at the lap times.
    inside = (t_loc > t0) & (t_loc < t1)
    lap_pts = np.vstack([pos_at(t0), raw[inside]])
    moved = np.concatenate([[True], np.linalg.norm(np.diff(lap_pts[:, :2], axis=0), axis=1) > 0.05])
    lap_pts = lap_pts[moved]
    gap = float(np.linalg.norm(pos_at(t1)[:2] - lap_pts[0, :2]))
    if gap > 40:
        raise SystemExit(f"Lap does not close (gap {gap:.1f} m)")

    pts, _ = periodic_resample(lap_pts, STEP_M)
    # Light smoothing on the plan view keeps corner shapes; elevation is noisy, smooth harder.
    pts[:, :2] = savgol_filter(pts[:, :2], window_length=9, polyorder=3, axis=0, mode="wrap")
    pts[:, 2] = savgol_filter(pts[:, 2], window_length=61, polyorder=2, mode="wrap")
    pts, length = periodic_resample(pts, STEP_M)

    offset = np.array(
        [(pts[:, 0].min() + pts[:, 0].max()) / 2, (pts[:, 1].min() + pts[:, 1].max()) / 2]
    )
    pts[:, :2] -= offset
    pts[:, 2] -= pts[:, 2].min()
    xy = pts[:, :2]
    step = length / len(pts)

    def s_at(x_m: float, y_m: float) -> float:
        i = int(np.argmin(np.linalg.norm(xy - (np.array([x_m, y_m]) - offset), axis=1)))
        return round(i * step, 1)

    # Sector boundaries from the lap's sector times.
    s1 = t0 + float(lap["duration_sector_1"])
    s2 = s1 + float(lap["duration_sector_2"])
    sectors = [s_at(*pos_at(s1)[:2]), s_at(*pos_at(s2)[:2])]

    # Circuit info: corners, marshal posts, rotation, pit loss.
    info = get_json(f"{MULTIVIEWER}/circuits/{session['circuit_key']}/{args.year}")
    corners = sorted(
        (
            {
                "number": int(c["number"]),
                "letter": str(c.get("letter") or ""),
                "s": s_at(c["trackPosition"]["x"] * UNIT, c["trackPosition"]["y"] * UNIT),
                "angleDeg": round(float(c["angle"]), 1),
            }
            for c in info["corners"]
        ),
        key=lambda c: c["s"],
    )
    marshal_posts = sorted(
        s_at(m["trackPosition"]["x"] * UNIT, m["trackPosition"]["y"] * UNIT)
        for m in info.get("marshalLights", [])
    )

    # Telemetry: DRS zones and the reference trace, mapped onto our s grid.
    t_car = np.array([ts(c["date"]) for c in car])
    car_s = np.array([s_at(*pos_at(t)[:2]) for t in t_car])
    in_lap = (t_car >= t0) & (t_car <= t1)
    drs = np.array([c.get("drs") or 0 for c in car]) >= 10
    zones = []
    run_start = None
    for k in np.flatnonzero(in_lap):
        if drs[k] and run_start is None:
            run_start = car_s[k]
        elif not drs[k] and run_start is not None:
            zones.append({"start": float(run_start), "end": float(car_s[k])})
            run_start = None
    if run_start is not None:
        zones.append({"start": float(run_start), "end": float(car_s[np.flatnonzero(in_lap)[-1]])})

    # A zone that spans the start/finish line shows up as two pieces: join them (start > end = wraps).
    if len(zones) >= 2 and zones[0]["start"] < 60 and zones[-1]["end"] >= length - 60:
        zones[0]["start"] = zones[-1]["start"]
        zones.pop()

    idx = np.flatnonzero(in_lap)
    order = idx[np.argsort(car_s[idx])]
    ref_s = np.arange(0.0, length, REF_STEP_M)

    def ref(key: str, scale: float = 1.0) -> list[float]:
        vals = np.array([float(car[k].get(key) or 0) for k in order]) * scale
        out = np.interp(ref_s, car_s[order], vals, period=length)
        return [round(float(v), 2) for v in out]

    track = {
        "id": args.id,
        "name": args.name,
        "country": args.country,
        "event": f"{args.year} {session['country_name']} qualifying",
        "source": f"OpenF1 session {skey} fastest lap + MultiViewer circuit {session['circuit_key']}",
        "timeOfDay": args.time_of_day,
        "lengthM": round(length, 1),
        "stepM": round(step, 4),
        "widthM": args.width,
        "rotationDeg": float(info.get("rotation", 0)),
        "elevationRangeM": round(float(pts[:, 2].max()), 1),
        "pitLossS": info.get("pitLoss"),
        "sectors": sectors,
        "corners": corners,
        "drsZones": zones,
        "marshalPosts": marshal_posts,
        "reference": {
            "lapTimeS": round(lap_time, 3),
            "stepM": REF_STEP_M,
            "speedKph": ref("speed"),
            "throttle": ref("throttle", 0.01),
            "brake": ref("brake", 0.01),
        },
        "points": [[round(float(x), 2), round(float(y), 2), round(float(z), 2)] for x, y, z in pts],
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{args.id}.json"
    out.write_text(json.dumps(track, separators=(",", ":")), encoding="utf-8")
    print(
        f"{args.id}: {length:.0f} m, {len(pts)} pts, {len(corners)} corners, {len(zones)} DRS zones, "
        f"{len(marshal_posts)} marshal posts, elevation {pts[:, 2].max():.1f} m, "
        f"ref lap {lap_time:.3f}s, sectors {sectors} -> {out.name}"
    )


if __name__ == "__main__":
    main()
