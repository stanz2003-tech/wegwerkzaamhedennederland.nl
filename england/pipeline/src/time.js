/**
 * Time helpers. Everything the sources publish is UTC; the clock that gives a date its meaning
 * is Europe/London (a Street Manager "date" is midnight in London, 23:00Z in summer).
 *
 * Window logic for items with fixed periods (National Highways nights, TfL schedules):
 * - active   = now inside one of the periods when the item has periods, else start ≤ now ≤ end
 *              (missing end = open ended).
 * - ended    = end (or the last period end) more than 1 h ago → excluded.
 * - upcoming = not active, not ended, start within 30 days.
 * - future   = starts later than 30 days → excluded.
 */

export const UPCOMING_DAYS = 30;
export const ENDED_GRACE_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const LONDON_CLOCK = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Wall clock in London at `ms`.
 * @param {number} ms
 * @returns {{ date: string, hour: number, minute: number }}  date as YYYY-MM-DD
 */
export function londonClock(ms) {
  const parts = LONDON_CLOCK.formatToParts(new Date(ms));
  const get = (/** @type {string} */ type) => parts.find((p) => p.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24, minute: Number(get('minute')) };
}

/**
 * Midnight in London of the day `ms` falls in, as epoch ms.
 * @param {number} ms
 */
export function startOfLocalDay(ms) {
  const { hour, minute } = londonClock(ms);
  // Subtracting the wall-clock time of day lands on local midnight without knowing the offset.
  // The clocks change at 01:00 and 02:00, so on those two days the first guess can be an hour
  // off; one more look at the clock corrects it.
  const guess = ms - (hour * 60 + minute) * MINUTE_MS - (ms % MINUTE_MS);
  const check = londonClock(guess);
  if (check.hour === 0 && check.minute === 0) return guess;
  return check.hour === 23 ? guess + MINUTE_MS * 60 : guess - check.hour * 60 * MINUTE_MS;
}

/**
 * The first London midnight after `ms` (for a moment at midnight: the next one).
 * @param {number} ms
 */
export function nextLocalMidnight(ms) {
  // 26 hours on from the start of the day is early in the next day on 23, 24 and 25 hour days.
  return startOfLocalDay(startOfLocalDay(ms) + 26 * 60 * MINUTE_MS);
}

/**
 * True when `ms` is exactly midnight in London: a date without a time of day.
 * @param {number} ms
 */
export function isLocalMidnight(ms) {
  // London is on UTC or an hour ahead of it, so its midnight is 00:00Z or 23:00Z. Checking that
  // first spares the (slow) time zone lookup for every time that cannot be midnight.
  const sinceUtcMidnight = ((ms % DAY_MS) + DAY_MS) % DAY_MS;
  if (sinceUtcMidnight !== 0 && sinceUtcMidnight !== 23 * 60 * MINUTE_MS) return false;
  const { hour, minute } = londonClock(ms);
  return hour === 0 && minute === 0;
}

/** @typedef {'active'|'upcoming'|'ended'|'future'|'invalid'} WindowState */

/**
 * Parse an ISO timestamp to epoch ms; undefined when missing or unparseable.
 * @param {unknown} iso
 */
export function toMs(iso) {
  if (typeof iso !== 'string' || iso === '') return undefined;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : undefined;
}

/**
 * ISO 8601 UTC at minute precision: "2026-09-07T19:11:00Z".
 * @param {string | number | undefined} value
 */
export function toMinuteIso(value) {
  const ms = typeof value === 'number' ? value : toMs(value);
  if (ms === undefined || !Number.isFinite(ms)) return undefined;
  return new Date(Math.floor(ms / MINUTE_MS) * MINUTE_MS).toISOString().replace('.000Z', 'Z');
}

/**
 * @param {{ start?: string, end?: string, periods?: [string, string|undefined][] }} item
 * @param {number} nowMs
 * @returns {WindowState}
 */
export function windowState(item, nowMs) {
  const start = toMs(item.start);
  const end = toMs(item.end);
  if (start === undefined && end === undefined) return 'invalid';
  const periods = usablePeriods(item.periods);

  const lastEnd = periods.length > 0 ? maxPeriodEnd(periods, end) : end;
  if (lastEnd !== undefined && lastEnd < nowMs - ENDED_GRACE_MS) return 'ended';
  if (end !== undefined && end < nowMs - ENDED_GRACE_MS) return 'ended';

  if (periods.length > 0) {
    if (periods.some(([s, e]) => s <= nowMs && (e === undefined || e >= nowMs))) return 'active';
  } else if ((start === undefined || start <= nowMs) && (end === undefined || end >= nowMs)) {
    return 'active';
  }

  const nextStart = periods.length > 0 ? nextPeriodStart(periods, nowMs) ?? start : start;
  // Nothing lies ahead any more, so we are inside the one hour grace window after the end: keep
  // the item active instead of filing it as "planned" with a start in the past.
  if (nextStart === undefined || nextStart <= nowMs) return 'active';
  if (nextStart > nowMs + UPCOMING_DAYS * DAY_MS) return 'future';
  return 'upcoming';
}

/**
 * Periods that have not ended before the start of today (London), as minute ISO pairs, sorted,
 * overlapping or touching ones merged. Trimming on the day rather than on the run clock keeps
 * the published list the same all day, so a detail shard only changes when a measure changes.
 * @param {[number, number][]} periods  epoch ms pairs
 * @param {number} nowMs
 * @returns {[string, string][]}
 */
export function publishedPeriods(periods, nowMs) {
  const from = startOfLocalDay(nowMs);
  const sorted = periods.filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s && e >= from).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  /** @type {[number, number][]} */
  const merged = [];
  for (const [s, e] of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && s <= prev[1]) {
      if (e > prev[1]) prev[1] = e;
      continue;
    }
    merged.push([s, e]);
  }
  return merged.map(([s, e]) => [/** @type {string} */ (toMinuteIso(s)), /** @type {string} */ (toMinuteIso(e))]);
}

/**
 * @param {[string, string|undefined][] | undefined} periods
 * @returns {[number, number|undefined][]}
 */
function usablePeriods(periods) {
  if (!periods) return [];
  /** @type {[number, number|undefined][]} */
  const out = [];
  for (const [s, e] of periods) {
    const sMs = toMs(s);
    if (sMs === undefined) continue;
    out.push([sMs, toMs(e)]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** @param {[number, number|undefined][]} periods @param {number | undefined} fallback */
function maxPeriodEnd(periods, fallback) {
  let max;
  for (const [, e] of periods) {
    if (e === undefined) return undefined; // open ended period → never "ended" by periods
    if (max === undefined || e > max) max = e;
  }
  return max ?? fallback;
}

/** @param {[number, number|undefined][]} periods @param {number} nowMs */
function nextPeriodStart(periods, nowMs) {
  for (const [s] of periods) if (s > nowMs) return s;
  return undefined;
}
