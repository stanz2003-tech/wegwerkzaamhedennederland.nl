/**
 * No card, link or feed of Stan's other sites on this one. 15 Dec 2026: AdSense set an ad serving
 * limit for "invalid traffic", and the card for stroomprijzenperuur.nl (added 7 Dec) was taken out
 * to keep traffic between the two sites out of the question.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Every file under `dir` (relative to web/), recursively. */
function files(dir) {
  const abs = join(ROOT, dir);
  return readdirSync(abs).flatMap((name) => {
    const rel = join(dir, name);
    return statSync(join(ROOT, rel)).isDirectory() ? files(rel) : [rel];
  });
}

describe('no traffic to or from the other sites', () => {
  it('nothing the site ships names stroomprijzenperuur.nl', () => {
    const shipped = [...files('src'), ...files('templates'), ...files('public'), ...files('scripts'), 'index.html', 'content/privacy.md'];
    const hits = shipped.filter((f) => /stroomprijzenperuur/i.test(readFileSync(join(ROOT, f), 'utf8')));
    assert.deepEqual(hits, []);
  });
});
