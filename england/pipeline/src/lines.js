/**
 * Small line helpers shared by the sources. Coordinates are pairs in any flat unit: grid metres
 * for Street Manager, degrees for National Highways and TfL.
 */

/** @typedef {[number, number]} Pair */

/**
 * Douglas-Peucker without recursion: keeps the end points and every point further than
 * `tolerance` from the line between the points kept around it.
 * @param {Pair[]} points
 * @param {number} tolerance  in the unit of the coordinates
 * @returns {Pair[]}
 */
export function simplifyLine(points, tolerance) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  /** @type {[number, number][]} */
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [from, to] = /** @type {[number, number]} */ (stack.pop());
    let worst = -1;
    let worstDistance = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = distanceToSegment(points[i], points[from], points[to]);
      if (d > worstDistance) {
        worst = i;
        worstDistance = d;
      }
    }
    if (worst === -1) continue;
    keep[worst] = 1;
    stack.push([from, worst], [worst, to]);
  }
  return points.filter((_, i) => keep[i] === 1);
}

/**
 * @param {Pair} p @param {Pair} a @param {Pair} b
 * @returns {number}
 */
export function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Short pieces that share end points → as few lines as possible. A piece is turned around when
 * that makes it fit; at a fork one branch goes on and the other starts a line of its own. The
 * outcome does not depend on the order in which the pieces come.
 * @param {Pair[][]} pieces
 * @returns {Pair[][]}
 */
export function joinLines(pieces) {
  const distinct = distinctPieces(pieces);
  /** @type {Map<string, number[]>} */
  const atPoint = new Map();
  distinct.forEach((piece, index) => {
    for (const end of [piece[0], piece[piece.length - 1]]) atPoint.set(keyOf(end), [...(atPoint.get(keyOf(end)) ?? []), index]);
  });
  const used = new Set();

  /** The unused piece that starts or ends at `point`, turned so that it starts there. */
  const nextFrom = (/** @type {Pair} */ point) => {
    const index = (atPoint.get(keyOf(point)) ?? []).find((i) => !used.has(i));
    if (index === undefined) return undefined;
    used.add(index);
    const piece = distinct[index];
    return keyOf(piece[0]) === keyOf(point) ? piece : [...piece].reverse();
  };
  /** @param {Pair[]} line */
  const grow = (line) => {
    let grown = line;
    for (let next = nextFrom(grown[grown.length - 1]); next; next = nextFrom(grown[grown.length - 1])) grown = [...grown, ...next.slice(1)];
    return grown;
  };

  /** @type {Pair[][]} */
  const lines = [];
  distinct.forEach((piece, index) => {
    if (used.has(index)) return;
    used.add(index);
    // First onwards from the end, then backwards from the start; the piece keeps its direction.
    const forward = grow(piece);
    lines.push(grow([...forward].reverse()).reverse());
  });
  return lines;
}

/** @param {Pair} point */
function keyOf(point) {
  return `${point[0]},${point[1]}`;
}

/**
 * Every piece once, in a fixed direction and a fixed order.
 * @param {Pair[][]} pieces
 * @returns {Pair[][]}
 */
function distinctPieces(pieces) {
  /** @type {Map<string, Pair[]>} */
  const byText = new Map();
  for (const piece of pieces) {
    if (piece.length < 2) continue;
    const forward = piece.map(keyOf).join(' ');
    const backward = [...piece].reverse().map(keyOf).join(' ');
    if (forward <= backward) byText.set(forward, piece);
    else byText.set(backward, [...piece].reverse());
  }
  return [...byText.keys()].sort().map((text) => /** @type {Pair[]} */ (byText.get(text)));
}

/**
 * Length of a line in the unit of its coordinates.
 * @param {Pair[]} points
 */
export function lineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

/**
 * The point halfway along the line, measured along it.
 * @param {Pair[]} points
 * @returns {Pair}
 */
export function halfwayPoint(points) {
  let left = lineLength(points) / 2;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const len = Math.hypot(bx - ax, by - ay);
    if (left <= len && len > 0) {
      const t = left / len;
      return [ax + (bx - ax) * t, ay + (by - ay) * t];
    }
    left -= len;
  }
  return points[points.length - 1];
}
