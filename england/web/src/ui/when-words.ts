/**
 * The moment of a question in words, for the answer card's question ("Can I get through on the
 * M25 on Wednesday 30 September?"), the strip cells' aria-labels and the "When?" hint. One module
 * for the map panel and the entity pages, so both ask the same question the same way.
 * Pure; the words come from data/words.ts (Europe/London).
 */
import { DAY_PARTS, dayWindow, startOfDay, timeWindowBounds, timeWindowRange, zonedParts, type DayPart, type TimeWindowId } from '../data/time';
import type { VehicleMode } from '../data/verdict';
import { MONTHS_LONG, WEEKDAYS_LONG } from '../data/words';
import { fmtTime, fmtWeekdayShort } from './format';

/** "Wednesday 30 September" */
export function dayLong(ms: number): string {
  const p = zonedParts(ms);
  return `${WEEKDAYS_LONG[p.weekday]} ${p.day} ${MONTHS_LONG[p.month - 1]}`;
}

/** "Saturday 3 October at 08:00" */
export function momentLong(ms: number): string {
  return `${dayLong(ms)} at ${fmtTime(ms)}`;
}

/** "today" / "tomorrow" / "Wednesday 30 September" for the day that starts at `dayStart`. */
export function relativeDayLong(dayStart: number, now: number): string {
  if (dayStart === startOfDay(now)) return 'today';
  if (dayStart === startOfDay(now, 1)) return 'tomorrow';
  return dayLong(dayStart);
}

const hourLabel = (n: number): string => `${String(n).padStart(2, '0')}:00`;

/** "morning (06:00–12:00)" */
export function partWords(part: DayPart): string {
  const p = DAY_PARTS.find((x) => x.id === part);
  if (!p) return part;
  return `${p.label.toLowerCase()} (${hourLabel(p.fromHour)}–${hourLabel(p.toHour)})`;
}

/** "Wednesday 30 September" or "Wednesday 30 September in the morning (06:00–12:00)"; '' for a bad date. */
export function dayQuestionWords(date: string, part: DayPart | null, now: number): string {
  const w = dayWindow(date);
  if (!w) return '';
  const day = relativeDayLong(w.from, now);
  if (!part) return day;
  return `${day} ${part === 'night' ? 'during the' : 'in the'} ${partWords(part)}`;
}

function weekdayTime(ms: number): string {
  return `${fmtWeekdayShort(ms)} ${fmtTime(ms)}`;
}

/** "now" / "today" / "tomorrow" / "this weekend (Fri 20:00 to Mon 06:00)" for a "When?" chip. */
export function windowQuestionWords(id: TimeWindowId, now: number): string {
  switch (id) {
    case 'now':
    case 'today':
    case 'tomorrow':
    case 'tonight':
      return id;
    case 'weekend': {
      const { from, to } = timeWindowRange(id, now);
      const started = from > timeWindowBounds(id, now).from;
      return `this weekend (${started ? 'now' : weekdayTime(from)} to ${weekdayTime(to)})`;
    }
    default:
      return id === '7d' ? 'in the next 7 days' : 'in the next 30 days';
  }
}

/** A day or moment named by its weekday takes "on": "on Wednesday 30 September". */
function withPreposition(when: string): string {
  return WEEKDAYS_LONG.some((d) => when.startsWith(`${d} `)) ? `on ${when}` : when;
}

/**
 * The question itself: "Can I get through on the M25 on Saturday 3 October at 08:00?" (`when`
 * from the helpers above), or for a place "Can I get through Otley today?". Every mode asks the
 * same question; the verdict under it is computed for the mode.
 */
export function questionText(subject: { road?: string | null; subject?: string }, _mode: VehicleMode, when: string): string {
  const at = when ? ` ${withPreposition(when)}` : '';
  return subject.road ? `Can I get through on the ${subject.road}${at}?` : `Can I get through ${subject.subject ?? 'this area'}${at}?`;
}
