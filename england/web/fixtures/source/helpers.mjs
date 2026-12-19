/**
 * Shared helpers for the fixture generator (web/scripts/make-fixtures.mjs).
 * Deterministic: no clock reads, no randomness. Times are truncated to whole minutes and written
 * as the England pipeline writes them (`2026-09-09T12:00:00Z`, england/pipeline/src/time.js
 * toMinuteIso); geometry coordinates are rounded to 5 decimals.
 */
import { createHash } from 'node:crypto';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** england/pipeline/src/output.js DETAIL_SHARDS. */
export const DETAIL_SHARDS = 8;
/** ONS region codes plus `_` (no region), as england/pipeline/src/output.js REGION_CODES. */
export const REGION_CODES = ['E12000001', 'E12000002', 'E12000003', 'E12000004', 'E12000005', 'E12000006', 'E12000007', 'E12000008', 'E12000009', '_'];
export const REGIONS = {
  E12000001: 'North East',
  E12000002: 'North West',
  E12000003: 'Yorkshire and The Humber',
  E12000004: 'East Midlands',
  E12000005: 'West Midlands',
  E12000006: 'East of England',
  E12000007: 'London',
  E12000008: 'South East',
  E12000009: 'South West',
};

/**
 * The areas the fixture items lie in, copied from england/pipeline/static/areas.json
 * (fixtures.test.mjs checks that they still match the registry).
 */
export const AREAS = {
  kent: { name: 'Kent', slug: 'kent', region: 'E12000008' },
  leeds: { name: 'Leeds', slug: 'leeds', region: 'E12000003' },
  shropshire: { name: 'Shropshire', slug: 'shropshire', region: 'E12000005' },
  westminster: { name: 'Westminster', slug: 'westminster', region: 'E12000007' },
  southwark: { name: 'Southwark', slug: 'southwark', region: 'E12000007' },
  norfolk: { name: 'Norfolk', slug: 'norfolk', region: 'E12000006' },
  suffolk: { name: 'Suffolk', slug: 'suffolk', region: 'E12000006' },
  devon: { name: 'Devon', slug: 'devon', region: 'E12000009' },
  durham: { name: 'County Durham', slug: 'county-durham', region: 'E12000001' },
};

/**
 * Road pages of england/pipeline/static/roads.json that fixture items lie on. Like the pipeline,
 * the generator writes a road file only for a road of the registry: an item on the A28 or on
 * TfL's A3211 has its road on the item, but no road page.
 */
export const REGISTRY_ROADS = new Set(['a1-m', 'a14', 'a2', 'a38', 'a5', 'm20', 'm25', 'm4']);

/** ISO 8601 UTC, truncated to whole minutes, as the pipeline writes it ("…T12:00:00Z"). */
export function iso(ms) {
  return new Date(Math.floor(ms / MIN) * MIN).toISOString().replace('.000Z', 'Z');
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
  timeZone: 'Europe/London',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});

/** Wall-clock parts in Europe/London (mirrors web/src/data/time.ts). */
export function zonedParts(ms) {
  const p = partsFmt.formatToParts(new Date(ms));
  const get = (t) => Number(p.find((x) => x.type === t)?.value ?? '0');
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}

/** Epoch ms for a wall-clock time in Europe/London (two-pass DST correction). */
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
 * A London wall-clock time `days` calendar days after the London date of `baseMs`:
 * `london(now, 1, 20)` is tomorrow 20:00 London, whatever the offset that day.
 */
export function london(baseMs, days, hour = 0, minute = 0) {
  const p = zonedParts(baseMs);
  return zonedToMs(p.year, p.month, p.day + days, hour, minute);
}

/**
 * `count` consecutive nights [fromHour → toHour next day] in London time, starting `firstDay`
 * days after the London date of `baseMs`, as epoch-ms pairs. Wall-clock stable across a DST
 * switch by construction.
 */
export function nightlyPeriods(baseMs, firstDay, count, fromHour, toHour) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push([london(baseMs, firstDay + i, fromHour), london(baseMs, firstDay + i + 1, toHour)]);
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

/** Same midpoint rule as web/src/data/filter.ts midpointOf(). */
export function midpointOf(geometry) {
  if (geometry.type === 'Point') return geometry.coordinates;
  const coords = geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat();
  return coords[Math.floor(coords.length / 2)];
}

/** Same rule as web/src/data/types.ts slugify(): "A1(M)" → "a1-m", "County Durham" → "county-durham". */
export function slugify(input) {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
