#!/usr/bin/env node
/**
 * Fills or repairs the permit state from the monthly Street Manager archives
 * (https://opendata.manage-roadworks.service.gov.uk/permit/YYYY/MM.zip, about 1 GB each).
 *
 *   node bin/replay-archive.js --state <file> --archive <zip> [--archive <zip>]... [--now <iso>]
 *
 * Every message of every archive goes through the same `compactPermit` and `applyRecord` as the
 * live messages, so the order of the archives does not matter: the newest message of a permit
 * wins. Records the receiver delivers later simply overwrite these.
 *
 * Exit 0 ok · 1 bad arguments or an unreadable archive. Prints one summary line.
 */

import { parseArgs } from 'node:util';
import { loadState, saveState } from '../src/state.js';
import { applyRecord, compactPermit } from '../src/street-manager.js';
import { openZip } from '../src/zip.js';

/** @typedef {import('../src/street-manager.js').PermitRecord} PermitRecord */
/** @typedef {import('../src/street-manager.js').Tombstone} Tombstone */

/**
 * @param {Map<string, PermitRecord | Tombstone>} state
 * @param {string} archive  path of a monthly archive
 * @returns {{ messages: number, applied: number, bad: number }}
 */
export function replayArchive(state, archive) {
  const zip = openZip(archive);
  let messages = 0;
  let applied = 0;
  let bad = 0;
  try {
    for (const entry of zip.entries()) {
      if (!entry.name.endsWith('.json')) continue;
      messages++;
      const record = compactPermit(parseJson(zip.read(entry).toString('utf8')));
      if (!record) bad++;
      else if (applyRecord(state, record)) applied++;
    }
  } finally {
    zip.close();
  }
  return { messages, applied, bad };
}

/** @param {string} text @returns {unknown} */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    // Counted as a bad message by the caller.
    return undefined;
  }
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { state: { type: 'string' }, archive: { type: 'string', multiple: true }, now: { type: 'string' } },
  });
  const nowMs = values.now === undefined ? Date.now() : Date.parse(values.now);
  if (!values.state || !values.archive?.length || !Number.isFinite(nowMs)) {
    process.stderr.write('Usage: node bin/replay-archive.js --state <file> --archive <zip> [--archive <zip>]... [--now <iso>]\n');
    return 1;
  }
  const started = Date.now();
  const state = await loadState(values.state);
  const before = state.size;
  const totals = { messages: 0, applied: 0, bad: 0 };
  for (const archive of values.archive) {
    const one = replayArchive(state, archive);
    totals.messages += one.messages;
    totals.applied += one.applied;
    totals.bad += one.bad;
  }
  const kept = await saveState(values.state, state, nowMs);
  process.stdout.write(`ok archives=${values.archive.length} messages=${totals.messages} applied=${totals.applied} bad=${totals.bad} permits=${before}->${state.size} kept=${kept.kept} tombstones=${kept.tombstones} dropped=${kept.dropped} ms=${Date.now() - started}\n`);
  return 0;
}

// Only run when invoked as a program; tests import `replayArchive` from this file.
if (import.meta.main) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stdout.write(`error ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    },
  );
}
