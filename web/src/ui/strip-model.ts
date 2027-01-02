/**
 * What every cell of the 14-day strip on a road or place page says, as plain data (the DOM is
 * ui/forecast-strip.ts). Pure; unit-tested in web/test/strip-model.test.mjs.
 *
 * A strip where every day read "Rijbaan dicht · 17 rijbaan · 31 hinder" could not answer "which
 * day is better?" (vooruit-2, taal-9, overzicht-5). So:
 *   - the headline of a cell is its heaviest verdict over ALL items (`cell.worst`, never lighter);
 *   - a four-part bar (nacht · ochtend · middag · avond) shows the heaviest verdict of each part;
 *   - which roads, and what changes when, is in the agenda above the strip (data/agenda.ts);
 *   - the sentence for screen readers tells measures that are the same every day, all day
 *     ("einde onbekend" closures) apart from the rest, with where ("bij Houten en 2 andere
 *     plekken") and when, in the real hours of those items ("21:00–05:30", data/time-phrase.ts
 *     daySpan, not the hours of the parts: review 2026-10-16).
 * Every level here comes from selectInWindow through data/forecast.ts; nothing is judged anew.
 */
import type { AnswerSubject } from '../data/answer';
import { wherePhrase } from '../data/closed-ways';
import {
  PAGE_STRIP_DAYS,
  constantIds,
  dayParts,
  dayStrip,
  relativeDayLabel,
  selectInWindow,
  type AnsweredItem,
  type DayCell,
  type DayPartCell,
  type ForecastItem,
} from '../data/forecast';
import { MS } from '../data/time';
import { daySpan } from '../data/time-phrase';
import { VERDICT_META, type VehicleMode, type VerdictLevel } from '../data/verdict';
import { itemPlaceName } from '../data/way-name';
import { fmtWeekdayShort } from './format';
import { dayLong } from './when-words';

export interface StripCellModel {
  cell: DayCell;
  /** "vandaag" / "morgen" / "wo 30" */
  name: string;
  /** The cell's headline level: the heaviest verdict of every item that day (`cell.worst`). */
  level: VerdictLevel | null;
  /** "Rijbaan dicht", or "Niets gemeld" for an empty day. */
  headline: string;
  /** Night, morning, afternoon, evening. */
  parts: DayPartCell[];
  /** The whole cell as one sentence, for screen readers (there is no tooltip). */
  aria: string;
}

export interface StripModel {
  cells: StripCellModel[];
}

const lower = (level: VerdictLevel): string => VERDICT_META[level].label.toLowerCase();

/** "bij Houten" / "tussen Vianen en Everdingen" on a road page; the street on a place page. */
export function placeOf(x: AnsweredItem, subject: AnswerSubject): string {
  if (subject.kind === 'road') return wherePhrase(x, subject);
  return itemPlaceName(x.item) ?? wherePhrase(x, subject);
}

/** "bij Houten en 2 andere plekken" — the places of the given rows, the first one named. */
export function placesPhrase(rows: readonly AnsweredItem[], subject: AnswerSubject): string {
  const names = Array.from(new Set(rows.map((x) => placeOf(x, subject)).filter((s) => s !== '')));
  const first = names[0];
  if (!first) return '';
  const others = names.length - 1;
  return others > 0 ? `${first} en ${others} ${others === 1 ? 'andere plek' : 'andere plekken'}` : first;
}

/** "; daarnaast weg dicht bij Lexmond 21:00–05:00": what applies beside the every-day measures. */
function restSentence(rest: { items: readonly AnsweredItem[]; worst: VerdictLevel | null }, hasConstant: boolean, mode: VehicleMode, cell: DayCell, judged: { from: number; to: number }, subject: AnswerSubject): string {
  if (rest.worst === null) return hasConstant ? '; verder niets' : '';
  const heaviest = rest.items.filter((x) => x.verdict.level === rest.worst);
  const span = daySpan(heaviest.map((x) => x.item), mode, rest.worst, cell, judged);
  const what = [placesPhrase(heaviest, subject), span].filter((s): s is string => !!s);
  // Another level than the headline: name it, so "bij Houten" cannot be read as the closure.
  if (hasConstant) return `; daarnaast ${[lower(rest.worst), ...what].join(' ')}`;
  return what.length > 0 ? ` ${what.join(' ')}` : '';
}

/** @param rest  The items without the every-day measures; the same list when there are none. */
function cellModel(cell: DayCell, items: readonly ForecastItem[], rest: readonly ForecastItem[], mode: VehicleMode, now: number, subject: AnswerSubject): StripCellModel {
  const name = relativeDayLabel(cell, now, `${fmtWeekdayShort(cell.from)} ${new Date(cell.from + 12 * MS.hour).getUTCDate()}`);
  const parts = dayParts(items, mode, cell, now);
  const day = dayLong(cell.from);
  if (cell.worst === null) {
    return { cell, name, level: null, headline: 'Niets gemeld', parts, aria: `${day}: niets gemeld` };
  }
  const headline = VERDICT_META[cell.worst].label;
  const judged = { from: Math.max(cell.from, now), to: cell.to };
  const more = restSentence(selectInWindow(rest, mode, judged.from, judged.to, now), rest !== items, mode, cell, judged, subject);
  return { cell, name, level: cell.worst, headline, parts, aria: `${day}: ${headline.toLowerCase()}${more}` };
}

export function buildStripModel(items: readonly ForecastItem[], mode: VehicleMode, now: number, subject: AnswerSubject, days = PAGE_STRIP_DAYS): StripModel {
  const cells = dayStrip(items, mode, now, days);
  const everyDay = new Set(constantIds(cells, items, mode, now).map((c) => c.id));
  const rest = everyDay.size > 0 ? items.filter((it) => !everyDay.has(it.f.properties.id)) : items;
  return { cells: cells.map((cell) => cellModel(cell, items, rest, mode, now, subject)) };
}
