/**
 * Planar line helpers for the road registry: joining the segments of one carriageway into long
 * lines and simplifying them. Everything here works in metres (Lambert 72 or any other planar
 * system); nothing is mutated.
 */

/** Default simplification tolerance, the same as the Dutch road lines: about a pixel at zoom 13. */
export const TOLERANCE_M = 15;

/** Two segment ends closer than this are the same point (AWV cuts a road at every change of manager). */
export const JOIN_GAP_M = 5;

/** @typedef {[number, number]} XY */

/** @param {readonly number[]} a @param {readonly number[]} b */
export function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** @param {readonly (readonly number[])[]} line */
export function lineLength(line) {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distance(line[i - 1], line[i]);
  return total;
}

/**
 * Squared distance from point `p` to the segment `a`–`b`.
 * @param {readonly number[]} p @param {readonly number[]} a @param {readonly number[]} b
 */
export function segmentDistance2(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  const ex = a[0] + t * dx - p[0];
  const ey = a[1] + t * dy - p[1];
  return ex * ex + ey * ey;
}

/**
 * Douglas–Peucker; the first and last point always stay.
 * @template {readonly number[]} P
 * @param {readonly P[]} line
 * @param {number} [toleranceM]
 * @returns {P[]}
 */
export function simplify(line, toleranceM = TOLERANCE_M) {
  if (line.length < 3) return [...line];
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  const tol2 = toleranceM * toleranceM;
  /** @type {[number, number][]} */
  const stack = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [a, b] = /** @type {[number, number]} */ (stack.pop());
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d2 = segmentDistance2(line[i], line[a], line[b]);
      if (d2 > worst) {
        worst = d2;
        at = i;
      }
    }
    if (at >= 0 && worst > tol2) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return line.filter((_, i) => keep[i] === 1);
}

/**
 * Join the segments of one carriageway into as few lines as possible. Each segment is a list of
 * `[x, y, m]` vertices, `m` being the position along the road in kilometres; the result runs with
 * rising `m`. A new line starts wherever the next segment does not begin where the last one ended
 * (a stretch in another region, a gap in the data).
 * @param {readonly (readonly number[])[][]} segments
 * @param {number} [gapM]
 * @returns {XY[][]}
 */
export function chainByMeasure(segments, gapM = JOIN_GAP_M) {
  const rising = segments
    .filter((s) => s.length >= 2)
    .map((s) => (measureOf(s[0]) <= measureOf(s[s.length - 1]) ? s : [...s].reverse()))
    .sort((a, b) => measureOf(a[0]) - measureOf(b[0]) || a[0][0] - b[0][0] || a[0][1] - b[0][1]);
  /** @type {XY[][]} */
  const out = [];
  for (const segment of rising) {
    const points = segment.map((c) => /** @type {XY} */ ([c[0], c[1]]));
    const last = out[out.length - 1];
    if (last && distance(last[last.length - 1], points[0]) <= gapM) out[out.length - 1] = [...last, ...points.slice(1)];
    else out.push(points);
  }
  return out;
}

/** @param {readonly number[]} vertex */
function measureOf(vertex) {
  const m = vertex[2];
  return Number.isFinite(m) ? m : 0;
}

/**
 * The point halfway along a line.
 * @param {readonly XY[]} line
 * @returns {XY}
 */
export function pointAtHalf(line) {
  const half = lineLength(line) / 2;
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const step = distance(line[i - 1], line[i]);
    if (walked + step >= half) {
      const t = step === 0 ? 0 : (half - walked) / step;
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    }
    walked += step;
  }
  return line[line.length - 1];
}
