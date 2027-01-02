/**
 * "Wanneer is de A27 dicht?" and "Is er morgen een weg dicht in Deventer?" in at most four short
 * rows: today, tomorrow, the weekend and the first closures after that.
 *
 *   Vandaag t/m zondag   vr 25 – zo 27 dec   13 wegen dicht
 *   Binnenkort                               ma 4 jan 07:00 – vr 8 jan 16:00: Zwolseweg, daarna nog 4 wegen
 *
 * It replaces a block of four questions with a sentence each: on 210 of 248 gemeente pages the
 * answer for tomorrow was "dezelfde afsluiting als vandaag" (2026-12-24). Days that say the same
 * are one row here, and the weekend names only what is new.
 *
 * Every row is an answer of data/answer.ts over its own days, so the agenda and the card count the
 * same. Where nothing is reported it says that, never that a road is open. Pure; unit-tested in
 * web/test/agenda.test.mjs, agenda-days.test.mjs and agenda-coming.test.mjs.
 */
import { comingRow } from './agenda-coming';
import { dayRow, dayViews, noClosureText } from './agenda-days';
import { answerIn, laterThanToday, questionAbout, type AgendaRow, type Question } from './agenda-question';
import { isClosed, type Answer, type AnswerSubject } from './answer';
import type { AnsweredItem, ForecastItem } from './forecast';
import { MS, startOfDay } from './time';
import { dayLabel, dayRangeLabel, heldStretches } from './time-phrase';
import type { VehicleMode } from './verdict';

export type { AgendaRow } from './agenda-question';

/** How far ahead "binnenkort" looks; the wegbeheerders publish little beyond it. */
const LOOK_AHEAD_DAYS = 30;

/** " vanaf do 14 jan", " op do 14 jan" for what is over within a day; '' for what is there today. */
function sinceWhen(items: readonly AnsweredItem[], q: Question, until: number): string {
  const runs = items.flatMap(({ item }) => heldStretches(item, q.mode, q.now, until));
  const first = Math.min(...runs.map((s) => s.start));
  if (!Number.isFinite(first) || first < startOfDay(q.now, 1)) return '';
  const isOneDay = runs.every((s) => startOfDay(s.start) === startOfDay(first) && s.end - s.start < MS.day);
  return ` ${isOneDay ? 'op' : 'vanaf'} ${dayLabel(first)}`;
}

/** Nothing is shut in all these days: one row, that never says the road is open. */
function quietRow(ahead: Answer, q: Question, until: number, lastDay: number): AgendaRow {
  const days = Math.round((startOfDay(lastDay) - startOfDay(q.now)) / MS.day) + 1;
  return {
    id: 'vandaag',
    label: days > 1 ? `Komende ${days} dagen` : 'Vandaag',
    date: dayRangeLabel(q.now, lastDay),
    level: ahead.level ?? 'geen',
    text: noClosureText(ahead.items, (items) => sinceWhen(items, q, until)),
  };
}

/**
 * The rows for one road or place; empty when nothing at all is reported for this mode (the card
 * says that already).
 *
 * @param horizonMs  `Meta.horizon.until` as ms: the agenda says nothing about days after it.
 */
export function agendaRows(items: readonly ForecastItem[], mode: VehicleMode, subject: AnswerSubject, now: number, horizonMs?: number): AgendaRow[] {
  const today = questionAbout({ items, mode, subject, now, horizonMs });
  const look = now + LOOK_AHEAD_DAYS * MS.day;
  const until = horizonMs !== undefined && Number.isFinite(horizonMs) ? Math.min(look, horizonMs) : look;
  // The data end halfway a day: what starts that evening is not in them, so that day is not promised.
  const lastDay = Math.max(startOfDay(until) - 1, now);
  const ahead = answerIn(today, now, until);
  if (ahead.items.length === 0) return [];
  if (!ahead.items.some(isClosed)) return [quietRow(ahead, today, until, lastDay)];
  const later = laterThanToday(today);
  const views = dayViews(today, later);
  const coming = comingRow(ahead, views, later, until, lastDay);
  return [...views.map(dayRow), ...(coming ? [coming] : [])];
}
