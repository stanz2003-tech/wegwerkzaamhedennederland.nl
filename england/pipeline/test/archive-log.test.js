import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { addMonths, hasMonth, readLog, runCli } from '../bin/archive-log.js';

const dir = mkdtempSync(join(tmpdir(), 'roadworks-archive-log-'));
after(() => rmSync(dir, { recursive: true, force: true }));

// Review 14 Dec 2026: the scheduled replay on the 9th and 23rd downloaded and replayed a month
// that the 2nd had already done, holding up Data England for up to 90 minutes each time.
test('a month is in the log once replayed, newest last, and the log keeps three years', () => {
  assert.deepEqual(readLog(undefined), []);
  assert.deepEqual(readLog('not json'), []);
  assert.deepEqual(readLog('{"replayed":["2026-10",3,"nonsense","2026-11"]}'), ['2026-10', '2026-11']);

  const log = addMonths(['2026-11'], ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(log, ['2026-10', '2026-11', '2026-12']);
  assert.equal(hasMonth(log, '2026-12'), true);
  assert.equal(hasMonth(log, '2027-01'), false);

  const long = addMonths([], Array.from({ length: 40 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`));
  assert.equal(long.length, 36);
  assert.equal(long.at(-1), '2027-04');
});

test('the command line answers "has" with its exit code and "add" writes the log', () => {
  const file = join(dir, 'archives.json');
  assert.equal(runCli(['has', '--log', file, '--month', '2026-11']), 1);
  assert.equal(runCli(['add', '--log', file, '--month', '2026-11', '--month', '2026-10']), 0);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { replayed: ['2026-10', '2026-11'] });
  assert.equal(runCli(['has', '--log', file, '--month', '2026-11']), 0);
  assert.throws(() => runCli(['add', '--log', file, '--month', 'november']), /YYYY-MM/);
  assert.throws(() => runCli(['dance', '--log', file]), /has|add/);
});
