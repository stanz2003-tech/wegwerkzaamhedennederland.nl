import assert from 'node:assert/strict';
import { test } from 'node:test';
import { healthOf } from '../bin/health.js';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const OK = { ok: true, reused: false };

/** @param {Record<string, unknown>} [streetManager] @param {Record<string, unknown>} [others] */
function meta(streetManager = { ok: true }, others = {}) {
  return { generated: '2026-12-14T12:00:00Z', sources: { streetManager, nationalHighways: OK, tfl: OK, ...others } };
}

test('all sources answering: nothing to report', () => {
  assert.deepEqual(healthOf(meta(), NOW), { errors: [], warnings: [] });
});

// Review 14 Dec 2026: a receiver that stopped answering left every run green while the map froze.
test('the receiver failing for two hours or more is an error, before that a warning', () => {
  const recent = healthOf(meta({ ok: false, error: 'receiver answered 401', failingSince: '2026-12-14T11:00:00Z' }), NOW);
  assert.equal(recent.errors.length, 0);
  assert.match(recent.warnings[0], /receiver answered 401/);

  const long = healthOf(meta({ ok: false, error: 'receiver answered 401', failingSince: '2026-12-14T10:00:00Z' }), NOW);
  assert.equal(long.errors.length, 1);
  assert.match(long.errors[0], /Street Manager receiver has failed since 2026-12-14T10:00:00Z \(2 h\): receiver answered 401/);

  const missing = healthOf(meta({ ok: false, error: 'no receiver configured', failingSince: '2026-12-13T12:00:00Z' }), NOW);
  assert.match(missing.errors[0], /no receiver configured/);
});

test('missed messages are an error: the monthly archive must be replayed', () => {
  const { errors } = healthOf(meta({ ok: true, gap: true }), NOW);
  assert.match(errors[0], /Archive England/);
});

test('National Highways or TfL down is a warning: their last list stands in for a while', () => {
  const { errors, warnings } = healthOf(meta({ ok: true }, { nationalHighways: { ok: false, reused: true, error: 'National Highways feed answered 503' }, tfl: { ok: false, reused: false, error: 'TfL answered 500' } }), NOW);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /National Highways: National Highways feed answered 503 \(last good list stands in\)/);
  assert.match(warnings[1], /TfL: TfL answered 500$/);
});

test('a meta.json that cannot be read is an error', () => {
  assert.match(healthOf(null, NOW).errors[0], /meta.json/);
  assert.match(healthOf({ sources: {} }, NOW).errors[0], /meta.json/);
});
