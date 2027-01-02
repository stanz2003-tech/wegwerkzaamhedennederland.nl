/**
 * The closures of a road or place that still hold a week from now, for its meta description
 * (scripts/lib/text.mjs `closuresDescription`): "Zwolseweg" "tot vr 8 jan", "Merwedebrug–Nieuwendijk"
 * "vr 15 – ma 18 jan". Google shows a description for days after it read the page, so what is over
 * by then may not stand in it: with the build day in title and description the CTR of the motorway
 * pages fell from 2.0% to 1.4% in a week (23–30 November 2026).
 *
 * On a place page only what is filed as "weg dicht" or shut both ways, not a carriageway: the
 * description answers "Welke wegen zijn dicht?". When that is one direction of a numbered road it says
 * so, as on the page of the road itself: "A28 in één richting", "A28 Zuidwolde → De Wijk".
 * Pure; unit-tested in web/test/lasting.test.mjs.
 */
import { answerIn, laterThanToday, questionAbout } from './agenda-question';
import { isClosed, type AnswerSubject } from './answer';
import { byName, closedPlaces, namedFor, placeName, type NamedPlace } from './closed-names';
import { fullClosures, shutWay } from './closed-runs';
import type { ForecastItem } from './forecast';
import { isNight } from './slot-hours';
import { MS, startOfDay } from './time';
import { atLeastLabel, comingPhrase, dayLabel, dayRangeLabel, edgeOf, endLabel, knownEdges, mergeStretches, patternPhrase, streetClosures, without, type ClosedStretch } from './time-phrase';
import type { VehicleMode } from './verdict';

export interface LastingClosure {
  /** "Zwolseweg", "Merwedebrug–Nieuwendijk", "bij Arcen richting Venlo". */
  name: string;
  /** "tot vr 8 jan", "vr 15 – ma 18 jan", "ma 4 – vr 8 jan, elke nacht 21:00–05:00". */
  when: string;
  /** "verder in één richting": nobody gets through on those days, and one direction is shut at other times. */
  tail?: string;
}

export interface LastingClosures {
  /** The first ones, in the order a sentence names them. */
  named: readonly LastingClosure[];
  /**
   * How many more hold too: those past the first ones, and those without a day to name (no end
   * given, or shut now and again later without a pattern). Lent called two streets of January and
   * left out the Griftdijk Noord that its answer card opened with (24 December 2026).
   */
  others: number;
  /** "22 jan": the last day they were looked up for, and of which everything is published. */
  through: string;
}

/** More do not fit in a description. */
const MAX_NAMED = 3;
const LASTING_MS = 7 * MS.day;
/** How far ahead the closures are looked up; the wegbeheerders publish little beyond it. */
const LOOK_AHEAD_MS = 30 * MS.day;
/** A year is enough to find the end of a closure that later meldingen prolong. */
const LONGEST_RUN_MS = 365 * MS.day;
/** One direction shut for no longer than this around a full closure is setting up and clearing away. */
const AROUND_MS = 2 * MS.hour;

/** "tot vr 8 jan": Google shows it for days, the hour is of no use there. */
function dayOnly(label: string): string {
  return label.replace(/ \d{2}:\d{2}$/, '');
}

/** One closure by its days; '' when it runs now and nobody gave an end. */
function stretchDays(run: ClosedStretch, isNow: boolean, edges: readonly number[]): string {
  const edge = edgeOf(run, edges);
  if (edge !== undefined) return isNow ? dayOnly(atLeastLabel(edge)) : `vanaf ${dayLabel(run.start)}`;
  if (!Number.isFinite(run.end)) return isNow ? '' : `vanaf ${dayLabel(run.start)}`;
  if (isNow) return dayOnly(endLabel(run.end));
  // An end at midnight belongs to the day before it.
  const isOneDay = startOfDay(run.end - 1) === startOfDay(run.start) && !isNight(run);
  // "zo 3 – ma 4 jan" for the night between them called the IJ-tunnel shut on both days (25 December 2026).
  return run.end - run.start < MS.day && !isOneDay ? comingPhrase([run], edges) : dayRangeLabel(run.start, run.end - 1);
}

/** The days of the closures in a few words; '' when no single day says it. */
function whenOf(runs: readonly ClosedStretch[], isNow: boolean, edges: readonly number[]): string {
  const [first, ...others] = runs;
  if (!first) return '';
  if (others.length === 0) return stretchDays(first, isNow, edges);
  return isNow ? patternPhrase(runs, edges.length > 0) : comingPhrase(runs, edges);
}

interface Lasting {
  place: NamedPlace;
  runs: readonly ClosedStretch[];
  when: string;
  start: number;
  hasTail: boolean;
}

export function lastingClosures(items: readonly ForecastItem[], mode: VehicleMode, subject: AnswerSubject, now: number, horizonMs?: number): LastingClosures {
  const isRoad = subject.kind === 'road';
  const q = laterThanToday(questionAbout({ items, mode, subject, now, horizonMs }));
  // Whole days: of the day on which the look-ahead or the published planning stops only a part is known.
  const until = Math.max(startOfDay(Math.min(now + LOOK_AHEAD_MS, horizonMs ?? Number.POSITIVE_INFINITY)) - 1, now);
  const isLasting = (runs: readonly ClosedStretch[]): boolean => (runs[0]?.start ?? Number.POSITIVE_INFINITY) <= until && (runs[runs.length - 1]?.end ?? 0) >= now + LASTING_MS;

  /**
   * The closures that may be named, the best first: those that shut it both ways (the N862 opened one
   * way two weeks before "tot zo 28 feb"), then with the ones that leave a direction.
   */
  const choicesFor = (street: readonly ForecastItem[]): ClosedStretch[][] => {
    const end = now + LONGEST_RUN_MS;
    const full = fullClosures(street, mode, now, end);
    return [full, mergeStretches([...full, ...streetClosures(street, mode, now, end, isRoad ? 'rijbaan' : 'dicht')])];
  };
  /**
   * One direction is shut beside the days that are named. The A8 had one weekend and not a word on the
   * two before it; a street in Utrecht one night, and it is shut one way until March (2 January 2027).
   */
  const isShutBeside = (street: readonly ForecastItem[], full: readonly ClosedStretch[]): boolean =>
    streetClosures(street, mode, now, until, isRoad || subject.kind === 'straat' ? 'rijbaan' : 'dicht')
      .flatMap((run) => without(run, full))
      .some((rest) => rest.end >= now + LASTING_MS && rest.end - rest.start > AROUND_MS);
  const found = byName(closedPlaces(answerIn(q, now, until).items.filter(isClosed), subject)).flatMap((place): Lasting[] => {
    const street = q.streetOf(place);
    const edges = knownEdges(street, mode);
    const choices = choicesFor(street).flatMap((runs, i): Lasting[] => {
      const [first] = runs;
      return first && isLasting(runs) ? [{ place, runs, when: whenOf(runs, first.start <= now, edges), start: first.start, hasTail: i === 0 && isShutBeside(street, runs) }] : [];
    });
    // Without a day to name it still counts.
    const best = choices.find((c) => c.when !== '') ?? choices[0];
    return best ? [best] : [];
  });

  /**
   * What is shut now first, with a bridge before the road beside it; on a road then by the day it
   * starts, on a place page in the answer's own order. A closure without a name comes last: "een weg
   * in Dalem" is of little use in a description.
   */
  const rank = ({ place, start }: Lasting): number => {
    if (!isRoad) return 0;
    const isBeside = subject.crossing !== undefined && !place.keys.includes(subject.crossing.on);
    return isBeside ? Math.max(start, now) : start;
  };
  const named = found
    .filter((x) => x.when !== '')
    .sort((a, b) => Number(a.place.name.isNameless) - Number(b.place.name.isNameless) || Number(a.start > now) - Number(b.start > now) || rank(a) - rank(b))
    .slice(0, MAX_NAMED)
    .map(({ place, runs, when, hasTail }) => ({ name: placeName(namedFor(place, shutWay(q.streetOf(place), mode, runs), subject)), when, ...(hasTail ? { tail: 'verder in één richting' } : {}) }));
  return { named, others: found.length - named.length, through: dayLabel(until).split(' ').slice(1).join(' ') };
}
