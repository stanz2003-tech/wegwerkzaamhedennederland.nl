/**
 * The permit state on disk: one JSON record per line (`street-manager.js` PermitRecord or
 * Tombstone), gzipped when the name ends in `.gz`.
 *
 * Street Manager only tells what changed, so this file is the pipeline's memory. It is restored
 * before a run and stored after it (`_state/permits.ndjson.gz` on the data host); when it is lost
 * it is rebuilt from the monthly archives with `bin/replay-archive.js`.
 */

import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createGunzip, createGzip } from 'node:zlib';
import { applyRecord, retention } from './street-manager.js';

/** @typedef {import('./street-manager.js').PermitRecord} PermitRecord */
/** @typedef {import('./street-manager.js').Tombstone} Tombstone */

/**
 * Stream every record of a state file to `onRecord`. Lines that are not a record are counted,
 * not fatal: one damaged line must not cost the whole state.
 * @param {string} path
 * @param {(record: PermitRecord | Tombstone) => void} onRecord
 * @returns {Promise<{ records: number, bad: number }>}
 */
export async function readState(path, onRecord) {
  const file = createReadStream(path, { highWaterMark: 1 << 20 });
  const source = path.endsWith('.gz') ? file.pipe(createGunzip()) : file;
  // An error in the file stream has to end the gunzip stream too, or the loop below never ends.
  file.on('error', (err) => source.destroy(err));
  let records = 0;
  let bad = 0;
  const lines = createInterface({ input: source, crlfDelay: Infinity });
  /** @type {Error | undefined} */
  let failure;
  source.on('error', (err) => {
    failure = err;
    lines.close();
  });
  for await (const line of lines) {
    if (line === '') continue;
    const record = parseRecord(line);
    if (!record) {
      bad++;
      continue;
    }
    records++;
    onRecord(record);
  }
  if (failure) throw failure;
  return { records, bad };
}

/**
 * @param {string} path
 * @returns {Promise<Map<string, PermitRecord | Tombstone>>}  empty when the file does not exist
 */
export async function loadState(path) {
  /** @type {Map<string, PermitRecord | Tombstone>} */
  const state = new Map();
  if (!existsSync(path)) return state;
  await readState(path, (record) => void applyRecord(state, record));
  return state;
}

/**
 * Write the state: whole records for permits that can still be published, tombstones for
 * recently closed ones, nothing for the rest. Sorted by reference and written with a fixed gzip
 * header, so the same state gives the same bytes.
 * @param {string} path
 * @param {Map<string, PermitRecord | Tombstone>} state
 * @param {number} nowMs
 * @returns {Promise<{ kept: number, tombstones: number, dropped: number }>}
 */
export async function saveState(path, state, nowMs) {
  let kept = 0;
  let tombstones = 0;
  let dropped = 0;
  const refs = [...state.keys()].sort();

  function* lines() {
    for (const ref of refs) {
      const record = /** @type {PermitRecord | Tombstone} */ (state.get(ref));
      const fate = retention(record, nowMs);
      if (fate === 'drop') {
        dropped++;
        continue;
      }
      if (fate === 'keep') {
        kept++;
        yield JSON.stringify(record) + '\n';
        continue;
      }
      tombstones++;
      yield JSON.stringify({ ref: record.ref, er: record.er, et: record.et, x: 1 }) + '\n';
    }
  }

  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  const out = createWriteStream(tmp);
  if (path.endsWith('.gz')) await pipeline(Readable.from(lines()), createGzip({ level: 6 }), out);
  else await pipeline(Readable.from(lines()), out);
  renameSync(tmp, path);
  return { kept, tombstones, dropped };
}

/**
 * @param {string} line
 * @returns {PermitRecord | Tombstone | undefined}
 */
function parseRecord(line) {
  let value;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  if (typeof value.ref !== 'string' || value.ref === '' || typeof value.er !== 'number' || !Number.isFinite(value.er)) return undefined;
  return value;
}
