/**
 * Belgian Lambert 72 (EPSG:31370) → WGS84 (EPSG:4326), without a projection library.
 *
 * Two steps: the inverse Lambert Conformal Conic projection (two standard parallels) on the
 * International 1924 (Hayford) ellipsoid gives BD72 latitude/longitude; a 7-parameter Helmert
 * transformation then moves BD72 to WGS84. Skipping the second step leaves every point about
 * 100 m off, which would put a motorway measure on the parallel road.
 *
 * Parameters: EPSG:31370 (projection) and EPSG:15929 "BD72 to WGS 84 (3)" (datum shift, coordinate
 * frame rotation, stated accuracy 1 m), both as published by NGI/IGN Belgium in the EPSG registry.
 * Checked against the geolocation service of Digitaal Vlaanderen: under 1 m in all five provinces
 * (test/lambert72.test.js).
 */

const DEG = Math.PI / 180;
const ARCSEC = DEG / 3600;

/** International 1924 (Hayford), the ellipsoid of BD72. */
const HAYFORD = Object.freeze({ a: 6378388, f: 1 / 297 });
const WGS84 = Object.freeze({ a: 6378137, f: 1 / 298.257223563 });

/** EPSG:31370 projection parameters. */
const STANDARD_PARALLEL_1 = (49 + 50 / 60 + 0.00204 / 3600) * DEG;
const STANDARD_PARALLEL_2 = (51 + 10 / 60 + 0.00204 / 3600) * DEG;
const CENTRAL_MERIDIAN = (4 + 22 / 60 + 2.952 / 3600) * DEG;
const FALSE_EASTING = 150000.013;
const FALSE_NORTHING = 5400088.438;

/** EPSG:15929 BD72 → WGS84, coordinate frame rotation (EPSG method 9607). */
const HELMERT = Object.freeze({
  tx: -106.8686,
  ty: 52.2978,
  tz: -103.7239,
  rx: -0.3366 * ARCSEC,
  ry: 0.457 * ARCSEC,
  rz: -1.8422 * ARCSEC,
  scale: 1 - 1.2747e-6,
});

const LATITUDE_ITERATIONS = 8;
const DECIMALS = 1e5;

/** The rectangle Lambert 72 coordinates of Belgium fall in (metres), with a wide margin. */
const X_RANGE = Object.freeze([0, 320_000]);
const Y_RANGE = Object.freeze([0, 270_000]);

/** @param {{ a: number, f: number }} ellipsoid */
function eccentricitySquared(ellipsoid) {
  return 2 * ellipsoid.f - ellipsoid.f * ellipsoid.f;
}

const E2 = eccentricitySquared(HAYFORD);
const E = Math.sqrt(E2);

/** @param {number} phi */
function coneM(phi) {
  return Math.cos(phi) / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
}

/** @param {number} phi */
function coneT(phi) {
  const es = E * Math.sin(phi);
  return Math.tan(Math.PI / 4 - phi / 2) / ((1 - es) / (1 + es)) ** (E / 2);
}

const CONE_N =
  (Math.log(coneM(STANDARD_PARALLEL_1)) - Math.log(coneM(STANDARD_PARALLEL_2))) /
  (Math.log(coneT(STANDARD_PARALLEL_1)) - Math.log(coneT(STANDARD_PARALLEL_2)));
const CONE_F = coneM(STANDARD_PARALLEL_1) / (CONE_N * coneT(STANDARD_PARALLEL_1) ** CONE_N);

/**
 * Inverse projection: Lambert 72 metres → BD72 latitude/longitude in radians. The latitude of
 * origin is the pole, so the radius of the origin parallel is zero and drops out.
 * @param {number} x
 * @param {number} y
 * @returns {{ phi: number, lambda: number }}
 */
function unproject(x, y) {
  const dx = x - FALSE_EASTING;
  const dy = FALSE_NORTHING - y;
  const rho = Math.hypot(dx, dy);
  const t = (rho / (HAYFORD.a * CONE_F)) ** (1 / CONE_N);
  const lambda = Math.atan2(dx, dy) / CONE_N + CENTRAL_MERIDIAN;
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < LATITUDE_ITERATIONS; i++) {
    const es = E * Math.sin(phi);
    phi = Math.PI / 2 - 2 * Math.atan(t * ((1 - es) / (1 + es)) ** (E / 2));
  }
  return { phi, lambda };
}

/**
 * @param {number} phi
 * @param {number} lambda
 * @param {{ a: number, f: number }} ellipsoid
 * @returns {[number, number, number]}
 */
function toGeocentric(phi, lambda, ellipsoid) {
  const e2 = eccentricitySquared(ellipsoid);
  const nu = ellipsoid.a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  return [nu * Math.cos(phi) * Math.cos(lambda), nu * Math.cos(phi) * Math.sin(lambda), nu * (1 - e2) * Math.sin(phi)];
}

/**
 * @param {[number, number, number]} xyz
 * @param {{ a: number, f: number }} ellipsoid
 * @returns {{ phi: number, lambda: number }}
 */
function fromGeocentric([x, y, z], ellipsoid) {
  const e2 = eccentricitySquared(ellipsoid);
  const p = Math.hypot(x, y);
  let phi = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < LATITUDE_ITERATIONS; i++) {
    const nu = ellipsoid.a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
    phi = Math.atan2(z + e2 * nu * Math.sin(phi), p);
  }
  return { phi, lambda: Math.atan2(y, x) };
}

/** @param {[number, number, number]} xyz @returns {[number, number, number]} */
function helmert([x, y, z]) {
  const { tx, ty, tz, rx, ry, rz, scale } = HELMERT;
  return [tx + scale * (x + rz * y - ry * z), ty + scale * (-rz * x + y + rx * z), tz + scale * (ry * x - rx * y + z)];
}

/**
 * @param {number} x   Lambert 72 easting in metres
 * @param {number} y   Lambert 72 northing in metres
 * @returns {[number, number]} [lon, lat] in WGS84 degrees, unrounded
 */
export function lambert72ToWgs84(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError('Lambert 72 coordinates must be finite numbers');
  const bd72 = unproject(x, y);
  const wgs = fromGeocentric(helmert(toGeocentric(bd72.phi, bd72.lambda, HAYFORD)), WGS84);
  return [wgs.lambda / DEG, wgs.phi / DEG];
}

/**
 * True when a coordinate pair is Lambert 72 metres rather than degrees. The Verkeerscentrum feed
 * puts Lambert values in the `latitude` / `longitude` elements of `pointByCoordinates`.
 * @param {number} x
 * @param {number} y
 */
export function looksLikeLambert72(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (Math.abs(x) <= 180 && Math.abs(y) <= 180) return false;
  return x >= X_RANGE[0] && x <= X_RANGE[1] && y >= Y_RANGE[0] && y <= Y_RANGE[1];
}

/**
 * `gml:posList` with `srsName="EPSG:31370"`: "x y x y …" (easting first). Pairs with a value that
 * is not a number are skipped.
 * @param {string} posList
 * @returns {[number, number][]} Lambert 72 pairs, unconverted
 */
export function parseLambertPosList(posList) {
  const nums = posList.trim().split(/\s+/).map(Number);
  /** @type {[number, number][]} */
  const out = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i];
    const y = nums[i + 1];
    if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}

/** @param {number} n */
export function round5(n) {
  return Math.round(n * DECIMALS) / DECIMALS;
}

/**
 * @param {number} x
 * @param {number} y
 * @returns {[number, number]} [lon, lat] in WGS84, 5 decimals
 */
export function pointToWgs84(x, y) {
  const [lon, lat] = lambert72ToWgs84(x, y);
  return [round5(lon), round5(lat)];
}

/**
 * A Lambert 72 line as a WGS84 line: 5 decimals, consecutive vertices that round to the same
 * point removed. Returns a new array.
 * @param {readonly (readonly number[])[]} line   [[x, y, …], …]; extra ordinates (z, m) are ignored
 * @returns {[number, number][]}
 */
export function lineToWgs84(line) {
  /** @type {[number, number][]} */
  const out = [];
  for (const c of line) {
    if (!Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    const p = pointToWgs84(c[0], c[1]);
    const prev = out[out.length - 1];
    if (prev && prev[0] === p[0] && prev[1] === p[1]) continue;
    out.push(p);
  }
  return out;
}
