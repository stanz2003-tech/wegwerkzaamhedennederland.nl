/**
 * What every cell of the 14-day strip on a road or place page says, as plain data (the DOM is
 * ui/forecast-strip.ts). Pure; unit-tested in web/test/strip-model.test.mjs.
 *
 * A strip where every day read "Closed in one direction · 17 × one direction · 31 × delays"
 * could not answer "which day is better?". So:
 *   - the headline of a cell stays its heaviest verdict over ALL items (`cell.worst`, never lighter);
 *   - measures that are the same every day, all day ("end date unknown" closures) are named once
 *     above the strip and drawn as a top edge in every cell, instead of making all days look alike;
 *   - a four-part bar (night · morning · afternoon · evening) shows what else applies, and when;
 *   - the second line names where ("near Swanley and 2 other places") and when, in the real hours
 *     of those items ("20:00–04:30", data/time-phrase.ts daySpan) — never a count of level ids,
 *     and not the hours of the parts ("18:00–24:00" for that closure).
 * Every level here comes from selectInWindow through data/forecast.ts; nothing is judged anew.
 */
import { itemPlaceName, wherePhrase, type AnswerSubject } from '../data/answer';
import {
  PAGE_STRIP_DAYS,
  constantIds,
  dayParts,
  dayStrip,
  relativeDayLabel,
  selectInWindow,
  type AnsweredItem,
  type ConstantItem,
  type DayCell,
  type DayPartCell,
  type ForecastItem,
} from '../data/forecast';
import { MS } from '../data/time';
import { daySpan } from '../data/time-phrase';
import { VERDICT_META, type VehicleMode, type VerdictLevel } from '../data/verdict';
import { endDayLabel, isLondonMidnight } from '../data/words';
import { fmtDayTime, fmtWeekdayShort } from './format';
import { dayLong } from './when-words';

/** How many "Every day, all day" sentences are written out before "and N more". */
export const MAX_CONSTANT_LINES = 2;
/** The opening of every constant sentence above the strip. */
export const CONSTANT_PREFIX = 'Every day, all day: ';
/** The headline of a day without anything listed (never "clear": nothing listed is no promise). */
export const NOTHING_LISTED = 'Nothing listed';

export interface StripCellModel {
  cell: DayCell;
  /** "today" / "tomorrow" / "Wed 30" */
  name: string;
  /** The cell's headline level: the heaviest verdict of every item that day (`cell.worst`). */
  level: VerdictLevel | null;
  /** "Closed in one direction", or "Nothing listed" for an empty day. */
  headline: string;
  /** Night, morning, afternoon, evening — without the every-day measures. */
  parts: DayPartCell[];
  /** Level of the every-day measures (the cell's top edge); null when there are none. */
  edge: VerdictLevel | null;
  /** "near Swanley and 2 other places · 20:00–04:00", "+ road closed near Hextable", "nothing else", ''. */
  line: string;
  /** The whole cell as one sentence, for screen readers (there is no tooltip). */
  aria: string;
}

export interface StripModel {
  cells: StripCellModel[];
  /** The every-day measures, heaviest first. */
  constants: ConstantItem[];
  /** "Every day, all day: closed in one direction near Swanley (end date unknown)", at most MAX_CONSTANT_LINES. */
  constantLines: string[];
  /** Every-day measures beyond the written-out lines. */
  moreConstants: number;
}

const lower = (level: VerdictLevel): string => VERDICT_META[level].label.toLowerCase();

/** "near Swanley" / "between Jct 2 and Jct 3" on a road page; the street on a place page. */
export function placeOf(x: AnsweredItem, subject: AnswerSubject): string {
  if (subject.kind === 'road') return wherePhrase(x, subject);
  return itemPlaceName(x.item) ?? wherePhrase(x, subject);
}

/** "near Swanley and 2 other places" — the places of the given rows, the first one named. */
export function placesPhrase(rows: readonly AnsweredItem[], subject: AnswerSubject): string {
  const names = Array.from(new Set(rows.map((x) => placeOf(x, subject)).filter((s) => s !== '')));
  const first = names[0];
  if (!first) return '';
  const others = names.length - 1;
  return others > 0 ? `${first} and ${others} other ${others === 1 ? 'place' : 'places'}` : first;
}

/** "until Fri 2 Oct 18:00", "until the end of Fri 2 Oct" for a date-only end, or "end date unknown". */
function untilWords(endIso: string | undefined): string {
  const end = endIso ? Date.parse(endIso) : Number.NaN;
  if (!Number.isFinite(end)) return 'end date unknown';
  return isLondonMidnight(end) ? `until the end of ${endDayLabel(end)}` : `until ${fmtDayTime(end)}`;
}

function constantLine(c: ConstantItem, item: ForecastItem | undefined, subject: AnswerSubject): string {
  if (!item) return `${CONSTANT_PREFIX}${lower(c.level)}`;
  const place = placeOf({ item, verdict: { level: c.level, label: VERDICT_META[c.level].label } }, subject);
  return `${CONSTANT_PREFIX}${lower(c.level)}${place ? ` ${place}` : ''} (${untilWords(item.f.properties.end)})`;
}

function cellModel(cell: DayCell, items: readonly ForecastItem[], kept: readonly ForecastItem[], edge: VerdictLevel | null, excluded: ReadonlySet<string>, mode: VehicleMode, now: number, subject: AnswerSubject): StripCellModel {
  const name = relativeDayLabel(cell, now, `${fmtWeekdayShort(cell.from)} ${new Date(cell.from + 12 * MS.hour).getUTCDate()}`);
  const parts = dayParts(items, mode, cell, now, excluded);
  const day = dayLong(cell.from);
  if (cell.worst === null) {
    return { cell, name, level: null, headline: NOTHING_LISTED, parts, edge: null, line: '', aria: `${day}: ${NOTHING_LISTED.toLowerCase()}` };
  }
  const headline = VERDICT_META[cell.worst].label;
  const judged = { from: Math.max(cell.from, now), to: cell.to };
  const rest = selectInWindow(kept, mode, judged.from, judged.to, now);
  const restWorst = rest.worst;
  let line: string;
  let aria: string;
  if (restWorst === null) {
    line = edge ? 'nothing else' : '';
    aria = `${day}: ${headline.toLowerCase()}${edge ? '; nothing else' : ''}`;
  } else {
    const heaviest = rest.items.filter((x) => x.verdict.level === restWorst);
    const where = placesPhrase(heaviest, subject);
    const span = daySpan(heaviest.map((x) => x.item), mode, restWorst, cell, judged);
    const what = [where, span].filter((s): s is string => !!s);
    if (edge) {
      // Another level than the headline: name it, so "near Swanley" cannot be read as the closure.
      line = [`+ ${lower(restWorst)}${where ? ` ${where}` : ''}`, span].filter(Boolean).join(' · ');
      aria = `${day}: ${headline.toLowerCase()}; also ${[lower(restWorst), ...what].join(' ')}`;
    } else {
      line = what.join(' · ');
      aria = `${day}: ${[headline.toLowerCase(), ...what].join(' ')}`;
    }
  }
  return { cell, name, level: cell.worst, headline, parts, edge, line, aria };
}

export function buildStripModel(items: readonly ForecastItem[], mode: VehicleMode, now: number, subject: AnswerSubject, days = PAGE_STRIP_DAYS): StripModel {
  const cells = dayStrip(items, mode, now, days);
  const constants = constantIds(cells, items, mode, now);
  const excluded = new Set(constants.map((c) => c.id));
  const kept = excluded.size > 0 ? items.filter((it) => !excluded.has(it.f.properties.id)) : items;
  const edge = constants[0]?.level ?? null;
  const byId = new Map(items.map((it) => [it.f.properties.id, it]));
  return {
    cells: cells.map((cell) => cellModel(cell, items, kept, cell.worst === null ? null : edge, excluded, mode, now, subject)),
    constants,
    constantLines: constants.slice(0, MAX_CONSTANT_LINES).map((c) => constantLine(c, byId.get(c.id), subject)),
    moreConstants: Math.max(0, constants.length - MAX_CONSTANT_LINES),
  };
}
