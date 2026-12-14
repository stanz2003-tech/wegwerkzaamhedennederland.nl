#!/usr/bin/env node
/**
 * Are the sources of the last run healthy? Reads the meta.json the pipeline wrote and prints
 * GitHub annotations; the Data England workflow runs it after the upload, so the data of a run is
 * published either way and only the run's colour changes.
 *
 *   node bin/health.js --meta <out>/meta.json [--now <iso>]
 *
 * Errors (exit 1, the run turns red and GitHub mails Stan): the Street Manager receiver failing
 * for two hours or more (the map then freezes: no new works, finished works stay), or messages the
 * receiver dropped (`gap`: replay the archive). Warnings only: a receiver failing for less than
 * two hours, National Highways or TfL down (their last list stands in, spec §2).
 *
 * Exit 0 healthy or warnings · 1 errors or an unreadable meta.json.
 */

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

/** Six runs: long enough to ride out a Worker hiccup, short enough to act on the same day. */
export const RECEIVER_ALERT_MS = 2 * 60 * 60 * 1000;

/** @param {unknown} value @returns {value is Record<string, any>} */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * @param {unknown} meta  the parsed meta.json
 * @param {number} nowMs
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function healthOf(meta, nowMs) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  if (!isRecord(meta) || !isRecord(meta.sources) || !isRecord(meta.sources.streetManager)) {
    return { errors: ['meta.json has no source information: did the pipeline run?'], warnings };
  }
  const sm = meta.sources.streetManager;
  if (sm.ok === false) {
    const since = typeof sm.failingSince === 'string' ? sm.failingSince : undefined;
    const sinceMs = since ? Date.parse(since) : Number.NaN;
    const hours = Number.isFinite(sinceMs) ? Math.floor((nowMs - sinceMs) / 3_600_000) : undefined;
    const what = `Street Manager receiver has failed since ${since ?? 'an unknown time'}${hours === undefined ? '' : ` (${hours} h)`}: ${sm.error ?? 'no reason given'}. New works do not reach the map; see england/docs/handleiding.md §15.`;
    if (!Number.isFinite(sinceMs) || nowMs - sinceMs >= RECEIVER_ALERT_MS) errors.push(what);
    else warnings.push(what);
  }
  if (sm.gap === true) errors.push('The receiver dropped messages before they were read: run Archive England for this month (england/docs/handleiding.md §15).');
  for (const [key, name] of /** @type {const} */ ([['nationalHighways', 'National Highways'], ['tfl', 'TfL']])) {
    const source = meta.sources[key];
    if (isRecord(source) && source.ok === false) warnings.push(`${name}: ${source.error ?? 'no reason given'}${source.reused ? ' (last good list stands in)' : ''}`);
  }
  return { errors, warnings };
}

function main() {
  const { values } = parseArgs({ options: { meta: { type: 'string' }, now: { type: 'string' } } });
  if (!values.meta) {
    process.stderr.write('Usage: node bin/health.js --meta <out>/meta.json [--now <iso>]\n');
    return 1;
  }
  let meta;
  try {
    meta = JSON.parse(readFileSync(values.meta, 'utf8'));
  } catch (err) {
    meta = null;
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  }
  const { errors, warnings } = healthOf(meta, values.now ? Date.parse(values.now) : Date.now());
  for (const line of warnings) process.stdout.write(`::warning::${line}\n`);
  for (const line of errors) process.stdout.write(`::error::${line}\n`);
  if (errors.length === 0 && warnings.length === 0) process.stdout.write('All sources answered.\n');
  return errors.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = main();
