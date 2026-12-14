/**
 * This site started as a copy of its Dutch original. No Dutch text may reach an English visitor:
 * not in a page, not in a label built by a script, not in an error message. The scan reads every
 * string literal of the code and every line of the templates and content (test/helpers/dutch-scan.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { dutchWordsIn, scanFile, stringLiterals } from './helpers/dutch-scan.mjs';

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));

const SCANNED = /\.(ts|mjs|html|md|webmanifest)$/;

/** @param {string} dir @returns {string[]} */
function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else if (SCANNED.test(name)) out.push(path);
  }
  return out;
}

function findingsIn(paths) {
  const all = [];
  for (const path of paths) {
    for (const f of scanFile(path, readFileSync(path, 'utf8'))) {
      all.push(`${relative(webRoot, path).replaceAll('\\', '/')}:${f.line} [${[...new Set(f.words)].join(', ')}] ${f.text}`);
    }
  }
  return all;
}

function assertNoDutch(findings) {
  const shown = findings.slice(0, 40).join('\n');
  assert.equal(findings.length, 0, `${findings.length} Dutch string(s) left:\n${shown}${findings.length > 40 ? '\n…' : ''}`);
}

test('the scanner recognises Dutch prose and leaves English alone', () => {
  assert.deepEqual(dutchWordsIn('Road closed between Vianen and Everdingen'), []);
  assert.deepEqual(dutchWordsIn('Open the map'), []);
  assert.deepEqual(dutchWordsIn('The road is open again from Monday'), []);
  assert.ok(dutchWordsIn('Weg dicht tussen Vianen en Everdingen').length > 0);
  assert.ok(dutchWordsIn('Geen meldingen').length > 0);
  assert.ok(dutchWordsIn('Kaart').length > 0);
  // 14 Dec 2026: these were missed by the word list and reached the built page.
  assert.ok(dutchWordsIn('Sorteren op').length > 0);
  assert.ok(dutchWordsIn('sort markup ontbreekt').length > 0);
});

test('the scanner reads string literals and skips comments and regular expressions', () => {
  const source = [
    "// een commentaar in het Nederlands telt niet",
    "const a = 'Weg dicht'; /* ook dit niet */",
    'const b = "it\'s fine";',
    'const c = `Tot ${when} dicht`;',
    'const d = /voor|naar/.test(a) ? 1 : 2;',
  ].join('\n');
  // The expression of a template literal is blanked out; how many spaces it leaves is not the point.
  const texts = stringLiterals(source).map((l) => l.text.replace(/\s+/g, ' '));
  assert.deepEqual(texts, ['Weg dicht', "it's fine", 'Tot dicht']);
});

test('a contract code on its own is allowed, the same word in a sentence is not', () => {
  assert.deepEqual(scanFile('x.ts', "const imp = 'dicht';"), []);
  assert.equal(scanFile('x.ts', "const label = 'Weg dicht';").length, 1);
});

test('a data file path the pipeline writes is allowed, a sentence about it is not', () => {
  assert.deepEqual(scanFile('x.ts', "const a = 'werk-actueel.geojson';"), []);
  assert.deepEqual(scanFile('x.ts', 'const b = (slug) => `gemeenten/${slug}.json`;'), []);
  assert.equal(scanFile('x.ts', "const c = 'Bekijk de gemeenten.json';").length, 1);
});

test('no Dutch in the app code (src/)', () => {
  assertNoDutch(findingsIn(filesUnder(join(webRoot, 'src'))));
});

test('no Dutch in the page generator (scripts/)', () => {
  assertNoDutch(findingsIn(filesUnder(join(webRoot, 'scripts'))));
});

test('no Dutch in the templates and the app shell', () => {
  assertNoDutch(findingsIn([...filesUnder(join(webRoot, 'templates')), join(webRoot, 'index.html')]));
});

test('no Dutch in the written content (content/)', () => {
  assertNoDutch(findingsIn(filesUnder(join(webRoot, 'content'))));
});

test('no Dutch in the public files', () => {
  assertNoDutch(findingsIn(filesUnder(join(webRoot, 'public')).filter((p) => !p.includes(`${join('public', 'fonts')}`))));
});
