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

// Review 2026-12-02: one Intl.DateTimeFormat per call cost 42 ms on a cold start and 2.7 ms a
// tick warm, against the 10 ms CPU of the Workers Free plan, which would also stop the chain
// restart. The offset is plain arithmetic now (the EU rule); this proves it matches Intl.
test('the Amsterdam offset matches Intl every half hour around both switches, 2026–2028', async () => {
  const { amsterdamOffsetMs } = await import('../deploy-plan.mjs');
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const intlOffset = (ms) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60_000) * 60_000;
  };
  for (const around of ['2026-03-29', '2026-10-25', '2027-03-28', '2027-10-31', '2028-03-26', '2028-10-29', '2026-12-31', '2027-07-01']) {
    const mid = Date.parse(`${around}T01:00:00Z`);
    for (let ms = mid - 36 * 3_600_000; ms <= mid + 36 * 3_600_000; ms += 1_800_000) {
      assert.equal(amsterdamOffsetMs(ms), intlOffset(ms), new Date(ms).toISOString());
    }
  }
});

test('a tick costs well under a millisecond of slot maths', async () => {
  const { inDeployWindow } = await import('../deploy-plan.mjs');
  const now = Date.parse('2026-12-02T04:46:00Z');
  const t = performance.now();
  for (let i = 0; i < 1000; i++) {
    inDeployWindow(now + i * 300_000);
    deployDecision({ nowMs: now + i * 300_000, deployRuns: [] });
  }
  assert.ok((performance.now() - t) / 1000 < 0.2, 'average per tick under 0.2 ms');
});
