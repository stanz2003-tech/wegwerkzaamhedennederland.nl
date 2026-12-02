/**
 * When the watchdog starts the site build (deploy.yml) itself. Pure; tested in
 * test/deploy-plan.test.mjs, used by tick.mjs.
 *
 * deploy.yml asks GitHub for a run at 04:41 and 14:41 UTC: road, place and list pages carry a
 * snapshot of the data in their HTML (titles of /dit-weekend/, "Stand …" in descriptions), and
 * pages quiet for 60 days get noindex. In late November 2026 GitHub started those runs 7 to 9 hours
 * late or not at all (1 December: one run, at 23:07 UTC; 2 December: none by 17:15 UTC), so that
 * HTML lagged up to a day. The Worker's cron fires every five minutes and does not drift, so it
 * starts the build at the same moments in Amsterdam time. GitHub's schedule stays as a fallback
 * for when the Worker is down; a second build on the same day does no harm (deploy.yml cancels
 * one in progress).
 */

export const DEPLOY_WORKFLOW = 'deploy.yml';

/** Build moments in Amsterdam time: 04:41 / 14:41 UTC in winter, the moments deploy.yml was meant for. */
export const DEPLOY_SLOTS = [
  [5, 41],
  [15, 41],
];

/** After a slot the watchdog acts within this window; later, GitHub's own (late) run takes over. */
export const DEPLOY_WINDOW_MS = 3 * 3_600_000;

const ACTIVE = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending']);
const DAY_MS = 86_400_000;

const HOUR_MS = 3_600_000;

/** 01:00 UTC on the last Sunday of `month` (0-based) of `year`: when EU summer time starts or ends. */
function lastSundayOneUtc(year, month) {
  const last = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, last.getUTCDate() - last.getUTCDay(), 1);
}

/**
 * Amsterdam's offset from UTC at `ms`: +2 h from the last Sunday of March to the last Sunday of
 * October (01:00 UTC both), +1 h otherwise. Plain arithmetic on purpose: one Intl.DateTimeFormat
 * per call cost 42 ms on a cold Worker start, against 10 ms of CPU on the Free plan (review
 * 2026-12-02). test/deploy-plan.test.mjs checks it against Intl around every switch to 2028.
 */
export function amsterdamOffsetMs(ms) {
  const year = new Date(ms).getUTCFullYear();
  return ms >= lastSundayOneUtc(year, 2) && ms < lastSundayOneUtc(year, 9) ? 2 * HOUR_MS : HOUR_MS;
}

/** The UTC instant of hh:mm Amsterdam time on the Amsterdam day of `dayMs`. */
function amsterdamInstant(dayMs, hour, minute) {
  const offset = amsterdamOffsetMs(dayMs);
  const local = new Date(dayMs + offset);
  const guess = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, minute) - offset;
  // Correct once for a DST switch between the day's start and the slot.
  return guess + offset - amsterdamOffsetMs(guess);
}

/** The most recent build moment at or before `nowMs`, in ms. */
export function latestDeploySlot(nowMs) {
  let best = -Infinity;
  for (const day of [nowMs, nowMs - DAY_MS]) {
    for (const [hour, minute] of DEPLOY_SLOTS) {
      const slot = amsterdamInstant(day, hour, minute);
      if (slot <= nowMs && slot > best) best = slot;
    }
  }
  return best;
}

/** True when `nowMs` lies within the window after a build moment (tick.mjs only then asks GitHub). */
export function inDeployWindow(nowMs) {
  return nowMs - latestDeploySlot(nowMs) < DEPLOY_WINDOW_MS;
}

/**
 * Start a build when no Deploy run was created since the latest slot and none is running.
 * @param {{ nowMs: number, deployRuns: { created_at: string, status: string }[] | null }} input
 * @returns {{ action: 'deploy' | 'none', slot: string, reason: string }}
 */
export function deployDecision({ nowMs, deployRuns }) {
  const slotMs = latestDeploySlot(nowMs);
  const slot = new Date(slotMs).toISOString();
  if (nowMs - slotMs >= DEPLOY_WINDOW_MS) return { action: 'none', slot, reason: 'Buiten het venster na het bouwmoment; GitHub zelf is de reserve.' };
  if (!Array.isArray(deployRuns)) return { action: 'none', slot, reason: 'Geen lijst met Deploy-runs; niet blind bouwen.' };
  if (deployRuns.some((r) => Date.parse(r.created_at) >= slotMs)) return { action: 'none', slot, reason: 'Er is al een Deploy gestart na het bouwmoment.' };
  if (deployRuns.some((r) => ACTIVE.has(r.status))) return { action: 'none', slot, reason: 'Er loopt nog een Deploy.' };
  return { action: 'deploy', slot, reason: 'Geen Deploy sinds het bouwmoment: de waakhond start er een.' };
}
