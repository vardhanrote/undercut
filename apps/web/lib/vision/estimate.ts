/**
 * From boxes to race numbers: distance from box height with known camera settings, gap in
 * seconds, closing rate, and which car it is from its livery colour. Pure, unit-tested.
 */

/** Focal length in pixels for a vertical field of view over an image `heightPx` tall. */
export function focalPx(fovDeg: number, heightPx: number): number {
  return heightPx / 2 / Math.tan(((fovDeg / 2) * Math.PI) / 180);
}

/**
 * Pinhole distance: an object `objectM` tall that spans `boxPx` pixels is f * H / h metres away.
 * The sensor cameras sit level at about car height, so the box height is close to the car's.
 */
export function distanceFromHeight(boxPx: number, fovDeg: number, imageHeightPx: number, objectM: number): number {
  return (focalPx(fovDeg, imageHeightPx) * objectM) / Math.max(1, boxPx);
}

/** Time gap: how long the following car takes to cover the distance at its speed. */
export function gapSeconds(distanceM: number, speedMps: number): number {
  return distanceM / Math.max(15, speedMps);
}

/**
 * A closing speed in m/s (positive = the gap shrinks) as seconds gained per lap, the unit the
 * timing screen and the tactical layer use.
 */
export function closingSPerLap(closingMps: number, speedMps: number, lapS: number): number {
  return (closingMps / Math.max(15, speedMps)) * lapS;
}

export interface LiveryCandidate {
  code: string;
  /** Primary livery colour, '#RRGGBB'. */
  hex: string;
}

function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Chromaticity (colour without brightness) plus a little lightness, so that sun and shade on
 * the same paint still match, while white and grey cars stay apart.
 */
function signature([r, g, b]: [number, number, number]): [number, number, number] {
  const sum = r + g + b + 1e-6;
  return [r / sum, g / sum, (sum / 765) * 0.35];
}

/**
 * Which candidate's livery is nearest to the observed colour. `margin` is how much nearer than
 * the runner-up (0 when there is only one candidate): small margins mean "not sure".
 */
export function matchLivery(observed: [number, number, number], candidates: readonly LiveryCandidate[]): { code: string; margin: number } | null {
  if (candidates.length === 0) return null;
  const o = signature(observed);
  const scored = candidates
    .map((c) => {
      const s = signature(rgbOf(c.hex));
      return { code: c.code, d: Math.hypot(o[0] - s[0], o[1] - s[1], o[2] - s[2]) };
    })
    .sort((a, b) => a.d - b.d);
  const best = scored[0]!;
  const next = scored[1];
  return { code: best.code, margin: next ? next.d - best.d : 0 };
}
