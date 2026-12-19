/**
 * British National Grid (EPSG:27700, eastings and northings in metres) → WGS84 [lon, lat].
 *
 * Two steps, both from Ordnance Survey's "A guide to coordinate systems in Great Britain":
 *   1. the inverse Transverse Mercator projection on the Airy 1830 ellipsoid (annexe C), which
 *      gives latitude and longitude in the OSGB36 datum;
 *   2. the 7-parameter Helmert shift OSGB36 → WGS84 (section 6.6), good to about 5 metres.
 * OSTN15, the grid-based transformation, is good to centimetres but needs a 10 MB table; for a
 * line on a road map 5 metres is invisible.
 */

const DEG = Math.PI / 180;
const ARCSEC = DEG / 3600;

/** Airy 1830, the ellipsoid of OSGB36. */
const AIRY = Object.freeze({ a: 6377563.396, b: 6356256.909 });
/** GRS80, the ellipsoid of WGS84 for this purpose. */
const GRS80 = Object.freeze({ a: 6378137.0, b: 6356752.3141 });

/** National Grid projection constants. */
const F0 = 0.9996012717;
const LAT0 = 49 * DEG;
const LON0 = -2 * DEG;
const E0 = 400000;
const N0 = -100000;

/** Helmert OSGB36 → WGS84: translations in metres, scale in parts per million, rotations in arcseconds. */
const HELMERT = Object.freeze({ tx: 446.448, ty: -125.157, tz: 542.06, s: -20.4894, rx: 0.1502, ry: 0.247, rz: 0.8421 });

/** The national grid covers 0–700 km east and 0–1,300 km north of its false origin. */
const GRID_MAX_E = 700000;
const GRID_MAX_N = 1300000;

/**
 * West, south, east, north of England in WGS84, Isles of Scilly included. It also holds Wales
 * and the Isle of Man: the sources are English already, the box only stops broken coordinates.
 */
export const ENGLAND_BBOX = Object.freeze([-6.5, 49.8, 1.8, 55.85]);
/** North of this latitude the mainland starts at Land's End, east of the Irish coast. */
const SCILLY_NORTH = 50.3;
const MAINLAND_WEST = -5.8;

const DECIMALS = 1e5;

/** @param {number} n */
function round5(n) {
  return Math.round(n * DECIMALS) / DECIMALS;
}

/**
 * Meridional arc from the true origin to latitude `lat` (annexe C, equation C3).
 * @param {number} lat  radians
 */
function meridionalArc(lat) {
  const { a, b } = AIRY;
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n2 * n;
  const dLat = lat - LAT0;
  const sLat = lat + LAT0;
  return (
    b *
    F0 *
    ((1 + n + (5 / 4) * n2 + (5 / 4) * n3) * dLat -
      (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(dLat) * Math.cos(sLat) +
      ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * dLat) * Math.cos(2 * sLat) -
      (35 / 24) * n3 * Math.sin(3 * dLat) * Math.cos(3 * sLat))
  );
}

/**
 * Grid reference → latitude and longitude in degrees on the OSGB36 datum (no datum shift).
 * @param {number} easting
 * @param {number} northing
 * @returns {{ lat: number, lon: number }}
 */
export function bngToOsgb36(easting, northing) {
  const { a, b } = AIRY;
  const e2 = 1 - (b * b) / (a * a);

  let lat = LAT0;
  let m = 0;
  // Converges in a handful of rounds; the cap only guards against a non-finite input.
  for (let i = 0; i < 20; i++) {
    lat = (northing - N0 - m) / (a * F0) + lat;
    m = meridionalArc(lat);
    if (Math.abs(northing - N0 - m) < 0.00001) break;
  }

  const sin = Math.sin(lat);
  const cos = Math.cos(lat);
  const tan = Math.tan(lat);
  const tan2 = tan * tan;
  const tan4 = tan2 * tan2;
  const tan6 = tan4 * tan2;
  const sec = 1 / cos;
  const nu = (a * F0) / Math.sqrt(1 - e2 * sin * sin);
  const rho = (a * F0 * (1 - e2)) / (1 - e2 * sin * sin) ** 1.5;
  const eta2 = nu / rho - 1;

  const vii = tan / (2 * rho * nu);
  const viii = (tan / (24 * rho * nu ** 3)) * (5 + 3 * tan2 + eta2 - 9 * tan2 * eta2);
  const ix = (tan / (720 * rho * nu ** 5)) * (61 + 90 * tan2 + 45 * tan4);
  const x = sec / nu;
  const xi = (sec / (6 * nu ** 3)) * (nu / rho + 2 * tan2);
  const xii = (sec / (120 * nu ** 5)) * (5 + 28 * tan2 + 24 * tan4);
  const xiia = (sec / (5040 * nu ** 7)) * (61 + 662 * tan2 + 1320 * tan4 + 720 * tan6);

  const dE = easting - E0;
  const outLat = lat - vii * dE ** 2 + viii * dE ** 4 - ix * dE ** 6;
  const outLon = LON0 + x * dE - xi * dE ** 3 + xii * dE ** 5 - xiia * dE ** 7;
  return { lat: outLat / DEG, lon: outLon / DEG };
}

/**
 * @param {number} lat  radians
 * @param {number} lon  radians
 * @param {{ a: number, b: number }} ellipsoid
 * @returns {[number, number, number]}
 */
function toCartesian(lat, lon, ellipsoid) {
  const { a, b } = ellipsoid;
  const e2 = 1 - (b * b) / (a * a);
  const sin = Math.sin(lat);
  const nu = a / Math.sqrt(1 - e2 * sin * sin);
  return [nu * Math.cos(lat) * Math.cos(lon), nu * Math.cos(lat) * Math.sin(lon), nu * (1 - e2) * sin];
}

/**
 * @param {[number, number, number]} xyz
 * @param {{ a: number, b: number }} ellipsoid
 * @returns {{ lat: number, lon: number }}  radians
 */
function fromCartesian([x, y, z], ellipsoid) {
  const { a, b } = ellipsoid;
  const e2 = 1 - (b * b) / (a * a);
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 10; i++) {
    const sin = Math.sin(lat);
    const nu = a / Math.sqrt(1 - e2 * sin * sin);
    const next = Math.atan2(z + e2 * nu * sin, p);
    if (Math.abs(next - lat) < 1e-12) {
      lat = next;
      break;
    }
    lat = next;
  }
  return { lat, lon: Math.atan2(y, x) };
}

/**
 * Grid reference → WGS84 `[lon, lat]`, five decimals. Null when the input is not a point on the
 * national grid (not finite, negative, or beyond the grid), so a swapped or broken coordinate
 * never lands on the map.
 * @param {number} easting
 * @param {number} northing
 * @returns {[number, number] | null}
 */
export function bngToWgs84(easting, northing) {
  if (!Number.isFinite(easting) || !Number.isFinite(northing)) return null;
  if (easting < 0 || easting > GRID_MAX_E || northing < 0 || northing > GRID_MAX_N) return null;
  // A longitude/latitude pair read as a grid reference lies within 100 m of the false origin,
  // far out in the Atlantic south-west of the Isles of Scilly.
  if (easting < 1000 && northing < 1000) return null;

  const osgb = bngToOsgb36(easting, northing);
  const [x, y, z] = toCartesian(osgb.lat * DEG, osgb.lon * DEG, AIRY);
  const s = 1 + HELMERT.s * 1e-6;
  const rx = HELMERT.rx * ARCSEC;
  const ry = HELMERT.ry * ARCSEC;
  const rz = HELMERT.rz * ARCSEC;
  /** @type {[number, number, number]} */
  const shifted = [
    HELMERT.tx + s * x - rz * y + ry * z,
    HELMERT.ty + rz * x + s * y - rx * z,
    HELMERT.tz - ry * x + rx * y + s * z,
  ];
  const wgs = fromCartesian(shifted, GRS80);
  return [round5(wgs.lon / DEG), round5(wgs.lat / DEG)];
}

/**
 * True for a WGS84 `[lon, lat]` inside the box around England.
 * @param {readonly [number, number]} coordinate
 */
export function inEngland([lon, lat]) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (lat < ENGLAND_BBOX[1] || lat > ENGLAND_BBOX[3] || lon > ENGLAND_BBOX[2]) return false;
  return lon >= (lat < SCILLY_NORTH ? ENGLAND_BBOX[0] : MAINLAND_WEST);
}
