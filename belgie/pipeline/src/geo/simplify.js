/**
 * Line and ring simplification (Douglas-Peucker, tolerance in metres) and coordinate rounding.
 * Nothing here changes its input.
 */

const M_PER_DEG_LAT = 111_320;
const DEG = Math.PI / 180;
const COORD_FACTOR = 1e5;
const MIN_RING_POINTS = 4;
const DEFAULT_THIN_START_M = 5;
const THIN_GIVE_UP_M = 1e6;

/** @param {number} value */
export function round5(value) {
  return Math.round(value * COORD_FACTOR) / COORD_FACTOR;
}

/**
 * Round every point to 5 decimals (~1 m) and drop points that became equal to their predecessor.
 * @param {number[][]} line
 * @returns {[number, number][]}
 */
export function roundLine(line) {
  /** @type {[number, number][]} */
  const out = [];
  for (const [lon, lat] of line) {
    const x = round5(lon);
    const y = round5(lat);
    const prev = out[out.length - 1];
    if (prev && prev[0] === x && prev[1] === y) continue;
    out.push([x, y]);
  }
  return out;
}

/**
 * Squared distance in m² from `p` to the segment `a`–`b`, in a local metric plane.
 * @param {number[]} p @param {number[]} a @param {number[]} b @param {number} kx metres per degree of longitude
 */
function segmentDistanceSq(p, a, b, kx) {
  const ax = a[0] * kx;
  const ay = a[1] * M_PER_DEG_LAT;
  const dx = b[0] * kx - ax;
  const dy = b[1] * M_PER_DEG_LAT - ay;
  const px = p[0] * kx - ax;
  const py = p[1] * M_PER_DEG_LAT - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSq));
  const ex = px - t * dx;
  const ey = py - t * dy;
  return ex * ex + ey * ey;
}

/**
 * Douglas-Peucker without recursion (zone outlines can have thousands of points).
 * @param {number[][]} line
 * @param {number} toleranceM
 * @returns {number[][]} a new list holding a subset of the input points
 */
export function simplifyLine(line, toleranceM) {
  if (line.length <= 2) return [...line];
  const kx = M_PER_DEG_LAT * Math.cos(line[0][1] * DEG);
  const toleranceSq = toleranceM * toleranceM;
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  /** @type {[number, number][]} */
  const stack = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [first, last] = /** @type {[number, number]} */ (stack.pop());
    let worst = -1;
    let worstSq = toleranceSq;
    for (let i = first + 1; i < last; i++) {
      const dSq = segmentDistanceSq(line[i], line[first], line[last], kx);
      if (dSq > worstSq) {
        worst = i;
        worstSq = dSq;
      }
    }
    if (worst === -1) continue;
    keep[worst] = 1;
    stack.push([first, worst], [worst, last]);
  }
  return line.filter((_, i) => keep[i] === 1);
}

/**
 * Simplify a closed ring. The ring is cut at the point farthest from its start so both halves
 * have a real chord, and a ring that would collapse below four points is returned unsimplified.
 * @param {number[][]} ring   closed (first point equals last)
 * @param {number} toleranceM
 * @returns {number[][]}
 */
export function simplifyRing(ring, toleranceM) {
  if (ring.length <= MIN_RING_POINTS) return [...ring];
  const kx = M_PER_DEG_LAT * Math.cos(ring[0][1] * DEG);
  let far = 0;
  let farSq = -1;
  for (let i = 1; i < ring.length - 1; i++) {
    const dSq = segmentDistanceSq(ring[i], ring[0], ring[0], kx);
    if (dSq > farSq) {
      far = i;
      farSq = dSq;
    }
  }
  const head = simplifyLine(ring.slice(0, far + 1), toleranceM);
  const tail = simplifyLine(ring.slice(far), toleranceM);
  const out = [...head, ...tail.slice(1)];
  return out.length >= MIN_RING_POINTS ? out : [...ring];
}

/**
 * Reduce a line to at most `max` points by raising the tolerance step by step; the first and the
 * last point always survive.
 * @param {number[][]} line
 * @param {number} max
 * @param {number} [startToleranceM]
 * @returns {number[][]}
 */
export function thinToMax(line, max, startToleranceM = DEFAULT_THIN_START_M) {
  let out = [...line];
  for (let tolerance = startToleranceM; out.length > max && tolerance < THIN_GIVE_UP_M; tolerance *= 2) {
    out = simplifyLine(line, tolerance);
  }
  return out;
}
