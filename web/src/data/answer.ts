/**
 * The answer to the one question the site exists for: "Kan ik erdoor?" — for a road (road mode
 * on the map, the headline of /weg/<slug>/), a gemeente or woonplaats page, or the area in view,
 * for one vehicle mode and one moment or window.
 *
 *   { level: 'dicht', headline: 'Dicht op 3 plekken', timePhrase: '',
 *     specifics: ['Vianen → Everdingen: tot za 3 okt 05:00 (elke nacht 22:00–05:00, t/m vr 9 okt)',
 *                 'Bij Hank: beide richtingen, tot vr 25 jun 17:00', …] }
 *
 * What is shut is counted in data/closed-places.ts and named in data/closed-ways.ts. Pure; tested in
 * web/test/answer.test.mjs with the fixture roads.
 */
import { summarizeClosures, withHoursIn, type ClosedSummary } from './closed-places';
import { closedWayCount, groupBy, isOneSide, isOneWay, placeKey, placeLabel } from './closed-ways';
import type { CrossingSubject } from './crossing-closure';
import { compareByImpact } from './filter';
import { liveAppliesAt, liveAskedFrom, selectWhen, type AnsweredItem, type ForecastItem, type When } from './forecast';
import { lazy } from './lazy';
import { toMs } from './time';
import { PERIOD_HINT, VERDICT_META, VERDICT_SEVERITY, countLevels, isNotNamed, modeNoun, sideClosureLabel, type VehicleMode, type VerdictLevel } from './verdict';

export interface AnswerSubject {
  /** `straat`: one street in one woonplaats (pages/street.ts); its name is the street's. */
  kind: 'road' | 'gemeente' | 'woonplaats' | 'gebied' | 'straat';
  /** "A2", "Utrecht", "Nedereindseweg"; ignored for `gebied`. */
  name: string;
  /** The page of a bridge or tunnel in this road (data/bridge-select.ts `bridgeSubject`). */
  crossing?: CrossingSubject;
  /** The sentence itself says when nobody gets through: what it says of one direction is about the rest. */
  isWholeTold?: boolean;
}

export interface Answer {
  /** Worst verdict among the relevant items; null when nothing applies. */
  level: VerdictLevel | null;
  /** One line a driver can act on. */
  headline: string;
  /**
   * How long the closure of the headline lasts, from the asked moment or inside the asked window:
   * "tot za 3 okt 10:00", "einde niet opgegeven", "hele dag" (data/time-phrase.ts). '' when the
   * headline names no closure, when several closures end at different moments (each line then has
   * its own end) or when nothing true can be said.
   */
  timePhrase: string;
  /**
   * What "dicht in één richting" means for the reader: "Rijd je richting Eemnes, houd dan rekening
   * met een omleiding." '' for every other answer, and when one closure is not the whole story.
   */
  subline: string;
  /** At most `MAX_SPECIFICS` short lines, worst first; nothing the headline already says. */
  specifics: string[];
  /**
   * Places with closures or hindrance that `specifics` leaves out (the route card's "+ nog 4
   * plekken op je route"). It depends on how much detail the items carry, so the answer card says
   * `closedLeft`, or counts `items`.
   */
  moreCount: number;
  /** How many streets, or places on a road, are shut: the same with and without the detail. */
  closedCount: number;
  /** How many of those have no line in `specifics`. */
  closedLeft: number;
  /** What `closedCount` counts: streets on a gemeente or woonplaats page, else places. */
  closedUnit: 'weg' | 'plek';
  /** Relevant items, worst first, in the deterministic answer order (see `answerOrder`). */
  items: AnsweredItem[];
  /** Items that apply in time but not to the vehicle mode. */
  hidden: AnsweredItem[];
  counts: Record<VerdictLevel, number>;
  /** Different roads and streets among the closures ("In beeld: 3 wegen dicht"). */
  closedRoads: number;
  /**
   * The question reaches past the data horizon, whatever was found; the horizon falls halfway a
   * day, so that day does too. A non-empty answer there is still true for what IS published, but
   * more work may follow; the card says so next to it. The level and the headline are never
   * changed by this flag.
   */
  beyondHorizon: boolean;
  /** The horizon this answer was computed against (`Meta.horizon.until` in ms), null if unknown. */
  horizonMs: number | null;
}

export const MAX_SPECIFICS = 3;

/**
 * The moment a question is about: the chosen instant, or the start of the chosen window.
 * Used to see whether the question lies beyond what the dataset actually covers.
 */
function askedFrom(when: When): number {
  return when.kind === 'moment' ? when.at : when.from;
}

function askedUntil(when: When): number {
  return when.kind === 'moment' ? when.at : when.to;
}

/**
 * What to say when the question is about a date the dataset does not reach. The pipeline drops
 * measures that start more than `Meta.horizon.days` ahead, so for a date past that boundary an
 * empty result means "not published yet", not "nothing is going on" — and those two must never
 * share a sentence. Without this the site answered a question about a date six weeks out with
 * "Geen hinder gemeld", in the same confident wording it uses for a genuinely quiet road, while
 * 1.765 closures for that period simply were not in its files.
 */
export const BEYOND_HORIZON_HEADLINE = 'Voor deze datum is nog niets gepubliceerd';

const HORIZON_DATE_FMT = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });

/** "21 oktober": how the planning horizon is named everywhere (answer card, date inputs). */
export function horizonDateLabel(horizonMs: number): string {
  return HORIZON_DATE_FMT.format(new Date(horizonMs));
}

function beyondHorizonNote(horizonMs: number): string {
  return `Wegbeheerders melden hun werk meestal een paar weken vooruit aan; onze planning reikt nu tot ${horizonDateLabel(horizonMs)}. Kijk dichter bij de datum nog eens.`;
}

/**
 * The line of a melding that does not shut the road: "Bij Hank: 1 rijstrook dicht · tot 10 min
 * vertraging", "Bij Gorinchem: oprit dicht · max 70 km/u". `headline` is what the card says above
 * it: a line that only repeats that ("Hagestein → Houten: doorrijden mogelijk") is '', and so is
 * one that only says that there are working times.
 */
export function specificLine(x: AnsweredItem, subject: AnswerSubject, headline = ''): string {
  const { label, detail } = x.verdict;
  if (detail === PERIOD_HINT) return '';
  if (!detail && label === headline) return '';
  const place = placeLabel(x, subject);
  // "Afrit dicht" is the news of the line; every other label only fills in for a missing detail
  // ("Werktijden nog niet bekend" next to its own detail said the same thing twice).
  const isSideClosure = x.verdict.level === 'hinder' && sideClosureLabel(x.item.f.properties.sub) === label;
  // Working hours alone would read as when you CAN pass: "Doorrijden mogelijk … elke nacht 21:00".
  const hoursOnly = x.verdict.level === 'hinder' && HOURS_ONLY_RE.test(detail ?? '');
  const what = isSideClosure ? [label.toLowerCase(), detail] : [hoursOnly ? `hinder ${detail}` : detail || label.toLowerCase()];
  const text = what.filter((s): s is string => typeof s === 'string' && s !== '').join(' · ');
  return place ? `${place}: ${text}` : text.charAt(0).toUpperCase() + text.slice(1);
}

/** A detail that is nothing but its working hours ("elke nacht 21:00–05:00", "alleen ma–vr …"). */
const HOURS_ONLY_RE = /^(?:elke (?:dag|nacht)|alleen) [^·]*\d\d:\d\d–\d\d:\d\d$/;

/** Shut, both ways or in one direction. */
export function isClosed(x: AnsweredItem): boolean {
  return x.verdict.level === 'dicht' || x.verdict.level === 'rijbaan';
}

/**
 * The order the answer reads its items in, so every view with the same items names the same
 * headline: the map took the first item of actueel.geojson, /weg/a27/ the first of roads/a27.json,
 * and the two said "bij De Bilt" and "tussen Werkendam en Gorinchem" for one road at one moment.
 * Worst verdict first; then what runs at the asked moment (or starts first inside the window);
 * then the impact order of the lists; then id. A sorted copy: only the order changes, never a
 * verdict.
 */
export function answerOrder(items: readonly AnsweredItem[], when: When, now: number): AnsweredItem[] {
  const asked = askedFrom(when);
  // Parsed once per item, not on every comparison (thousands of items at national zoom; INP).
  const starts = new Map<AnsweredItem, number>();
  for (const x of items) {
    const s = toMs(x.item.f.properties.start);
    starts.set(x, Number.isFinite(s) ? Math.max(s, asked) : asked);
  }
  const startOf = (x: AnsweredItem): number => starts.get(x) ?? asked;
  return [...items].sort(
    (a, b) =>
      VERDICT_SEVERITY.indexOf(a.verdict.level) - VERDICT_SEVERITY.indexOf(b.verdict.level) ||
      startOf(a) - startOf(b) ||
      compareByImpact(a.item.f.properties, b.item.f.properties, now) ||
      a.item.f.properties.id.localeCompare(b.item.f.properties.id),
  );
}

/** The headline of an answer without a closure. */
function headlineWithoutClosure(worst: VerdictLevel | null): string {
  if (worst === 'hinder') return VERDICT_META.hinder.label;
  if (worst === 'geen') return VERDICT_META.geen.label;
  return worst === null ? 'Geen hinder gemeld' : VERDICT_META.onbekend.label;
}

const NO_CLOSURES: Omit<ClosedSummary, 'headline'> = { count: 0, unit: 'plek', timePhrase: '', subline: '', lines: [], left: 0 };

/**
 * Without the bridge that is open now when the question is about a later day: it has no end, and made
 * "hele dag" of two nights at the Haringvlietbrug (8 October 2026).
 */
function knownThen(items: readonly ForecastItem[], when: When, now = askedFrom(when)): readonly ForecastItem[] {
  const asked = liveAskedFrom(askedFrom(when), now);
  return items.filter((item) => liveAppliesAt(item.f.properties, asked, now));
}

/** The places where nobody gets through; one that is shut one way keeps its other direction. */
function shutPlaces(closed: readonly AnsweredItem[], subject: AnswerSubject): ReadonlySet<string> {
  const groups = groupBy(closed, (x) => placeKey(x.item, subject));
  return new Set(groups.filter(({ items }) => !isOneWay(items, subject) && !isOneSide(items, subject)).map((g) => g.key));
}

/**
 * What stands under the headline beside the closures. On a place page with a closure: nothing, the
 * question there is which streets are shut. On a road, what else costs time on the way: not a speed
 * limit on the bridge that is shut (the Buitenrustbrug, 25 December 2026).
 */
function otherItems(ordered: readonly AnsweredItem[], subject: AnswerSubject, closed: readonly AnsweredItem[]): AnsweredItem[] {
  const open = ordered.filter((x) => !isClosed(x));
  if (closed.length === 0) return open;
  if (subject.kind !== 'road' && subject.kind !== 'gebied') return [];
  const shut = shutPlaces(closed, subject);
  return open.filter((x) => x.verdict.level === 'hinder' && !shut.has(placeKey(x.item, subject)));
}

function distinct(texts: readonly string[]): string[] {
  return Array.from(new Set(texts.filter((s) => s !== '')));
}

/** The lines beside the closures, and how many places in all they are about. */
interface OtherLines {
  lines: string[];
  spots: number;
}

/** Where it is, to name each place once: "Bij Oudewater" and "In de gemeente Oudewater" are the same line. */
function spotOf(x: AnsweredItem, subject: AnswerSubject): string {
  return placeLabel(x, subject).replace(/^(?:bij|in de gemeente) /i, '');
}

/** The first line of every place; one without a name says nothing twice. */
function perSpot(others: readonly AnsweredItem[], subject: AnswerSubject, repeated: string): string[] {
  const lines = new Map<string, string>();
  for (const x of others) {
    const text = specificLine(x, subject, repeated);
    const spot = spotOf(x, subject) || text;
    if (text !== '' && !lines.has(spot)) lines.set(spot, text);
  }
  return [...lines.values()];
}

function otherLines(ordered: readonly AnsweredItem[], subject: AnswerSubject, closed: readonly AnsweredItem[], closures: ClosedSummary | null, headline: string): OtherLines {
  const others = otherItems(ordered, subject, closed);
  // With a closure in the headline, "doorrijden mogelijk" elsewhere is no news either.
  const repeated = closures ? VERDICT_META.hinder.label : headline;
  return {
    lines: perSpot(others, subject, repeated).slice(0, MAX_SPECIFICS - (closures?.lines.length ?? 0)),
    spots: distinct(others.filter((x) => x.verdict.level !== 'geen').map((x) => spotOf(x, subject))).length,
  };
}

/**
 * The words of the answer and the count of closed places are made when they are read (data/lazy.ts).
 *
 * @param horizonMs  `Meta.horizon.until` as ms; omit when unknown (older data files). An empty
 *                   result past this boundary is reported as unknown instead of as "no hindrance".
 */
export function answerFor(
  items: readonly ForecastItem[],
  mode: VehicleMode,
  when: When,
  subject: AnswerSubject,
  now?: number,
  horizonMs?: number,
): Answer {
  const sel = selectWhen(items, mode, when, now);
  const ordered = answerOrder(sel.items, when, now ?? askedFrom(when));
  const closed = withHoursIn(ordered.filter(isClosed), mode, when);
  const knownHorizon = typeof horizonMs === 'number' && Number.isFinite(horizonMs) ? horizonMs : null;
  const beyondHorizon = knownHorizon !== null && askedUntil(when) > knownHorizon;
  // Only an EMPTY result can be unknown: a measure that already runs and lasts past the horizon
  // is something we do know about, and its verdict stands. A non-empty answer past the horizon
  // keeps its level and headline; `beyondHorizon` lets the card add that more may follow.
  const unknown = sel.items.length === 0 && knownHorizon !== null && askedFrom(when) > knownHorizon;
  const closures = lazy(() => {
    const [first, ...rest] = closed;
    return first ? summarizeClosures({ closed: [first, ...rest], all: knownThen(items, when, now), subject, mode, when, max: MAX_SPECIFICS }) : null;
  });
  const summary = (): Omit<ClosedSummary, 'headline'> => closures() ?? NO_CLOSURES;
  const headline = lazy(() => (unknown ? BEYOND_HORIZON_HEADLINE : (closures()?.headline ?? headlineWithoutClosure(sel.worst))));
  const others = lazy(() => otherLines(ordered, subject, closed, closures(), headline()));

  return {
    level: unknown ? 'onbekend' : sel.worst,
    get headline() {
      return headline();
    },
    get timePhrase() {
      return summary().timePhrase;
    },
    get subline() {
      return summary().subline;
    },
    get specifics() {
      return unknown ? [beyondHorizonNote(knownHorizon as number)] : [...summary().lines, ...others().lines];
    },
    get moreCount() {
      return summary().left + Math.max(0, others().spots - others().lines.length);
    },
    get closedCount() {
      return summary().count;
    },
    get closedLeft() {
      return summary().left;
    },
    get closedUnit() {
      return summary().unit;
    },
    items: ordered,
    hidden: sel.hidden,
    counts: countLevels(sel.items.map((x) => x.verdict.level)),
    closedRoads: closedWayCount(closed),
    beyondHorizon,
    horizonMs: knownHorizon,
  };
}

/* --------------------------------- sentences --------------------------------- */

function n(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * The verdict sentence for a text filter ("Met “Almkerk”: 1 weg dicht, 2 plekken met hinder"):
 * the list is then every match in the country, so the sentence names what was matched. Outside
 * a text filter the panel asks for a road or place instead (ui/copy.ts SEARCH_PROMPT).
 *
 * Hidden items are not mentioned here: the line under the relevance switch says that once
 * (`hiddenSentence`), and two sentences about the same items read as twice as many (taal-8).
 */
export function areaSentence(a: Answer, prefix = 'In beeld'): string {
  const parts: string[] = [];
  if (a.closedRoads > 0) parts.push(n(a.closedRoads, 'weg dicht', 'wegen dicht'));
  if (a.counts.hinder > 0) parts.push(n(a.counts.hinder, 'plek met hinder', 'plekken met hinder'));
  if (a.counts.geen > 0) parts.push(n(a.counts.geen, 'melding zonder hinder', 'meldingen zonder hinder'));
  if (a.counts.onbekend > 0) parts.push(n(a.counts.onbekend, 'melding zonder gemelde gevolgen', 'meldingen zonder gemelde gevolgen'));
  if (parts.length === 0) return `${prefix}: geen meldingen`;
  return `${prefix}: ${parts.join(', ')}`;
}

/** "12 meldingen alleen voor fietsers verborgen" — the toggle line under the relevance switch. */
export function hiddenSentence(hidden: readonly AnsweredItem[], mode: VehicleMode): string {
  if (hidden.length === 0) return '';
  // A list that names cars but not cyclists is no "alleen voor ander verkeer".
  if (hidden.some((x) => isNotNamed(x.verdict))) {
    return `${n(hidden.length, 'melding die', 'meldingen die')} geen ${modeNoun(mode)} ${hidden.length === 1 ? 'noemt' : 'noemen'}, verborgen`;
  }
  const groups = new Set<string>();
  for (const x of hidden) {
    for (const v of x.item.f.properties.veh ?? []) groups.add(v === 'moped' ? 'bicycle' : v);
  }
  const NOUN: Record<string, string> = {
    car: "auto's",
    lorry: 'vrachtverkeer',
    bicycle: 'fietsers',
    bus: 'bussen',
    agricultural: 'landbouwverkeer',
    other: 'overig verkeer',
  };
  const who = groups.size === 1 ? (NOUN[[...groups][0] ?? ''] ?? 'ander verkeer') : 'ander verkeer';
  return `${n(hidden.length, 'melding', 'meldingen')} alleen voor ${who} verborgen`;
}
