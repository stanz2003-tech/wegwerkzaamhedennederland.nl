/**
 * scripts/ensure-data.mjs copies the fixture data to public/data for local work. The deploy sets
 * VITE_DATA_BASE (the app then reads the published data), so a copy there would only ship the
 * fixture, stamped with the build time, as /data/*.json on the live site: 50 files of made-up
 * roadworks (found 14 Dec 2026 in a dist built like the Deploy England workflow does).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/ensure-data.mjs', import.meta.url));

describe('ensure-data', () => {
  it('copies nothing when the app reads the published data (VITE_DATA_BASE set)', () => {
    const out = execFileSync(process.execPath, [SCRIPT], {
      env: { ...process.env, VITE_DATA_BASE: 'https://data.example.co.uk/v1/' },
      encoding: 'utf8',
    });
    assert.match(out, /VITE_DATA_BASE is set: the app reads the published data, fixtures not copied/);
  });
});
