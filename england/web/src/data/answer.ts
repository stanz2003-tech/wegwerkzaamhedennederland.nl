/**
 * The answer to the one question the site exists for: "Can I get through?" — for a road (road mode
 * on the map, the headline of /road/<slug>/), an area or place page, a street page, or the area in
 * view, for one vehicle mode and one moment or window.
 *
 *   { level: 'rijbaan', headline: 'Closed clockwise between Jct 2 and Jct 3',
 *     specifics: ['Clockwise Jct 2 to Jct 3: closed in one direction · every night 20:00–06:00 · until Thu 10 Sep 06:00',
 *                 'Wyle Cop: road closed · until the end of Fri 11 Sep', …] }
 *
 * Titles come in three shapes (docs/spec.md):
 *   - National Highways: the location as NH wrote it, "M25 clockwise Jct 2 to Jct 3",
 *     "A38 northbound Haldon Hill", "A14 both directions Jct 55 to Jct 57";
 *   - Street Manager and TfL: "<street>, <place>", "Wyle Cop, Shrewsbury",
 *     "King William Street, City of London", sometimes after the road number
 *     ("A28 Canterbury Road, Ashford").
 * Wording follows docs/style-guide.md: "Closed towards Guildford", "northbound", "clockwise",
 * "in both directions". An empty answer never says a road is open: only that nothing is listed.
 *
 * Pure; unit-tested in web/test/answer.test.mjs with the fixture roads and areas.
 */
import { compareByImpact } from './filter';
import { closedBothWays, selectWhen, type AnsweredItem, type ForecastItem, type When } from './forecast';
import { toMs, zonedParts } from './time';
import { phraseAt, phraseIn } from './time-phrase';
import { VERDICT_META, VERDICT_SEVERITY, countLevels, onlyForLabel, sideClosureLabel, type VehicleMode, type VerdictLevel } from './verdict';
import type { Vehicle } from './types';
import { MONTHS_LONG, plural } from './words';

export interface AnswerSubject {
  /** `street`: one street in one place (pages/street.ts); its name is the street's. */
  kind: 'road' | 'gemeente' | 'woonplaats' | 'gebied' | 'street';
  /** "M25", "Shrewsbury", "Wyle Cop"; ignored for `gebied`. */
  name: string;
}

export interface Answer {
  /** Worst verdict among the relevant items; null when nothing applies. */
  level: VerdictLevel | null;
  /** One line a driver can act on. */
  headline: string;
  /**
   * How long the headline's closure lasts, from the asked moment or inside the asked window:
   * "until Sat 3 Oct 10:00", "no end date given", "all day" (data/time-phrase.ts). '' when the
   * headline names no closure or nothing true can be said.
   */
  timePhrase: string;
  /**
   * What a one-direction closure means for the reader: "If you're travelling clockwise, expect a
   * diversion." '' for every other answer, and when one closure is not the whole story.
   */
  subline: string;
  /** At most `MAX_SPECIFICS` short lines, worst first. */
  specifics: string[];
  /**
   * Distinct lines left out of `specifics` (the route card's "+ 4 more places on your route"). It
   * depends on how much detail the items carry, so the answer card counts `items` instead.
   */
  moreCount: number;
  /** Relevant items, worst first, in the deterministic answer order (see `answerOrder`). */
  items: AnsweredItem[];
  /** Items that apply in time but not to the vehicle mode. */
  hidden: AnsweredItem[];
  counts: Record<VerdictLevel, number>;
  /** Number of dicht/rijbaan items. */
  closedPlaces: number;
  /** Distinct road numbers among the dicht/rijbaan items, plus one per item without a road. */
  closedRoads: number;
  /**
   * The question lies past the data horizon, whatever was found. A non-empty answer there is
   * still true for what IS published, but more work may follow; the card says so next to it.
   * The level and the headline are never changed by this flag.
   */
  beyondHorizon: boolean;
  /** The horizon this answer was computed against (`Meta.horizon.until` in ms), null if unknown. */
  horizonMs: number | null;
}

export const MAX_SPECIFICS = 3;

/**
 * The headline when nothing applies. It says what the data holds, never that the road is open:
 * Street Manager only lists permits, and a road with no listed works can still be blocked.
 */
export const NOTHING_LISTED_HEADLINE = 'No closures or roadworks listed';

/**
 * The moment a question is about: the chosen instant, or the start of the chosen window.
 * Used to see whether the question lies beyond what the dataset actually covers.
 */
function askedFrom(when: When): number {
  return when.kind === 'moment' ? when.at : when.from;
}

/**
 * What to say when the question is about a date the dataset does not reach. The pipeline drops
 * measures that start more than `Meta.horizon.days` ahead, so for a date past that boundary an
 * empty result means "not published yet", not "nothing is going on" — and those two must never
 * share a sentence. On the Dutch sister site a question about a date six weeks out was answered
 * in the wording of a quiet road, while 1,765 closures for that period were not in its files.
 */
export const BEYOND_HORIZON_HEADLINE = 'Nothing published for this date yet';

/** "21 October": how the planning horizon is named everywhere (answer card, date inputs). */
export function horizonDateLabel(horizonMs: number): string {
  const p = zonedParts(horizonMs);
  return `${p.day} ${MONTHS_LONG[p.month - 1]}`;
}

/** The note under `BEYOND_HORIZON_HEADLINE`. */
export function beyondHorizonNote(horizonMs: number): string {
  return `Highway authorities usually publish their works a few weeks ahead; our listings now run to ${horizonDateLabel(horizonMs)}. Check again closer to the date.`;
}

/* ------------------------------------------------------------------ titles */

/** Words after which a free-text title stops naming the place and starts describing the measure. */
export const TITLE_CUT = /\s+(?:closed|closure|closures|shut|reopen(?:ed|s|ing)?|for|due to|because of|during|at the junction (?:of|with))(?:\s.*)?$/i;

/** Titles that name a category or nothing instead of a place ("Unnamed road", "Roadworks"). */
export const GENERIC_NAME = /^(?:unnamed road|unknown road|road ?works|works|closures?|road closures?|disruption|events?|incidents?|unknown|notices?|other|various(?: locations| roads)?)$/i;

/** One road number: "M25", "A1(M)", "A1M", "B4469". */
const ROAD_NUMBER = String.raw`[ABM]\d{1,4}[A-Z]?(?:\(M\))?`;

/** The road numbers a title opens with: "M25", "A19/A183", "M3 and A34". */
const ROAD_PREFIX = new RegExp(String.raw`^(${ROAD_NUMBER}(?:\s*(?:/|&|and)\s*${ROAD_NUMBER})*)(?=[\s.,:;-]|$)`, 'i');

const BOUND = String.raw`(?:north|south|east|west|coast|london)\s*-?\s*bound`;
/** How National Highways names a direction: "clockwise", "northbound", "both directions". */
const DIRECTION_RE = new RegExp(
  String.raw`\b(?:both\s+directions|(?:north|south|east|west)\s+and\s+(?:north|south|east|west)\s*bound|${BOUND}(?:\s+and\s+${BOUND})?|anti-?\s*clockwise(?:\s+and\s+clockwise)?|clockwise(?:\s+and\s+anti-?\s*clockwise)?)\b`,
  'i',
);

/** A direction in a TfL description: "King William Street (Southbound) at …". */
const TFL_BOUND_RE = /\((north|south|east|west)bound\)/i;

/** What a title says about where the measure is and which way. */
export interface TitleParts {
  /** "clockwise", "northbound", "both" for both directions; null when the title names none. */
  dir: string | null;
  /** A stretch: "Jct 2" to "Jct 3". */
  from?: string;
  to?: string;
  /** One spot: "Haldon Hill", "Jct 9". */
  spot?: string;
}

/** "clockwise", "northbound", or "both" for any wording of both directions. */
function normaliseDirection(raw: string): string {
  const s = raw.toLowerCase().replace(/[\s-]+/g, '');
  if (s === 'bothdirections' || s.includes('and')) return 'both';
  return s;
}

/** The title after its road numbers ("clockwise Jct 2 to Jct 3"); null when it opens with none. */
function roadSection(title: string): string | null {
  const m = ROAD_PREFIX.exec(title.trim());
  if (!m) return null;
  return title.trim().slice(m[0].length).replace(/^[\s.,:;-]+/, '').trim();
}

/** Trims the punctuation a removed direction word leaves behind. */
function tidy(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, '').trim();
}

const STRETCH_BETWEEN = /^between\s+(.+?)\s+and\s+(.+)$/i;
const STRETCH_TO = /^(.+?)\s+to\s+(.+)$/i;
const ANOTHER_ROAD = new RegExp(String.raw`\b${ROAD_NUMBER}\b`, 'i');

/** A stretch when the text is one, else null. A second road or a second "to" makes it one spot. */
function stretchOf(text: string): { from: string; to: string } | null {
  const m = STRETCH_BETWEEN.exec(text) ?? STRETCH_TO.exec(text);
  const from = m?.[1]?.trim();
  const to = m?.[2]?.trim();
  if (!from || !to) return null;
  if (/\bto\b/i.test(to) || ANOTHER_ROAD.test(to) || /^(?:exit|entry)$/i.test(from)) return null;
  return { from, to };
}

/**
 * The parts of a National Highways title: "M25 clockwise Jct 2 to Jct 3" gives
 * { dir: 'clockwise', from: 'Jct 2', to: 'Jct 3' }; "A38 northbound Haldon Hill" gives
 * { dir: 'northbound', spot: 'Haldon Hill' }. Null for a "<street>, <place>" title, which names a
 * street and its town, not a stretch: "A28 Canterbury Road, Ashford".
 */
export function titleParts(item: ForecastItem): TitleParts | null {
  const section = roadSection(item.f.properties.title);
  if (section === null) return null;
  const m = DIRECTION_RE.exec(section);
  const rest = tidy(m ? `${section.slice(0, m.index)} ${section.slice(m.index + m[0].length)}` : section);
  if (!m && rest.includes(',')) return null;
  const dir = m ? normaliseDirection(m[0]) : null;
  const stretch = stretchOf(rest);
  if (stretch) return { dir, ...stretch };
  return rest === '' ? { dir } : { dir, spot: rest };
}

/**
 * The name a title gives: "Wyle Cop" from "Wyle Cop, Shrewsbury", "M25" from "M25 clockwise Jct 2
 * to Jct 3", "Week Street" from "Week Street closed for resurfacing" — so a headline can say
 * "Wyle Cop closed" without repeating the title's own wording.
 */
export function itemName(item: ForecastItem): string {
  const t = item.f.properties.title.trim();
  if (titleParts(item)) return ROAD_PREFIX.exec(t)?.[1] ?? t;
  const head = (t.split(',')[0] ?? t).trim();
  const cut = head.replace(TITLE_CUT, '').trim();
  return cut !== '' ? cut : head;
}

/** The place a title names, or null when it only says "Unnamed road" or a category word. */
export function itemPlaceName(item: ForecastItem): string | null {
  const name = itemName(item);
  return GENERIC_NAME.test(name) ? null : name;
}

/** The part of the title after its road numbers: "clockwise Jct 2 to Jct 3"; else the whole title. */
export function itemSection(item: ForecastItem): string {
  const section = roadSection(item.f.properties.title);
  return section ? section : item.f.properties.title;
}

/** From and to of the measure: the detail's, else the title's stretch; null when neither has both. */
function fromTo(x: AnsweredItem): { from: string; to: string } | null {
  const d = x.item.d ?? null;
  if (d?.from && d?.to) return { from: d.from, to: d.to };
  const parts = titleParts(x.item);
  return parts?.from && parts.to ? { from: parts.from, to: parts.to } : null;
}

/**
 * The direction that is closed, as a phrase: "towards Leeds" (the detail's `to`), "clockwise" or
 * "northbound" (the title or a TfL description); null when nothing names one direction.
 */
export function directionOf(x: AnsweredItem): string | null {
  const d = x.item.d ?? null;
  if (d?.to) return `towards ${d.to}`;
  const dir = titleParts(x.item)?.dir;
  if (dir && dir !== 'both') return dir;
  const tfl = TFL_BOUND_RE.exec(d?.desc ?? '');
  return tfl ? `${(tfl[1] ?? '').toLowerCase()}bound` : null;
}

/** The non-empty parts, joined by spaces. */
const words = (...parts: string[]): string => parts.filter((s) => s !== '').join(' ');

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Where the measure is, for the headline: "between Jct 2 and Jct 3" / "at Haldon Hill" / "near Ashford" / "in Kent" / "in Otley" / "". */
export function wherePhrase(x: AnsweredItem, subject: AnswerSubject): string {
  const p = x.item.f.properties;
  const ft = fromTo(x);
  if (ft) return `between ${ft.from} and ${ft.to}`;
  const spot = titleParts(x.item)?.spot;
  if (spot) return `at ${spot}`;
  if (subject.kind === 'road') {
    // Near a town; in an area, which is no point to be near.
    if (p.woonplaats) return `near ${p.woonplaats}`;
    return p.gemeente ? `in ${p.gemeente}` : '';
  }
  return p.woonplaats && subject.kind === 'gemeente' && p.woonplaats !== subject.name ? `in ${p.woonplaats}` : '';
}

/** Short location label for a specifics line: "Clockwise Jct 2 to Jct 3" / "Near Ashford" / "Wyle Cop". */
export function placeLabel(x: AnsweredItem, subject: AnswerSubject): string {
  const d = x.item.d ?? null;
  const p = x.item.f.properties;
  // Closed both ways and published as two notices: they name the stretch in opposite order.
  // Sorted, they produce one line instead of two that look like two closures.
  if (d?.from && d?.to && x.verdict.level === 'dicht' && closedBothWays(d, p.title)) return [d.from, d.to].sort((a, b) => a.localeCompare(b, 'en-GB')).join('–');
  if (d?.from && d?.to) return `${d.from}–${d.to}`;
  // The verdict of a road closed both ways already says "both directions": once is enough.
  const title = x.verdict.detail?.startsWith('both directions') ? tidy(p.title.replace(DIRECTION_RE, ' ')) || p.title : p.title;
  if (subject.kind === 'road') {
    // "Clockwise Jct 2 to Jct 3" says where AND which way; "Canterbury Road, Ashford" which
    // stretch of the road; "Near Swanley" only roughly where.
    const section = roadSection(title);
    if (section) return capitalise(section);
    if (itemPlaceName(x.item)) return title;
    if (p.woonplaats) return `Near ${p.woonplaats}`;
    return p.gemeente ? `In ${p.gemeente}` : '';
  }
  // "M25 clockwise Jct 2 to Jct 3": road, direction and stretch in one.
  if (titleParts(x.item)) return title;
  const name = itemPlaceName(x.item);
  if (name) return name;
  if (subject.kind === 'gebied') return p.road ? words(p.road, p.woonplaats ? `near ${p.woonplaats}` : '') : (p.woonplaats ?? '');
  return p.woonplaats && p.woonplaats !== subject.name ? p.woonplaats : '';
}

/**
 * "Near Ashford: temporary traffic lights"; a closure carries its time phrase:
 * "Clockwise Jct 2 to Jct 3: closed in one direction · every night 20:00–06:00 · until Thu 10 Sep 06:00".
 */
export function specificLine(x: AnsweredItem, subject: AnswerSubject, timePhrase = ''): string {
  const place = placeLabel(x, subject);
  // "Entry slip road closed" is the news of the line; every other label only fills in for a
  // missing detail ("Times not known yet" next to its own detail said the same thing twice).
  const ownLabel = x.verdict.level === 'hinder' && sideClosureLabel(x.item.f.properties.sub) === x.verdict.label;
  const what = isClosed(x)
    ? [x.verdict.label.toLowerCase(), x.verdict.detail, timePhrase]
    : ownLabel
      ? [x.verdict.label.toLowerCase(), x.verdict.detail]
      : [x.verdict.detail ?? x.verdict.label.toLowerCase()];
  const text = what.filter((s): s is string => typeof s === 'string' && s !== '').join(' · ');
  return place ? `${place}: ${text}` : capitalise(text);
}

function isClosed(x: AnsweredItem): boolean {
  return x.verdict.level === 'dicht' || x.verdict.level === 'rijbaan';
}

/**
 * The order the answer reads its items in, so every view with the same items names the same
 * headline: on the Dutch sister site the map and the road page took different first items and
 * named two different places for one road at one moment.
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

/* ------------------------------------------------------------------ headline */

/** One key per place, the same for both directions of one stretch ("jct 2|jct 3"). */
function placeKey(x: AnsweredItem): string {
  const ft = fromTo(x);
  if (ft) return [ft.from, ft.to].map((s) => s.toLowerCase()).sort().join('|');
  const p = x.item.f.properties;
  return (titleParts(x.item)?.spot ?? p.woonplaats ?? p.gemeente ?? itemSection(x.item)).toLowerCase();
}

/** True when the worst level occurs at two or more different places. */
function severalPlaces(sel: readonly AnsweredItem[], worst: VerdictLevel): boolean {
  return new Set(sel.filter((x) => x.verdict.level === worst).map(placeKey)).size > 1;
}

/** "in both directions", "clockwise", "towards Leeds", "in one direction", or '' for a whole-road closure. */
function directionWords(x: AnsweredItem, worst: VerdictLevel): string {
  if (worst === 'dicht' && closedBothWays(x.item.d, x.item.f.properties.title)) return 'in both directions';
  const dir = directionOf(x);
  if (dir) return dir;
  return worst === 'rijbaan' ? 'in one direction' : '';
}

function closureHeadline(sel: AnsweredItem[], worst: 'dicht' | 'rijbaan', subject: AnswerSubject): string {
  const first = sel[0] as AnsweredItem;
  const where = wherePhrase(first, subject);
  const local = subject.kind === 'gemeente' || subject.kind === 'woonplaats';
  // A street page is about one street: its name, not the wording of the first notice's title.
  if (subject.kind === 'street') return words(`${subject.name} closed`, directionWords(first, worst));
  if (severalPlaces(sel, worst)) {
    // Naming one place as if it were the only one hid the other closures on the road.
    const named = local ? (itemPlaceName(first.item) ?? where) : subject.kind === 'gebied' ? placeLabel(first, subject) : where;
    const lead = worst === 'rijbaan' ? VERDICT_META.rijbaan.label : subject.kind === 'road' ? 'Closed' : VERDICT_META.dicht.label;
    return `${lead} in several places${named ? `, including ${named}` : ''}`;
  }
  const dir = directionWords(first, worst);
  if (subject.kind === 'road') return words('Closed', dir, where);
  const name = itemPlaceName(first.item);
  if (!name) {
    // "Road closed in Otley" / "Road closed in Leeds": the title itself named no street.
    const inPlace = where || (subject.name ? `in ${subject.name}` : '');
    return words('Road closed', dir, inPlace);
  }
  return words(`${name} closed`, dir, where);
}

function headlineFor(sel: AnsweredItem[], worst: VerdictLevel | null, subject: AnswerSubject): string {
  if (worst === null || sel.length === 0) return NOTHING_LISTED_HEADLINE;
  if (worst === 'dicht' || worst === 'rijbaan') return closureHeadline(sel, worst, subject);
  if (worst === 'hinder') return VERDICT_META.hinder.label;
  if (worst === 'geen') return VERDICT_META.geen.label;
  return VERDICT_META.onbekend.label;
}

/**
 * Under a one-direction closure: what it means for the reader. Only for one place: with several,
 * one direction would suggest the others are open. "Doesn't say which direction" only when the
 * detail is loaded and names none; on the map (`d: null`) it may simply not be loaded.
 */
function sublineFor(sel: readonly AnsweredItem[], worst: VerdictLevel | null): string {
  const first = sel[0];
  if (worst !== 'rijbaan' || !first || severalPlaces(sel, worst)) return '';
  const dir = directionOf(first);
  if (dir) return `If you're travelling ${dir}, expect a diversion.`;
  return first.item.d ? "The notice doesn't say which direction is closed; expect a diversion." : '';
}

/** The time phrase of one item for the asked moment or window. */
function phraseFor(x: AnsweredItem, mode: VehicleMode, when: When): string {
  return when.kind === 'moment' ? phraseAt(x.item, mode, when.at) : phraseIn(x.item, mode, when.from, when.to);
}

/** Both directions of one closure produce the same line; say it once. */
function uniqueLines(lines: readonly string[]): string[] {
  return Array.from(new Set(lines));
}

/**
 * @param horizonMs  `Meta.horizon.until` as ms; omit when unknown. An empty result past this
 *                   boundary is reported as not published yet instead of as nothing listed.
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
  const closed = ordered.filter(isClosed);
  const roads = new Set<string>();
  let noRoad = 0;
  for (const x of closed) {
    const r = x.item.f.properties.road;
    if (r) roads.add(r.toUpperCase());
    else noRoad += 1;
  }
  const knownHorizon = typeof horizonMs === 'number' && Number.isFinite(horizonMs) ? horizonMs : null;
  const beyondHorizon = knownHorizon !== null && askedFrom(when) > knownHorizon;
  // Only an EMPTY result can be unknown: a measure that already runs and lasts past the horizon
  // is something we do know about, and its verdict stands. A non-empty answer past the horizon
  // keeps its level and headline; `beyondHorizon` lets the card add that more may follow.
  const unknown = sel.items.length === 0 && beyondHorizon;
  const lines = uniqueLines(ordered.map((x) => specificLine(x, subject, isClosed(x) ? phraseFor(x, mode, when) : '')));
  const top = ordered[0];

  return {
    level: unknown ? 'onbekend' : sel.worst,
    headline: unknown ? BEYOND_HORIZON_HEADLINE : headlineFor(ordered, sel.worst, subject),
    timePhrase: top && isClosed(top) ? phraseFor(top, mode, when) : '',
    subline: sublineFor(ordered, sel.worst),
    specifics: unknown ? [beyondHorizonNote(knownHorizon as number)] : lines.slice(0, MAX_SPECIFICS),
    moreCount: unknown ? 0 : Math.max(0, lines.length - MAX_SPECIFICS),
    items: ordered,
    hidden: sel.hidden,
    counts: countLevels(sel.items.map((x) => x.verdict.level)),
    closedPlaces: closed.length,
    closedRoads: roads.size + noRoad,
    beyondHorizon,
    horizonMs: knownHorizon,
  };
}

/* --------------------------------- sentences --------------------------------- */

/**
 * The verdict sentence for the area in view or a text filter ("Matching “Ashford”: 1 closure,
 * 2 open with delays"): the list is then every match in the country, so the sentence names what
 * was matched. Outside a text filter the panel asks for a road or place instead (ui/copy.ts).
 *
 * Hidden items are not mentioned here: the line under the relevance switch says that once
 * (`hiddenSentence`), and two sentences about the same items read as twice as many.
 */
export function areaSentence(a: Answer, prefix = 'In view'): string {
  const parts: string[] = [];
  const closed = a.counts.dicht + a.counts.rijbaan;
  if (closed > 0) {
    const allRoads = a.closedRoads > 0 && a.closedRoads <= closed && a.items.filter((x) => isClosed(x) && !x.item.f.properties.road).length === 0;
    parts.push(allRoads ? plural(a.closedRoads, 'road closed', 'roads closed') : plural(closed, 'closure'));
  }
  if (a.counts.hinder > 0) parts.push(plural(a.counts.hinder, 'open with delays', 'open with delays'));
  if (a.counts.geen > 0) parts.push(plural(a.counts.geen, 'with no disruption', 'with no disruption'));
  if (a.counts.onbekend > 0) parts.push(plural(a.counts.onbekend, 'with unclear impact', 'with unclear impact'));
  if (parts.length === 0) return `${prefix}: no notices`;
  return `${prefix}: ${parts.join(', ')}`;
}

/** "12 notices for pedestrians only hidden" — the toggle line under the relevance switch. */
export function hiddenSentence(hidden: readonly AnsweredItem[], mode: VehicleMode): string {
  if (hidden.length === 0) return '';
  const groups = new Set<Vehicle>();
  for (const x of hidden) {
    for (const v of x.item.f.properties.veh ?? []) groups.add(v === 'moped' ? 'bicycle' : v);
  }
  const [only] = [...groups];
  const who = groups.size === 1 && only ? onlyForLabel([only]) : 'other road users only';
  void mode;
  return `${plural(hidden.length, 'notice')} for ${who} hidden`;
}
