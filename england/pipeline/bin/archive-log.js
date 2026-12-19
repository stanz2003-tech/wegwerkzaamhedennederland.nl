#!/usr/bin/env node
/**
 * The log of Street Manager archive months already replayed into the state (`archives.json` in
 * the state folder, synced by infra/state-r2.mjs). Archive England asks it before downloading on
 * a scheduled day, so a month replayed on the 2nd is not downloaded and replayed again on the 9th
 * and the 23rd (each replay holds up Data England, which shares its concurrency group). A run by
 * hand replays whatever it is given.
 *
 *   node bin/archive-log.js has --log <archives.json> --month <YYYY-MM>   exit 0 yes · 1 no
 *   node bin/archive-log.js add --log <archives.json> --month <YYYY-MM> [--month …]
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const MONTH = /^20\d\d-(0[1-9]|1[0-2])$/;
/** Three years: far more than any replay looks back. */
const KEEP = 36;

/** @param {string | undefined} text @returns {string[]} */
export function readLog(text) {
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    const list = parsed && Array.isArray(parsed.replayed) ? parsed.replayed : [];
    return list.filter((/** @type {unknown} */ m) => typeof m === 'string' && MONTH.test(m));
  } catch {
    return [];
  }
}

/** @param {string[]} log @param {string[]} months @returns {string[]} */
export function addMonths(log, months) {
  return [...new Set([...log, ...months])].sort().slice(-KEEP);
}

/** @param {string[]} log @param {string} month */
export function hasMonth(log, month) {
  return log.includes(month);
}

/** @param {string[]} argv @returns {0 | 1} */
export function runCli(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { log: { type: 'string' }, month: { type: 'string', multiple: true } } });
  const [command] = positionals;
  if ((command !== 'has' && command !== 'add') || !values.log) throw new Error('Usage: archive-log.js has|add --log <archives.json> --month <YYYY-MM>');
  const months = values.month ?? [];
  for (const month of months) if (!MONTH.test(month)) throw new Error(`"${month}" is not a month (YYYY-MM)`);
  const log = readLog(existsSync(values.log) ? readFileSync(values.log, 'utf8') : undefined);
  if (command === 'has') return months.length > 0 && months.every((month) => hasMonth(log, month)) ? 0 : 1;
  writeFileSync(values.log, JSON.stringify({ replayed: addMonths(log, months) }));
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = runCli(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
  }
}
