/**
 * AWV Werf timestamps carry no zone ("2026-11-29T00:00:00"): they are wall-clock time in Belgium.
 * Conversion to and from UTC, summer time included, without a date library.
 */

const ZONE = 'Europe/Brussels';
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/;
const ZONED_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

const wallClockFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * The Belgian wall clock at an instant, written as if it were UTC.
 * @param {number} ms
 * @returns {number}
 */
function wallClock(ms) {
  /** @type {Record<string, number>} */
  const p = {};
  for (const part of wallClockFormat.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** @param {number} ms */
function offsetMs(ms) {
  return wallClock(ms) - Math.floor(ms / 1000) * 1000;
}

/**
 * Belgian local time → epoch ms. A value that does carry a zone is taken as it is. An hour that
 * does not exist (the night summer time starts) moves one hour on; an hour that occurs twice (the
 * night it ends) is read as the second one, winter time.
 * @param {unknown} value   "2026-11-29T00:00:00"
 * @returns {number | undefined} undefined when the value is not a date and time
 */
export function brusselsLocalToMs(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (ZONED_RE.test(text)) {
    const ms = Date.parse(text);
    return Number.isFinite(ms) ? ms : undefined;
  }
  const m = LOCAL_RE.exec(text);
  if (!m) return undefined;
  const [year, month, day, hour, minute, second] = m.slice(1).map((v) => Number(v ?? 0));
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(wall);
  // Date.UTC rolls 31 February over into March: such a value is not a date.
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return undefined;
  const first = wall - offsetMs(wall);
  return wall - offsetMs(first);
}

/**
 * Epoch ms → Belgian local time without zone, the form the WFS filter compares with.
 * @param {number} ms
 * @returns {string} "2026-12-08T23:35:41"
 */
export function brusselsLocalIso(ms) {
  return new Date(wallClock(ms)).toISOString().slice(0, 19);
}
