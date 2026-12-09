/**
 * Shared helpers for the fixture generator (belgie/web/scripts/make-fixtures.mjs).
 * Deterministic: no clock reads, no randomness. Times are truncated to whole minutes and
 * geometry coordinates rounded to 5 decimals, exactly as the pipeline writes them.
 *
 * The province table lives here on purpose (not imported from src/data/types.ts): the fixtures
 * are the data side of the contract and must not follow a mistake in the frontend.
 */
import { createHash } from 'node:crypto';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const DETAIL_SHARDS = 32;
/** The five Flemish provinces (ISO 3166-2). An item without a province goes to `_`. */
export const PROVINCES = {
  'BE-VAN': 'Antwerpen',
  'BE-VLI': 'Limburg',
  'BE-VOV': 'Oost-Vlaanderen',
  'BE-VBR': 'Vlaams-Brabant',
  'BE-VWV': 'West-Vlaanderen',
};
export const PROVINCE_CODES = [...Object.keys(PROVINCES), '_'];

/** ISO 8601 UTC, truncated to whole minutes (the contract format). */
export function iso(ms) {
  return `${new Date(ms).toISOString().slice(0, 16)}Z`;
}

export function sha1(data) {
  return createHash('sha1').update(data).digest('hex');
}

export function shardOf(id) {
  return Number.parseInt(sha1(id).slice(0, 8), 16) % DETAIL_SHARDS;
}

export function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

/** Drops undefined/null values so the JSON matches the pipeline output ("nulls are omitted"). */
export function compact(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Brussels',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});

/** Wall-clock parts in Europe/Brussels (the clock of the site, see src/data/time.ts). */
export function zonedParts(ms) {
  const p = partsFmt.formatToParts(new Date(ms));
  const get = (t) => Number(p.find((x) => x.type === t)?.value ?? '0');
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}

/** Epoch ms for a wall-clock time in Europe/Brussels (two-pass DST correction). */
export function zonedToMs(year, month, day, hour = 0, minute = 0) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let ms = guess;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(ms);
    ms += guess - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return ms;
}

/**
 * `count` consecutive nights [fromHour → toHour next day] in local time, starting on the
 * local date of `firstNightMs`. Wall-clock stable across a DST switch by construction.
 */
export function nightlyPeriods(firstNightMs, count, fromHour, toHour) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = zonedParts(firstNightMs + i * DAY);
    const start = zonedToMs(p.year, p.month, p.day, fromHour);
    const end = zonedToMs(p.year, p.month, p.day + 1, toHour);
    out.push([iso(start), iso(end)]);
  }
  return out;
}

export function line(coords) {
  return { type: 'LineString', coordinates: coords.map(([x, y]) => [round5(x), round5(y)]) };
}

export function multiline(parts) {
  return { type: 'MultiLineString', coordinates: parts.map((c) => c.map(([x, y]) => [round5(x), round5(y)])) };
}

export function point(lon, lat) {
  return { type: 'Point', coordinates: [round5(lon), round5(lat)] };
}

/** Same midpoint rule as src/data/filter.ts midpointOf(). */
export function midpointOf(geometry) {
  const coords =
    geometry.type === 'Point'
      ? [geometry.coordinates]
      : geometry.type === 'LineString'
        ? geometry.coordinates
        : geometry.coordinates.flat();
  if (geometry.type === 'Point') return coords[0];
  return coords[Math.floor(coords.length / 2)];
}


/* ------------------------------ contract v3 helpers ------------------------------ */

/** Same rule as src/data/types.ts slugify(): lowercase, diacritics stripped, [^a-z0-9] → "-". */
export function slugify(input) {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * "E40" → "E40", "R 1" → "R1"; null when not a road number. Belgian road letters: E (motorway
 * with an E-number), A (motorway without), R (ring), N (gewestweg).
 */
export function roadKey(road) {
  const m = /^([EARN])\s*0*(\d{1,3})/i.exec((road ?? '').trim());
  return m ? `${m[1].toUpperCase()}${Number(m[2])}` : null;
}

const VEHICLES = new Set(['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'other']);
const HINDER_SUBS = new Set(['laneClosures', 'narrowLanes', 'speedRestrictionInOperation', 'contraflow']);

/** Precedence, strongest first. */
const IMPACT_ORDER = ['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'];

/** Contract v4: with a timeline the item's `imp` is its heaviest stretch. */
function heaviestOf(tl) {
  return tl.reduce((best, [, , imp]) => (IMPACT_ORDER.indexOf(imp) < IMPACT_ORDER.indexOf(best) ? imp : best), 'onbekend');
}

/** Contract v4: everyone the item concerns in any stretch with an effect; undefined = all traffic. */
function concernedOf(tl) {
  const acting = tl.filter(([, , imp]) => imp !== 'geen');
  if (acting.length === 0 || acting.some(([, , , veh]) => !veh || veh.length === 0)) return undefined;
  return [...new Set(acting.flatMap(([, , , veh]) => veh))].sort();
}

/**
 * GIPOD consequence → verdict, the table of belgie/README.md ("GIPOD → item"). The third column
 * says whom the consequence concerns: all motorised traffic, lorries only, or cyclists only.
 */
const GEVOLG_RULES = [
  [/^geen doorgang voor fietsers/i, 'dicht', 'bicycle'],
  [/^beperkte doorgang voor fietsers/i, 'hinder', 'bicycle'],
  [/^geen doorgang voor gemotoriseerd verkeer/i, 'dicht', 'motor'],
  [/^afgesloten in 1 rijrichting/i, 'rijbaan', 'motor'],
  [/^(beperkte doorgang|wisselend verkeer|snelheidsbeperking)/i, 'hinder', 'motor'],
  [/^(hoogte|breedte|gewichts)beperking/i, 'hinder', 'lorry'],
];

function heaviestImp(imps) {
  return imps.reduce((best, imp) => (IMPACT_ORDER.indexOf(imp) < IMPACT_ORDER.indexOf(best) ? imp : best), 'onbekend');
}

/**
 * Verdict of a GIPOD `gevolg` text (several consequences are joined with "; "): the heaviest
 * consequence for motorised traffic wins; without one the item concerns lorries or cyclists only.
 * A wording outside the table is `onbekend`.
 */
export function gevolgVerdict(gevolg) {
  const known = gevolg.split(';').map((part) => GEVOLG_RULES.find(([re]) => re.test(part.trim()))).filter(Boolean);
  const of = (who) => known.filter(([, , w]) => w === who).map(([, imp]) => imp);
  if (known.length === 0) return { imp: 'onbekend' };
  if (of('motor').length > 0) return { imp: heaviestImp([...of('motor'), ...of('lorry')]) };
  if (of('lorry').length > 0) return { imp: 'hinder', veh: ['lorry'] };
  return { imp: heaviestImp(of('bicycle')), veh: ['bicycle', 'moped'] };
}

/**
 * Impact verdict of a fixture spec, by the rules of belgie/README.md ("Item mapping"). An
 * explicit `spec.imp` wins, then the timeline, then the GIPOD consequence text.
 */
export function impactOf(spec) {
  if (spec.imp) return spec.imp;
  if (spec.d?.tl) return heaviestOf(spec.d.tl);
  if (spec.d?.gevolg) return gevolgVerdict(spec.d.gevolg).imp;
  if (spec.cat === 'file' || spec.cat === 'incident') return 'hinder';
  if (spec.sub === 'roadClosed') return 'dicht';
  // Verkeerscentrum: one carriageway of a numbered road is closed; a street has only one.
  if (spec.sub === 'carriagewayClosures') return spec.roadType && spec.roadType !== 'lokaal' ? 'rijbaan' : 'dicht';
  if (spec.closed) return 'dicht';
  const d = spec.d ?? {};
  if ((d.lanes && d.lanes.closed > 0) || d.speed || HINDER_SUBS.has(spec.sub)) return 'hinder';
  if (d.delay && d.delay !== 'negligible') return 'hinder';
  if (spec.cat === 'evenement' || spec.cat === 'overig') return 'geen';
  return 'onbekend';
}

/**
 * Vehicle groups of a spec: explicit `veh`, else the timeline, else the GIPOD consequence text,
 * else the contract groups found in `d.vehicles`.
 */
export function vehiclesOf(spec) {
  if (!spec.veh && spec.d?.tl) return concernedOf(spec.d.tl);
  if (!spec.veh && spec.d?.gevolg) return gevolgVerdict(spec.d.gevolg).veh;
  const raw = spec.veh ?? spec.d?.vehicles ?? [];
  const out = [...new Set(raw.filter((v) => VEHICLES.has(v)))];
  return out.length > 0 ? out : undefined;
}
