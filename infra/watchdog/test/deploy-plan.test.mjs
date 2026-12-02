/**
 * The watchdog starts the site build itself (2026-12-02). deploy.yml asks GitHub for a run at
 * 04:41 and 14:41 UTC, but GitHub started those 7 to 9 hours late or not at all: on 1 December
 * one run (23:07 UTC), on 2 December none by 17:15 UTC, so the HTML (titles of /dit-weekend/,
 * "Stand …" in descriptions) lagged up to a day. The Worker's own cron runs every five minutes.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEPLOY_WINDOW_MS, deployDecision, latestDeploySlot } from '../deploy-plan.mjs';

const at = (iso) => Date.parse(iso);
const run = (created, status = 'completed') => ({ created_at: created, status, conclusion: status === 'completed' ? 'success' : null });

test('the slots are 05:41 and 15:41 in Amsterdam, in winter and in summer', () => {
  assert.equal(new Date(latestDeploySlot(at('2026-12-02T05:00:00Z'))).toISOString(), '2026-12-02T04:41:00.000Z', 'winter: UTC+1');
  assert.equal(new Date(latestDeploySlot(at('2026-12-02T14:40:00Z'))).toISOString(), '2026-12-02T04:41:00.000Z');
  assert.equal(new Date(latestDeploySlot(at('2026-12-02T14:41:00Z'))).toISOString(), '2026-12-02T14:41:00.000Z');
  assert.equal(new Date(latestDeploySlot(at('2026-12-02T03:00:00Z'))).toISOString(), '2026-12-01T14:41:00.000Z', 'before 05:41: yesterday afternoon');
  assert.equal(new Date(latestDeploySlot(at('2027-06-15T04:00:00Z'))).toISOString(), '2027-06-15T03:41:00.000Z', 'summer: UTC+2');
});

test('no build since the slot: start one', () => {
  const d = deployDecision({ nowMs: at('2026-12-02T04:46:00Z'), deployRuns: [run('2026-12-01T23:07:17Z')] });
  assert.equal(d.action, 'deploy');
  assert.equal(d.slot, '2026-12-02T04:41:00.000Z');
});

test('a build that started after the slot, or one still running: nothing to do', () => {
  assert.equal(deployDecision({ nowMs: at('2026-12-02T05:10:00Z'), deployRuns: [run('2026-12-02T04:47:00Z'), run('2026-12-01T23:07:17Z')] }).action, 'none');
  assert.equal(deployDecision({ nowMs: at('2026-12-02T04:46:00Z'), deployRuns: [run('2026-12-02T04:30:00Z', 'in_progress')] }).action, 'none');
  assert.equal(deployDecision({ nowMs: at('2026-12-02T04:46:00Z'), deployRuns: [run('2026-12-02T04:30:00Z', 'queued')] }).action, 'none');
});

test(`only within ${DEPLOY_WINDOW_MS / 3_600_000} hours after a slot; GitHub's own late run stays as a fallback`, () => {
  const late = at('2026-12-02T04:41:00Z') + DEPLOY_WINDOW_MS;
  assert.equal(deployDecision({ nowMs: late, deployRuns: [] }).action, 'none');
  assert.equal(deployDecision({ nowMs: late - 60_000, deployRuns: [] }).action, 'deploy');
});

test('without the run list it never starts a build blind', () => {
  assert.equal(deployDecision({ nowMs: at('2026-12-02T04:46:00Z'), deployRuns: null }).action, 'none');
});
