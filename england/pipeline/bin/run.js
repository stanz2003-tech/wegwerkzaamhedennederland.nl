#!/usr/bin/env node
/**
 * One pipeline run (docs/spec.md §2).
 *
 *   node bin/run.js --out <dir> --state <dir> [--now <iso>] [--floor <n>] [--accept-drop] [--verbose]
 *
 * Environment: RECEIVER_URL and RECEIVER_TOKEN (in CI from the GitHub secrets EN_RECEIVER_URL and
 * EN_RECEIVER_TOKEN, .github/workflows/data-england.yml). Without them the permits come
 * from the state only, and meta.json says so.
 *
 * Exit 0 ok · 1 output not writable or bad arguments · 2 validation floor. Prints one summary line.
 */

import { parseArgs } from 'node:util';
import { createLogger } from '../src/log.js';
import { runPipeline, STREET_MANAGER_DROP_SHARE, STREET_MANAGER_FLOOR } from '../src/pipeline.js';

const USAGE = `Usage: node bin/run.js --out <dir> --state <dir> [options]

  --out <dir>      folder for the data files (required)
  --state <dir>    folder with the state between runs (required)
  --now <iso>      pretend it is this moment
  --floor <n>      fewest Street Manager items to publish (default ${STREET_MANAGER_FLOOR})
  --accept-drop    publish even when Street Manager items fell below ${STREET_MANAGER_DROP_SHARE * 100}% of the run before
  --verbose        details on stderr
  --help`;

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 */
export function parseCli(argv, env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      out: { type: 'string' },
      state: { type: 'string' },
      now: { type: 'string' },
      floor: { type: 'string' },
      'accept-drop': { type: 'boolean', default: false },
      verbose: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return { help: true };
  if (!values.out || !values.state) throw new Error('--out <dir> and --state <dir> are required');
  const nowMs = values.now === undefined ? Date.now() : Date.parse(values.now);
  if (!Number.isFinite(nowMs)) throw new Error(`--now expects an ISO time, got "${values.now}"`);
  const floor = values.floor === undefined ? STREET_MANAGER_FLOOR : Number(values.floor);
  if (!Number.isInteger(floor) || floor < 0) throw new Error(`--floor expects a whole number, got "${values.floor}"`);
  const url = env.RECEIVER_URL?.trim();
  const token = env.RECEIVER_TOKEN?.trim();
  return {
    help: false,
    options: { outDir: values.out, stateDir: values.state, nowMs, floors: { streetManager: floor }, acceptDrop: values['accept-drop'], receiver: url && token ? { url, token } : undefined, verbose: values.verbose },
  };
}

async function main() {
  let parsed;
  try {
    parsed = parseCli(process.argv.slice(2), process.env);
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n${USAGE}\n`);
    return 1;
  }
  if (parsed.help || !parsed.options) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const { verbose, ...options } = parsed.options;
  const result = await runPipeline({ ...options, log: createLogger({ level: verbose ? 'debug' : 'warn' }) });
  process.stdout.write(`${result.summary}\n`);
  return result.exitCode;
}

// Only run when invoked as a program; tests import `parseCli` from this file.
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
