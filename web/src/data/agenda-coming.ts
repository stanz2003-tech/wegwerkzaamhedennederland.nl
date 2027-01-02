/**
 * The row "Binnenkort" (data/agenda.ts): the first closures after the days above it. A street of those
 * rows is in it when another melding shuts it, when it shuts again for a day or longer, or when it
 * goes from one way to completely shut; one that only comes back for some hours (every Friday, the
 * next nights) when there is nothing new. Pure; unit-tested in web/test/agenda-coming.test.mjs.
 */
import { endOf, toldBy, type DayView } from './agenda-days';
import { answerIn, MAX_NAMES, names, unit, type AgendaRow, type Question } from './agenda-question';
import { isClosed, type Answer } from './answer';
import { byName, closedPlaces, namedFor, placeName, type ClosedPlace, type NamedPlace } from './closed-names';
import { fullClosures, partedRuns, shutWay } from './closed-runs';
import type { ForecastItem } from './forecast';
import { isNight } from './slot-hours';
import { MS, startOfDay } from './time';
import { closedStretches, comingPhrase, dayLabel, dayRangeLabel, edgeOf, knownEdges, periodPhrase, streetClosures, without, type ClosedStretch } from './time-phrase';
import type { VerdictLevel } from './verdict';

/** A year is enough to find the end of a closure that later meldingen prolong. */
const LONGEST_RUN_MS = 365 * MS.day;
const TOUCH_MS = 60_000;

type Runs = readonly [ClosedStretch, ...ClosedStretch[]];

/** The closures of a place that are still to come, and whether they are of the whole road while it is shut one way. */
interface Ahead {
  runs: Runs;
  isWholeRoad: boolean;
  /** The closures of the same kind that the rows above tell about, before the first of `runs`. */
  told: readonly ClosedStretch[];
}

/** A place that shuts after the rows above. */
interface Coming {
  place: NamedPlace;
  /** All that is known about it. */
  street: readonly ForecastItem[];
  ahead: Ahead;
  /** When it first does what the rows above do not tell; undefined when the same work only shuts it again for some hours. */
  newsAt: number | undefined;
}

/** One of the places in the row, in words. */
interface Named {
  place: ClosedPlace;
  runs: Runs;
  /** Where the published hours stop before the works do. */
  edges: readonly number[];
  when: string;
  level: VerdictLevel;
}

/** One of several places that start on the same day: called after its first closure and after all of them. */
interface Beside {
  first: Named;
  all: Named;
  /** Said behind the name when the row dates the first closure only: "(en nog 2 keer)"; '' when that is all. */
  again: string;
}

function aheadOf(street: readonly ForecastItem[], isTold: (run: ClosedStretch) => boolean, q: Question, until: number): Ahead | null {
  const any = streetClosures(street, q.mode, q.now, until + LONGEST_RUN_MS);
  const full = fullClosures(street, q.mode, q.now, until + LONGEST_RUN_MS);
  const isAhead = (s: ClosedStretch): boolean => s.start <= until && !isTold(s);
  const isShutBefore = ({ start }: ClosedStretch): boolean => any.some((s) => s.start < start - TOUCH_MS && s.end >= start);
  const next = any.find(isAhead);
  const wholeRoad = full.find((s) => isAhead(s) && isShutBefore(s));
  const isWholeRoad = wholeRoad !== undefined && (next === undefined || wholeRoad.start < next.start);
  const first = isWholeRoad ? wholeRoad : next;
  if (!first) return null;
  const list = isWholeRoad ? full : any;
  return { runs: [first, ...list.filter((s) => s.start > first.start)], isWholeRoad, told: list.filter((s) => s.start < first.start && isTold(s)) };
}

/** The meldingen that shut the street during one of its closures. */
function shutting(street: readonly ForecastItem[], q: Question, { start, end }: ClosedStretch): ForecastItem[] {
  return street.filter((item) => closedStretches(item, q.mode, start, Math.min(end, start + LONGEST_RUN_MS) - 1).length > 0);
}

function comingOf(place: NamedPlace, isTold: (run: ClosedStretch) => boolean, q: Question, until: number): Coming | null {
  const street = q.streetOf(place);
  const ahead = aheadOf(street, isTold, q, until);
  if (!ahead) return null;
  const before = new Set(ahead.told.flatMap((run) => shutting(street, q, run)));
  const soon = ahead.runs.filter((run) => run.start <= until);
  const isForDays = soon.some((run) => run.end - run.start >= MS.day);
  const news = isForDays ? ahead.runs[0] : soon.find((run) => shutting(street, q, run).some((item) => !before.has(item)));
  return { place, street, ahead, newsAt: news?.start };
}

/**
 * A place with the direction of the closures that the row dates: "op de brug deels in één richting"
 * stood over the weekend in which nobody crosses the Merwedebrug, for a later one (25 December 2026).
 * Only for the places in the row: which way a road is shut takes the most work.
 */
function inWords({ place, street, ahead: { isWholeRoad } }: Coming, runs: Runs, q: Question): Named {
  const edges = knownEdges(street, q.mode);
  const way = shutWay(street, q.mode, runs);
  return {
    place: namedFor(place, isWholeRoad ? { ...way, mixed: 'helemaal dicht' } : way, q.subject),
    runs,
    edges,
    when: comingPhrase(runs, edges),
    level: isWholeRoad || way.items.some((x) => x.verdict.level === 'dicht') ? 'dicht' : 'rijbaan',
  };
}

/**
 * One place that is shut for everyone at one time and one way at another: each with its own dates.
 * "Di 5 jan 20:30–04:00, en nog 2 keer, o.a. ma 11 jan – vr 14 mei: in de tunnel deels in één
 * richting" stood over the four months in which nobody gets through the Westerscheldetunnel without
 * a permit (25 December 2026). Null when all closures are of one kind.
 */
function partedText({ place, street, ahead: { runs } }: Coming, q: Question): string | null {
  const { whole, oneWay } = partedRuns(street, q.mode, runs);
  const [full, half] = [whole[0], oneWay[0]];
  if (!full || !half) return null;
  const edges = knownEdges(street, q.mode);
  const subject = { ...q.subject, isWholeTold: true };
  const nameOf = (list: readonly ClosedStretch[], mixed?: string): string => {
    const way = shutWay(street, q.mode, list);
    return placeName(namedFor(place, mixed === undefined ? way : { ...way, mixed }, subject));
  };
  if (full.start > half.start + TOUCH_MS) {
    const rest = oneWay.flatMap((run) => without(run, whole));
    return `${comingPhrase(oneWay, edges)}: ${nameOf(rest)}, helemaal dicht ${comingPhrase(whole, edges)}`;
  }
  const goesOn = oneWay.some((run) => whole.some((s) => s.start < run.end && s.end > run.start));
  return `${comingPhrase(whole, edges)}: ${nameOf(whole, 'helemaal dicht')}, ${goesOn ? 'verder' : 'later ook'} in één richting`;
}

/* ---------------------------- several on the same day ---------------------------- */

/**
 * That a place shuts again after the closure which the row dates. Its name has the direction of that
 * one: a later closure for everyone is more than "nog 1 keer" one way.
 */
function againNote({ street, ahead: { runs, isWholeRoad } }: Coming, q: Question): string {
  const [first, ...later] = runs;
  if (later.length === 0) return '';
  const isWholeIn = (list: readonly ClosedStretch[]): boolean => partedRuns(street, q.mode, list).whole.length > 0;
  if (!isWholeRoad && !isWholeIn([first]) && isWholeIn(later)) return '(later helemaal dicht)';
  return `(en nog ${knownEdges(street, q.mode).length > 0 ? 'minstens ' : ''}${later.length} keer)`;
}

function besideOthers(c: Coming, q: Question): Beside {
  const first = inWords(c, [c.ahead.runs[0]], q);
  return { first, all: c.ahead.runs.length === 1 ? first : inWords(c, c.ahead.runs, q), again: againNote(c, q) };
}

/** The last day of the first closure; a night belongs to the evening it starts on. Infinity when it has no known end. */
function lastDayOf({ first: { runs: [run], edges } }: Beside): number {
  if (!Number.isFinite(run.end) || edgeOf(run, edges) !== undefined) return Number.POSITIVE_INFINITY;
  return startOfDay(run.end - run.start < MS.day ? run.start : run.end - 1);
}

/** What is said of the first closures of all of them at once. */
interface SharedWhen {
  when: string;
  /** Said behind the names: a day without hours, for nights that differ in theirs. */
  note: string;
}

/**
 * Null when they differ too much for that. Closures of some hours on one day each have their own: "do
 * 21 jan: Molenweg en Zwolseweg" read as shut that whole day. Of many only that they are at night.
 */
function sharedWhen(places: readonly [Beside, ...Beside[]]): SharedWhen | null {
  const [{ first: { runs: [run], edges } }, ...others] = places;
  const said = (when: string, note = ''): SharedWhen => ({ when, note });
  const isSame = (a: number, b: number): boolean => a === b || Math.abs(a - b) <= TOUCH_MS;
  if (others.every(({ first: { runs: [s] } }) => isSame(s.start, run.start) && isSame(s.end, run.end))) return said(comingPhrase([run], edges));
  const lastDays = places.map(lastDayOf);
  const [lastDay = run.start] = lastDays;
  if (lastDays.every((day) => day > run.start)) return said(Number.isFinite(lastDay) && lastDays.every((day) => day === lastDay) ? dayRangeLabel(run.start, lastDay) : `vanaf ${dayLabel(run.start)}`);
  return places.length > MAX_NAMES && places.every((c) => isNight(c.first.runs[0])) ? said(dayLabel(run.start), " ('s nachts)") : null;
}

/** "ma 4 jan: Zwolseweg en Molenweg"; what goes on the longest first, and with its own period when they differ. */
function dayText(places: readonly [Beside, ...Beside[]], q: Question): string {
  const [{ all }, ...rest] = places;
  if (rest.every((c) => c.all.when === all.when)) return `${all.when}: ${names(places.map((c) => c.all.place), q.subject)}`;
  const [longest = places[0], ...others] = [...places].sort((a, b) => (lastDayOf(b) === lastDayOf(a) ? 0 : lastDayOf(b) - lastDayOf(a)));
  const sorted = [longest, ...others] as const;
  const shared = sharedWhen(sorted);
  if (shared !== null) return `${shared.when}: ${names(sorted.map(({ first, again }) => withNote(first.place, again)), q.subject)}${shared.note}`;
  const own = ({ all: { place, runs, edges } }: Beside): string => `${placeName(place)} (${periodPhrase(runs, edges)})`;
  const more = others.length < MAX_NAMES ? others.map(own).join('') : `${others.length} andere ${unit(q.subject, others.length)}`;
  return `${dayLabel(longest.first.runs[0].start)}: ${own(longest)} en ${more}`;
}

function withNote(place: ClosedPlace, note: string): ClosedPlace {
  return note === '' ? place : { ...place, name: { ...place.name, tail: [place.name.tail, note].filter(Boolean).join(' ') } };
}

/* ------------------------------------- row ------------------------------------- */

const ROW = { id: 'binnenkort', label: 'Binnenkort', date: '' } as const;

/**
 * `lastDay`: the last day that is known completely. `ahead`: the answer up to `until`. Null when it
 * has nothing to tell and "geen andere afsluiting gemeld" is not true: a road of the rows above is
 * shut by another melding after them, which can be about a part far off (the N289, 10.7 km).
 */
export function comingRow(ahead: Answer, views: readonly DayView[], q: Question, until: number, lastDay: number): AgendaRow | null {
  const isTold = toldBy(views, q.now);
  const closed = ahead.items.filter((x) => isClosed(x) && q.items.includes(x.item));
  const coming = byName(closedPlaces(closed, q.subject)).flatMap((place) => comingOf(place, isTold, q, until) ?? []);
  const fresh = coming.filter((c) => c.newsAt !== undefined);
  const orderOf = (c: Coming): number => c.newsAt ?? c.ahead.runs[0].start;
  const [first, ...others] = [...(fresh.length > 0 ? fresh : coming)].sort((a, b) => orderOf(a) - orderOf(b));
  if (!first) {
    if (closed.some(({ item }) => (closedStretches(item, q.mode, q.now, until)[0]?.start ?? 0) > endOf(views))) return null;
    // In the colour of what goes on after the rows: green under a road that stays shut said it opens.
    const after = Math.min(endOf(views) + 1, until);
    const { level, closedCount } = answerIn(q, after, until);
    return { ...ROW, level: closedCount > 0 && level ? level : 'geen', text: `geen andere afsluiting gemeld t/m ${dayLabel(lastDay)}` };
  }
  const dayOf = (c: Coming): number => startOfDay(c.ahead.runs[0].start);
  const beside = others.filter((c) => dayOf(c) === dayOf(first));
  const later = others.length - beside.length;
  const rest = later > 0 ? `, daarna nog ${later} ${unit(q.subject, later)}` : '';
  const parted = beside.length === 0 ? partedText(first, q) : null;
  if (parted !== null) return { ...ROW, level: 'dicht', text: `${parted}${rest}` };
  const sameDay = [besideOthers(first, q), ...beside.map((c) => besideOthers(c, q))] as const;
  return { ...ROW, level: sameDay.some((c) => c.all.level === 'dicht') ? 'dicht' : 'rijbaan', text: `${dayText(sameDay, q)}${rest}` };
}
