#!/usr/bin/env node
/**
 * Truth check of the Street Manager items: reads the state (the latest message of every permit)
 * and the published files, works out with rules written apart from `src/street-manager.js` which
 * permits must be on the map and how, and lists every disagreement. Read the lists: each line
 * shows the permit's own fields next to what was published.
 *
 *   node bin/check-sm.js --state <permits.ndjson[.gz]> --out <published folder> [--now <iso>]
 *
 * `--now` defaults to `generated` in the folder's meta.json. The rules (spec §3 and the Street
 * Manager data dictionary): a permit in progress is on the map until 14 days past its end (up to
 * two days at its own impact, marked probable, after that "unclear"); a granted permit from 30 days
 * before its start, and up to three days past a start nobody confirmed; National Highways' own
 * closures come from its feed; works beside the road go to the minor list; a closed public
 * footpath concerns pedestrians only.
 *
 * Exit 0 always; this prints, it does not judge.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readState } from '../src/state.js';
import { isLocalMidnight, londonClock, nextLocalMidnight } from '../src/time.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STATED_LATE_DAYS = 2;
const SHOWN_LATE_DAYS = 14;
const AHEAD_DAYS = 30;
const UNCONFIRMED_DAYS = 3;
const EXAMPLES = 8;

/** Traffic management that narrows or closes the carriageway (data dictionary, tier 1). */
const ON_THE_ROAD = new Set([
  'lane_closure', 'contra_flow', 'multi_way_signals', 'two_way_signals', 'convoy_workings', 'stop_go_boards',
  'priority_working', 'give_and_take', 'temp_obstruction_15_minute_delay',
]);
/** Works beside the carriageway: the per-area minor list, not the map. */
const BESIDE_THE_ROAD = new Set(['some_carriageway_incursion', 'no_carriageway_incursion']);

/**
 * @typedef {{ state: 'active' | 'upcoming', imp: string, cat: string, type: string, prob?: 'probable', overrun?: true, veh?: string[] }} Expected
 * @typedef {{ skip: string }} Skipped
 * @typedef {{ state: 'active' | 'upcoming', imp?: string, cat?: string, sub?: string, prob?: string, veh?: string[], title?: string }} Published
 */

/** @param {string | null | undefined} iso */
const msOf = (iso) => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : undefined;
};

/** A proposed end at midnight or at 23:59 is a date: the works may last that whole day. @param {number} ms */
function endOfPermit(ms) {
  const clock = londonClock(ms);
  return isLocalMidnight(ms) || (clock.hour === 23 && clock.minute === 59) ? nextLocalMidnight(ms) : ms;
}

/**
 * When a permit is on the map, from its own dates. Null when it is not.
 * @param {Record<string, any>} rec @param {number} nowMs
 * @returns {{ state: 'active' | 'upcoming', prob?: 'probable', overrun?: true, late?: number } | Skipped}
 */
function timing(rec, nowMs) {
  const end = msOf(rec.e) === undefined ? undefined : endOfPermit(/** @type {number} */ (msOf(rec.e)));
  if (rec.ws === 'in_progress') {
    if (['cancelled', 'revoked', 'closed'].includes(rec.ps)) return { skip: 'permit over' };
    if (end === undefined || end >= nowMs) return { state: 'active' };
    const late = (nowMs - end) / DAY_MS;
    if (late > SHOWN_LATE_DAYS) return { skip: 'stale' };
    return late <= STATED_LATE_DAYS ? { state: 'active', prob: 'probable', overrun: true } : { state: 'active', overrun: true, late };
  }
  if (rec.ws !== 'planned') return { skip: 'not running' };
  if (!['granted', 'permit_modification_request'].includes(rec.ps)) return { skip: 'not granted' };
  if (rec.wc === 'paa') return { skip: 'paa' };
  const start = msOf(rec.s);
  if (start === undefined || (end !== undefined && end <= start)) return { skip: 'invalid' };
  if (end !== undefined && end < nowMs) return { skip: 'ended' };
  if (start > nowMs) return start - nowMs > AHEAD_DAYS * DAY_MS ? { skip: 'future' } : { state: 'upcoming' };
  return nowMs - start > UNCONFIRMED_DAYS * DAY_MS ? { skip: 'unstarted' } : { state: 'active', prob: 'probable' };
}

/**
 * What the map must show for one permit's latest message.
 * @param {Record<string, any>} rec @param {number} nowMs
 * @returns {Expected | Skipped}
 */
export function expectedOf(rec, nowMs) {
  if (rec.x) return { skip: 'tombstone' };
  const when = timing(rec, nowMs);
  if ('skip' in when) return when;
  const type = rec.ctm ?? rec.tm ?? 'unknown';
  if (rec.hac === '11' && type === 'road_closure') return { skip: 'nh-feed' };
  if (!rec.geo) return { skip: 'no geometry' };
  if (BESIDE_THE_ROAD.has(type)) return { skip: 'minor' };

  const footpath = String(rec.wlt ?? '').toLowerCase() === 'footpath' && /\b(FOOTPATH|BRIDLEWAY)\b/i.test(rec.sn ?? '');
  const known = type === 'road_closure' || ON_THE_ROAD.has(type);
  const unclear = !known || ('late' in when && when.late !== undefined);
  /** @type {Expected} */
  const expected = {
    state: when.state,
    imp: unclear ? 'onbekend' : type === 'road_closure' ? 'dicht' : 'hinder',
    cat: type === 'road_closure' && !footpath ? 'afsluiting' : 'werk',
    type,
  };
  if (when.prob) expected.prob = when.prob;
  if (when.overrun) expected.overrun = true;
  if (footpath) expected.veh = ['pedestrian'];
  return expected;
}

/**
 * Every disagreement between what must be on the map and what is.
 * @param {Map<string, Expected>} expected  by item id
 * @param {Map<string, Published>} published by item id (Street Manager items only)
 */
export function compareSm(expected, published) {
  /** @type {Record<'missing' | 'extra' | 'state' | 'impact' | 'category' | 'probable' | 'pedestrians', { id: string, want?: Expected, got?: Published }[]>} */
  const groups = { missing: [], extra: [], state: [], impact: [], category: [], probable: [], pedestrians: [] };
  let agree = 0;
  for (const [id, want] of expected) {
    const got = published.get(id);
    if (!got) {
      groups.missing.push({ id, want });
      continue;
    }
    const before = Object.values(groups).reduce((n, list) => n + list.length, 0);
    if (got.state !== want.state) groups.state.push({ id, want, got });
    if (got.imp !== want.imp) groups.impact.push({ id, want, got });
    if (got.cat !== want.cat) groups.category.push({ id, want, got });
    if ((got.prob === 'probable') !== (want.prob === 'probable')) groups.probable.push({ id, want, got });
    if (JSON.stringify(got.veh ?? null) !== JSON.stringify(want.veh ?? null)) groups.pedestrians.push({ id, want, got });
    if (Object.values(groups).reduce((n, list) => n + list.length, 0) === before) agree++;
  }
  for (const [id, got] of published) if (!expected.has(id)) groups.extra.push({ id, got });
  return { ...groups, agree };
}

/** @param {string} dir @returns {Map<string, Published>} */
function readPublished(dir) {
  /** @type {Map<string, Published>} */
  const out = new Map();
  for (const [file, state] of /** @type {const} */ ([['werk-actueel.geojson', 'active'], ['werk-gepland.geojson', 'upcoming']])) {
    for (const f of JSON.parse(readFileSync(join(dir, file), 'utf8')).features) {
      const p = f.properties;
      if (typeof p.id === 'string' && p.id.startsWith('SM-')) out.set(p.id, { state, imp: p.imp, cat: p.cat, sub: p.sub, prob: p.prob, veh: p.veh, title: p.title });
    }
  }
  return out;
}

async function main() {
  const { values } = parseArgs({ options: { state: { type: 'string' }, out: { type: 'string' }, now: { type: 'string' } } });
  if (!values.state || !values.out) {
    process.stderr.write('Usage: node bin/check-sm.js --state <permits.ndjson[.gz]> --out <published folder> [--now <iso>]\n');
    process.exitCode = 1;
    return;
  }
  const nowIso = values.now ?? JSON.parse(readFileSync(join(values.out, 'meta.json'), 'utf8')).generated;
  const nowMs = Date.parse(nowIso);
  /** @type {Map<string, Expected>} */
  const expected = new Map();
  /** @type {Map<string, Record<string, any>>} */
  const raw = new Map();
  /** @type {Record<string, number>} */
  const skipped = {};
  await readState(values.state, (rec) => {
    const want = expectedOf(rec, nowMs);
    if ('skip' in want) {
      skipped[want.skip] = (skipped[want.skip] ?? 0) + 1;
      return;
    }
    expected.set(`SM-${rec.ref}`, want);
    raw.set(`SM-${rec.ref}`, rec);
  });
  const published = readPublished(values.out);
  const groups = compareSm(expected, published);

  const line = (/** @type {{ id: string, want?: Expected, got?: Published }} */ x) => {
    const rec = raw.get(x.id);
    const fields = rec ? `ws=${rec.ws} ps=${rec.ps} tm=${rec.ctm ?? rec.tm} hac=${rec.hac} s=${rec.s} e=${rec.e} wlt=${rec.wlt} sn=${rec.sn}` : '';
    return `  ${x.id}  want ${JSON.stringify(x.want ?? null)}  got ${JSON.stringify(x.got ?? null)}  ${fields}`;
  };
  process.stdout.write(`Street Manager check at ${nowIso}: ${expected.size} permits must be on the map, ${published.size} are; ${groups.agree} agree in full.\n`);
  process.stdout.write(`Not on the map by these rules: ${JSON.stringify(skipped)}\n`);
  /** @type {Record<string, number>} */
  const kinds = {};
  for (const want of expected.values()) {
    const kind = `${want.state} ${want.imp}${want.overrun ? ' overrun' : ''}${want.prob ? ' probable' : ''}${want.veh ? ' footpath' : ''}`;
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  process.stdout.write(`On the map by kind: ${JSON.stringify(kinds)}\n`);
  for (const name of /** @type {const} */ (['missing', 'extra', 'state', 'impact', 'category', 'probable', 'pedestrians'])) {
    const list = groups[name];
    process.stdout.write(`\n${name}: ${list.length}\n`);
    for (const x of list.slice(0, EXAMPLES)) process.stdout.write(`${line(x)}\n`);
  }
}

if (import.meta.main) await main();
