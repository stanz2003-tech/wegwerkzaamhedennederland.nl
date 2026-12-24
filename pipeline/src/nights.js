/**
 * A week of night closures filed as one window.
 *
 * Rijkswaterstaat plans "nachtelijke afsluitingen" as one object from Monday 21:00 to Friday 05:00 and
 * states no working times: only the words say that the road is open by day. With "De A12 is dicht" in
 * the same melding the road read shut for 80 hours on end (RWS01_SP468734, 18 to 22 January 2027).
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A window of nights starts in the evening and ends in the morning, on the Dutch clock. */
const EVENING_FROM_HOUR = 18;
const MORNING_TO_HOUR = 9;

const NIGHTS_RE = /\bnacht(?:elijke\s+)?afsluitingen\b|\b(?:\d+|twee|drie|vier|vijf)\s+nachten\b/i;
/** Not nights alone: then the whole window stays, the stricter reading. */
const MORE_THAN_NIGHTS_RE = /weekend|\bdagen\b|\bdag en nacht\b|doorlopend|\bcontinu/i;

const LOCAL_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hourCycle: 'h23' });
/** @param {number} ms */
const localHour = (ms) => Number(LOCAL_HOUR.format(ms));

/**
 * The same clock time a number of days on. The change of the clock moves a night by an hour, never
 * its hours; the drift is taken the short way round midnight.
 * @param {number} ms
 * @param {number} days
 */
function sameClockTime(ms, days) {
  const moved = ms + days * DAY_MS;
  const drift = ((localHour(ms) - localHour(moved) + 36) % 24) - 12;
  return moved + drift * HOUR_MS;
}

/** @param {number} ms */
const toIso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

/**
 * The separate nights inside the window of a record, when the words speak of nights and nothing
 * else and the window runs from an evening to a later morning.
 * @param {{ start?: string, end?: string, periods?: [string, string | undefined][] }} record
 * @param {string} text  everything the publisher wrote in the situation
 * @returns {[string, string][] | undefined}
 */
export function nightsOf(record, text) {
  if (record.periods?.length || !NIGHTS_RE.test(text) || MORE_THAN_NIGHTS_RE.test(text)) return undefined;
  const start = Date.parse(record.start ?? '');
  const end = Date.parse(record.end ?? '');
  if (!(end - start > DAY_MS)) return undefined; // one night is its own window; NaN ends here as well
  if (localHour(start) < EVENING_FROM_HOUR || localHour(end) > MORNING_TO_HOUR) return undefined;
  const evenings = Array.from({ length: Math.ceil((end - start) / DAY_MS) }, (_, i) => sameClockTime(start, i)).filter((ms) => ms < end);
  return evenings.map((ms, i) => [toIso(ms), toIso(sameClockTime(end, i - evenings.length + 1))]);
}
