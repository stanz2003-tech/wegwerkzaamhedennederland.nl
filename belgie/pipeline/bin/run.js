#!/usr/bin/env node
/**
 * Belgian pipeline CLI.
 *
 *   node belgie/pipeline/bin/run.js --out <dir> [--cache <dir>] [--now <iso>]
 *     [--from-file name=path]... [--no-geocode] [--geocode-max <n>]
 *     [--gipod-max-age <minutes>] [--force] [--verbose]
 *
 * Exit 0 = ok, 1 = all sources failed / output not writable, 2 = validation floor.
 * Prints exactly one summary line to stdout; the log goes to stderr.
 */

import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createLogger } from '../../../pipeline/src/log.js';
import { DEFAULT_GEOCODE_MAX } from '../src/geocode.js';
import { DEFAULT_MAX_AGE_MIN } from '../src/gipod/source.js';
import { runPipeline } from '../src/pipeline.js';

const USAGE = `Usage: node bin/run.js --out <dir> [options]

Options:
  --out <dir>              output directory (required)
  --cache <dir>            cache directory (default: cache); <dir>/geocode.json is kept in git,
                           <dir>/last/ holds the last GIPOD result and is not
  --now <iso>              pretend it is this moment (tests, reproducible runs)
  --from-file name=path    read a source from a local file (repeatable): gipod=<bundle.json>
                           with { hinder, omleiding, inname }, verkeerscentrum=<datex.xml>
  --no-geocode             streets from the cache only, no new lookups
  --geocode-max <n>        new street lookups per GIPOD fetch (default ${DEFAULT_GEOCODE_MAX})
  --gipod-max-age <min>    replay the last GIPOD fetch when it is younger (default ${DEFAULT_MAX_AGE_MIN}; 0 = always fetch)
  --force                  always fetch GIPOD (same as --gipod-max-age 0)
  --verbose                debug logging on stderr
  --help`;

/** @param {string | undefined} value @param {string} flag */
function nonNegativeInteger(value, flag) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new Error(`${flag} expects a non-negative integer, got "${value}"`);
  return number;
}

/**
 * @param {string[]} argv
 * @returns {{ help: true } | { help: false, options: import('../src/pipeline.js').RunOptions }}
 */
export function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    allowNegative: true,
    options: {
      out: { type: 'string' },
      cache: { type: 'string' },
      now: { type: 'string' },
      'from-file': { type: 'string', multiple: true },
      geocode: { type: 'boolean', default: true },
      'geocode-max': { type: 'string' },
      'gipod-max-age': { type: 'string' },
      force: { type: 'boolean', default: false },
      verbose: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return { help: true };
  if (!values.out) throw new Error('--out <dir> is required');
  if (values.now !== undefined && !Number.isFinite(Date.parse(values.now))) throw new Error(`--now expects an ISO date, got "${values.now}"`);

  /** @type {Record<string, string>} */
  const fromFile = {};
  for (const spec of values['from-file'] ?? []) {
    const index = spec.indexOf('=');
    if (index <= 0) throw new Error(`--from-file expects name=path, got "${spec}"`);
    fromFile[spec.slice(0, index)] = spec.slice(index + 1);
  }
  const maxAge = nonNegativeInteger(values['gipod-max-age'], '--gipod-max-age');
  return {
    help: false,
    options: {
      outDir: values.out,
      cacheDir: values.cache,
      now: values.now,
      fromFile,
      geocode: values.geocode,
      geocodeMax: nonNegativeInteger(values['geocode-max'], '--geocode-max'),
      gipodMaxAgeMin: values.force ? 0 : maxAge,
      verbose: values.verbose,
    },
  };
}

/**
 * @param {string[]} argv
 * @param {{ stdout?: { write(s: string): unknown }, stderr?: { write(s: string): unknown }, run?: typeof runPipeline }} [io]
 * @returns {Promise<number>} exit code
 */
export async function main(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  let cli;
  try {
    cli = parseCli(argv);
  } catch (err) {
    stderr.write(`${err instanceof Error ? err.message : String(err)}\n\n${USAGE}\n`);
    return 1;
  }
  if (cli.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  const log = createLogger({ level: cli.options.verbose ? 'debug' : 'warn', stream: stderr });
  try {
    const result = await (io.run ?? runPipeline)({ ...cli.options, log });
    stdout.write(`${result.summary}\n`);
    return result.exitCode;
  } catch (err) {
    stdout.write(`error ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
