#!/usr/bin/env node
/**
 * Independent truth check of a published run against GIPOD itself.
 *
 *   node belgie/pipeline/bin/check-waarheid.js --out <dir> [--raw <bundle.json>] [--json]
 *
 * For every published GIPOD item it reads the raw HINDER rows again (from the live WFS, or from a
 * bundle `{ hinder: [...] }`) and decides from the consequence words alone what the item should
 * say: the verdict, for whom, and from when to when. It shares no mapping code with the pipeline
 * on purpose: the rules below are written from the wording of the consequences, not from the
 * taxonomy table, so a mistake in that table shows up here as a mismatch.
 *
 * Exit 0 = no mismatches, 3 = mismatches, 1 = could not check.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const WFS = 'https://geo.api.vlaanderen.be/GIPOD/wfs';
const USER_AGENT = 'wegwerk-be-pipeline';
const PAGE = 10_000;
const MAX_PAGES = 40;
const PROPERTIES = ['HindranceGipodId', 'ZoneType', 'Consequences', 'HindranceStart', 'HindranceEnd', 'HindranceDescription', 'HindranceConsequenceOf', 'HindranceLastModifiedOn'];
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEIGHT = { dicht: 4, rijbaan: 3, hinder: 2, onbekend: 1 };
const EXIT_MISMATCH = 3;
const SAMPLES_PER_CLASS = 5;

/**
 * What one consequence means, read from its wording.
 * @param {string} label
 * @returns {{ who: 'all' | 'lorry' | 'cyclist' | 'nobody', imp?: keyof typeof WEIGHT } | undefined} undefined = wording not understood
 */
export function readConsequence(label) {
  const text = label.toLowerCase();
  if (/voetganger|parkeer|handelaar|openbaar vervoer:|halte|laden en lossen|^omleiding/.test(text)) return { who: 'nobody' };
  if (/fietser/.test(text)) {
    if (/^geen doorgang/.test(text)) return { who: 'cyclist', imp: 'dicht' };
    if (/beperkte doorgang|afstappen|gemengd/.test(text)) return { who: 'cyclist', imp: 'hinder' };
    return undefined;
  }
  if (/^geen doorgang voor gemotoriseerd verkeer/.test(text)) return { who: 'all', imp: 'dicht' };
  if (/^afgesloten in 1 rijrichting|^afgesloten in één rijrichting/.test(text)) return { who: 'all', imp: 'rijbaan' };
  if (/hoogtebeperking|breedtebeperking|gewichtsbeperking|lengtebeperking|tonnage|ton\b|verboden voor/.test(text)) return { who: 'lorry', imp: 'hinder' };
  if (/rijstro|wisselend verkeer|snelheidsbeperking|tweerichtingsverkeer|rijrichting omgekeerd|beperkte doorgang voor gemotoriseerd/.test(text)) return { who: 'all', imp: 'hinder' };
  return undefined;
}

/**
 * The verdict the raw rows of one hindrance ask for.
 * @param {string[]} labels
 * @returns {{ relevant: boolean, imp?: string, veh: string[], unread: string[] }}
 */
export function expectedVerdict(labels) {
  const read = labels.map((label) => ({ label, meaning: readConsequence(label) }));
  const unread = read.filter((r) => !r.meaning).map((r) => r.label);
  const forAll = read.filter((r) => r.meaning?.who === 'all');
  const forSome = read.filter((r) => r.meaning?.who === 'lorry' || r.meaning?.who === 'cyclist');
  const heaviest = (/** @type {typeof read} */ list) => list.reduce((best, r) => (WEIGHT[r.meaning?.imp ?? 'onbekend'] > WEIGHT[best] ? /** @type {keyof typeof WEIGHT} */ (r.meaning?.imp) : best), /** @type {keyof typeof WEIGHT} */ ('onbekend'));
  if (forAll.length > 0) return { relevant: true, imp: heaviest(forAll), veh: [], unread };
  if (forSome.length > 0) {
    const imp = heaviest(forSome);
    const top = forSome.filter((r) => r.meaning?.imp === imp);
    const veh = [...(top.some((r) => r.meaning?.who === 'lorry') ? ['lorry'] : []), ...(top.some((r) => r.meaning?.who === 'cyclist') ? ['bicycle', 'moped'] : [])];
    return { relevant: true, imp, veh, unread };
  }
  return { relevant: unread.length > 0, imp: unread.length > 0 ? 'onbekend' : undefined, veh: [], unread };
}

/** @param {string | undefined | null} iso */
function minute(iso) {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 60_000) : undefined;
}

/** The fixed consequence Stad Gent files on every permit, with the zone type as description. */
function isGentPlaceholder(/** @type {RawHindrance} */ raw) {
  const description = (raw.description ?? '').trim().toLowerCase();
  return raw.zoneLabels.every((labels) => labels.length === 1 && labels[0] === 'Vermindering van rijstroken') && ['', 'hinderzone', 'werfzone'].includes(description);
}

/** @typedef {{ id: number, zoneLabels: string[][], windows: Set<string>, start?: string, end?: string, description?: string, parent?: string, modified?: string }} RawHindrance */

/**
 * @param {any[]} features
 * @param {Map<number, RawHindrance>} into
 */
export function addRawRows(features, into) {
  for (const feature of features) {
    const p = feature?.properties;
    const id = Number(p?.HindranceGipodId);
    if (!Number.isInteger(id)) continue;
    const raw = into.get(id) ?? { id, zoneLabels: [], windows: new Set(), start: p.HindranceStart, end: p.HindranceEnd, description: p.HindranceDescription, parent: p.HindranceConsequenceOf, modified: p.HindranceLastModifiedOn };
    raw.zoneLabels.push(String(p.Consequences ?? '').split(';').map((s) => s.trim()).filter((s) => s));
    // A recurring hindrance has a row per occurrence: the item runs from the first to the last.
    raw.windows.add(`${p.HindranceStart}|${p.HindranceEnd}`);
    if (Date.parse(p.HindranceStart) < Date.parse(raw.start ?? '')) raw.start = p.HindranceStart;
    if (Date.parse(p.HindranceEnd) > Date.parse(raw.end ?? '')) raw.end = p.HindranceEnd;
    into.set(id, raw);
  }
}

/**
 * @param {number} sinceMs @param {number} untilMs
 * @returns {Promise<Map<number, RawHindrance>>} every hindrance in the window, attributes only
 */
async function fetchRaw(sinceMs, untilMs) {
  /** @type {Map<number, RawHindrance>} */
  const raw = new Map();
  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const filter = `HindranceEnd >= '${iso(sinceMs)}' AND HindranceStart <= '${iso(untilMs)}'`;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: 'GIPOD:HINDER', outputFormat: 'application/json', count: String(PAGE), startIndex: String(page * PAGE), propertyName: PROPERTIES.join(','), CQL_FILTER: filter });
    const res = await fetch(`${WFS}?${params}`, { headers: { 'user-agent': USER_AGENT } });
    if (!res.ok) throw new Error(`GIPOD answered HTTP ${res.status}`);
    const body = await res.json();
    addRawRows(body.features ?? [], raw);
    if ((body.features ?? []).length < PAGE) return raw;
  }
  throw new Error('GIPOD: too many pages');
}

/**
 * Compare the published items with the raw hindrances.
 * @param {any[]} features                published features (properties of the contract)
 * @param {Map<number, RawHindrance>} raw
 * @param {{ fetchedAtMs: number }} run   when the pipeline read GIPOD
 */
export function compare(features, raw, { fetchedAtMs }) {
  /** @type {Record<string, { count: number, samples: string[] }>} */
  const classes = {};
  const note = (/** @type {string} */ name, /** @type {string} */ sample) => {
    classes[name] ??= { count: 0, samples: [] };
    classes[name].count++;
    if (classes[name].samples.length < SAMPLES_PER_CLASS) classes[name].samples.push(sample);
  };
  /** @type {Record<string, number>} */
  const seenLabels = {};
  let checked = 0;
  let changedSince = 0;
  const published = new Set();
  for (const feature of features) {
    const p = feature.properties;
    if (!String(p.id).startsWith('GIPOD_')) continue;
    const id = Number(String(p.id).slice('GIPOD_'.length));
    published.add(id);
    const hindrance = raw.get(id);
    if (!hindrance) {
      note('published but not in GIPOD any more', p.id);
      continue;
    }
    if ((Date.parse(hindrance.modified ?? '') || 0) > fetchedAtMs) {
      changedSince++;
      continue;
    }
    checked++;
    const labels = [...new Set(hindrance.zoneLabels.flat())];
    for (const label of labels) seenLabels[label] = (seenLabels[label] ?? 0) + 1;
    const expected = expectedVerdict(labels);
    for (const label of expected.unread) note('consequence wording not understood by the check', `${p.id}: ${label}`);
    const placeholder = isGentPlaceholder(hindrance);
    const imp = placeholder ? 'onbekend' : expected.imp;
    const veh = placeholder ? [] : expected.veh;
    if (!expected.relevant) note('published without a consequence for traffic', `${p.id}: ${labels.join('; ')}`);
    else if (expected.unread.length === 0 && p.imp !== imp) note(`verdict: published ${p.imp}, raw says ${imp}`, `${p.id}: ${labels.join('; ')}`);
    else if (expected.unread.length === 0 && JSON.stringify(p.veh ?? []) !== JSON.stringify(veh)) note('vehicle groups differ', `${p.id}: published ${JSON.stringify(p.veh ?? [])}, raw says ${JSON.stringify(veh)}`);
    if (Boolean(p.closed) !== (imp === 'dicht' && veh.length === 0)) note('closed flag differs', `${p.id}: closed=${Boolean(p.closed)} for ${imp} ${JSON.stringify(veh)}`);
    if (minute(p.start) !== minute(hindrance.start)) note('start differs', `${p.id}: ${p.start} vs ${hindrance.start}`);
    if (minute(p.end) !== minute(hindrance.end)) note('end differs', `${p.id}: ${p.end} vs ${hindrance.end}`);
    if (Boolean(p.per) !== hindrance.windows.size > 1) note('recurring flag differs', `${p.id}: per=${Boolean(p.per)} for ${hindrance.windows.size} period(s)`);
    const isEvent = /\/events\//.test(hindrance.parent ?? '');
    if ((p.cat === 'evenement') !== isEvent) note('event category differs', `${p.id}: cat=${p.cat}, parent=${hindrance.parent}`);
  }
  return { checked, changedSince, classes, seenLabels, published };
}

/**
 * Hindrances GIPOD has for traffic that the run did not publish, by reason.
 * @param {Map<number, RawHindrance>} raw @param {Set<number>} published
 * @param {{ nowMs: number, fetchedAtMs: number, horizonDays: number }} run
 */
export function missing(raw, published, { nowMs, fetchedAtMs, horizonDays }) {
  const reasons = { placeholderNotGroundwork: 0, changedSinceRun: 0, unexplained: /** @type {string[]} */ ([]) };
  for (const hindrance of raw.values()) {
    if (published.has(hindrance.id)) continue;
    const start = Date.parse(hindrance.start ?? '');
    const end = Date.parse(hindrance.end ?? '');
    if (!(end >= nowMs - HOUR_MS && start <= nowMs + horizonDays * DAY_MS)) continue;
    if (!expectedVerdict([...new Set(hindrance.zoneLabels.flat())]).relevant) continue;
    if ((Date.parse(hindrance.modified ?? '') || 0) > fetchedAtMs) reasons.changedSinceRun++;
    else if (isGentPlaceholder(hindrance) && !/\/groundworks\//.test(hindrance.parent ?? '')) reasons.placeholderNotGroundwork++;
    else reasons.unexplained.push(`GIPOD_${hindrance.id}`);
  }
  return reasons;
}

/** @param {string[]} argv */
async function main(argv) {
  const { values } = parseArgs({ args: argv, options: { out: { type: 'string' }, raw: { type: 'string' }, json: { type: 'boolean', default: false } } });
  if (!values.out) throw new Error('--out <dir> is required');
  const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(join(/** @type {string} */ (values.out), rel), 'utf8'));
  const meta = read('meta.json');
  const features = [...read('werk-actueel.geojson').features, ...read('werk-gepland.geojson').features];
  const fetchedAtMs = Date.parse(meta.sources?.gipod?.publicationTime ?? meta.generated);
  const horizonDays = meta.horizon?.days ?? 30;
  /** @type {Map<number, RawHindrance>} */
  let raw = new Map();
  if (values.raw) addRawRows(JSON.parse(readFileSync(values.raw, 'utf8')).hinder, raw);
  else raw = await fetchRaw(fetchedAtMs - HOUR_MS, fetchedAtMs + horizonDays * DAY_MS);

  const result = compare(features, raw, { fetchedAtMs });
  const notPublished = missing(raw, result.published, { nowMs: fetchedAtMs, fetchedAtMs, horizonDays });
  const mismatches = Object.values(result.classes).reduce((sum, c) => sum + c.count, 0) + notPublished.unexplained.length;
  const report = {
    run: meta.sources?.gipod?.publicationTime,
    rawHindrances: raw.size,
    publishedGipodItems: result.published.size,
    checked: result.checked,
    changedSinceRun: result.changedSince,
    mismatches,
    classes: result.classes,
    notPublished: { ...notPublished, unexplained: { count: notPublished.unexplained.length, samples: notPublished.unexplained.slice(0, SAMPLES_PER_CLASS * 2) } },
    consequenceValuesSeen: Object.keys(result.seenLabels).length,
    seenLabels: result.seenLabels,
  };
  if (values.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else {
    const { seenLabels: _labels, ...short } = report;
    process.stdout.write(`${JSON.stringify(short, null, 2)}\n`);
  }
  return mismatches === 0 ? 0 : EXIT_MISMATCH;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stderr.write(`check-waarheid: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    },
  );
}
