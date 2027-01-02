/**
 * What the rows of the agenda share (data/agenda.ts): the question they answer, how they count and
 * how they name one or two places in a sentence.
 */
import { answerFor, type Answer, type AnswerSubject } from './answer';
import { pairNames, placeName, type ClosedPlace, type NamedPlace } from './closed-names';
import { perPlace } from './closed-ways';
import { liveAppliesAt, type ForecastItem } from './forecast';
import type { VehicleMode, VerdictLevel } from './verdict';

export interface AgendaRow {
  id: 'vandaag' | 'morgen' | 'weekend' | 'binnenkort';
  /** "Vandaag", "Morgen en dit weekend", "Vandaag t/m zondag". */
  label: string;
  /** "do 24 dec"; '' when the text has the dates. */
  date: string;
  /** Colours the row: the heaviest closure in it, else the heaviest of what is reported. */
  level: VerdictLevel;
  /** "13 wegen dicht, nieuw: Zwolseweg (07:00–16:00)"; starts in lower case unless with a name. */
  text: string;
}

export interface Question {
  items: readonly ForecastItem[];
  mode: VehicleMode;
  subject: AnswerSubject;
  now: number;
  horizonMs?: number | undefined;
  /** Everything known about a street or stretch, also what has yet to start: it can take over. */
  streetOf: (place: NamedPlace) => readonly ForecastItem[];
}

export function questionAbout(q: Omit<Question, 'streetOf'>): Question {
  const ofKey = perPlace(q.items, q.subject);
  return { ...q, streetOf: ({ keys, items }) => keys.flatMap((key) => ofKey({ key, items })) };
}

/** The same question about a later day: an open bridge or an accident without an end is about this hour only. */
export function laterThanToday(q: Question): Question {
  const lasting = q.items.filter((item) => liveAppliesAt(item.f.properties, Number.POSITIVE_INFINITY, q.now));
  return lasting.length === q.items.length ? q : questionAbout({ ...q, items: lasting });
}

export function answerIn(q: Question, from: number, to: number): Answer {
  return answerFor(q.items, q.mode, { kind: 'window', from, to }, q.subject, q.now, q.horizonMs);
}

/** More streets than this are counted, not named: the list below has them all. */
export const MAX_NAMES = 2;

export function unit(subject: AnswerSubject, count: number): string {
  if (subject.kind === 'road') return count === 1 ? 'plek' : 'plekken';
  return count === 1 ? 'weg' : 'wegen';
}

/** One or two places; the ones that are not named are counted: "Banneweg en 3 andere wegen". */
export function names(places: readonly ClosedPlace[], subject: AnswerSubject): string {
  const [first, second] = places;
  if (!first) return '';
  if (!second) return placeName(first);
  const others = places.length - 1;
  return others < MAX_NAMES ? pairNames(first, second) : `${placeName(first)} en ${others} andere ${unit(subject, others)}`;
}
