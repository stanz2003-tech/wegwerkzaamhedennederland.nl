/**
 * Which streets and stretches are shut, each counted and named once: "13 wegen dicht", "Dicht op 4
 * plekken", "Jacob Catslaan: een deel tot do 22 apr 16:00". Until 24 Dec 2026 the card named its
 * first melding and hid the rest behind "o.a."; with ten closed streets in one town it named one
 * street as if that were all. What counts as one and what it is called is in data/closed-ways.ts.
 * Pure; tested in web/test/answer-closed-places.test.mjs.
 */
import type { AnswerSubject } from './answer';
import { readTogether } from './closed-runs';
import {
  bothEnds, capital, crossingWhere, directionNote, directionOf, fromTo, groupBy, inTurnNote, isBothWays, isInTurn, isLocal, isOneWay, isOpening, isPartShut, isSameSpot, leavesSideOpen, namelessLabel,
  numberedRoad, onOpenBridge, perEnds, perPlace, placeKey, placeLabel, saysBothWays, shutsOneSide, sidesOf, streetBeside, streetOf, stretchBothWays, stretchKey, wayKey, wayLabel, wayNote,
  wayOf, wherePhrase,
  type Group, type Items, type WayContext, type WayWords,
} from './closed-ways';
import { normalizeText } from './filter';
import { shutsBothWays, type AnsweredItem, type ForecastItem, type When } from './forecast';
import { lazy } from './lazy';
import { closedStretches, OPEN_END_PHRASE, shutUntil, streetPhraseIn, untilPhrase } from './time-phrase';
import type { VehicleMode } from './verdict';
import { withImpact } from './with-impact';

export interface ClosureQuestion {
  /** The closures of the answer, in its order. */
  closed: Items;
  /** Everything known about this road or place, also what has yet to start: it can take over. */
  all: readonly ForecastItem[];
  subject: AnswerSubject;
  mode: VehicleMode;
  when: When;
  /** At most this many lines. */
  max: number;
}

export interface ClosedSummary {
  /** How many streets, stretches or places are shut: the number in the headline. */
  count: number;
  /** What `count` counts: streets on a place page, spots on a road or in an area. */
  unit: 'weg' | 'plek';
  headline: string;
  /** "tot vr 8 jan 16:00" when it holds for every one of them; '' when they differ. */
  timePhrase: string;
  /** What "dicht in één richting" means for the reader; '' unless it is about one place. */
  subline: string;
  /** One line per street or stretch, at most `max`; empty when the headline says it all. */
  lines: string[];
  /** How many of them have no line, or not one for every direction. */
  left: number;
}

const ONE_WAY = ' in één richting';

/**
 * The closures of a window with their hours in it, by which two directions are shut together or in
 * turn (`isBothWays`). Read only when a road has a melding for each.
 */
export function withHoursIn(closed: readonly AnsweredItem[], mode: VehicleMode, when: When): AnsweredItem[] {
  if (when.kind === 'moment') return [...closed];
  const { from, to } = when;
  return closed.map((x) => {
    const shut = lazy(() => closedStretches(x.item, mode, from, to).map((s) => ({ start: Math.max(s.start, from), end: Math.min(s.end, to + 1) })));
    return {
      ...x,
      get shut() {
        return shut();
      },
    };
  });
}

/* ----------------------------------- lines ----------------------------------- */

interface Line extends WayWords {
  /** The key of its place: a stretch has a line for each direction. */
  place: string;
  items: Items;
  /** All meldingen about the same street or direction, also the ones that have yet to start. */
  street: readonly ForecastItem[];
}

/** What the lines need to know besides their own place. */
interface LineContext extends WayContext {
  /** Everything known per place. */
  allOf: (place: Group) => readonly ForecastItem[];
  /** What names the same two ends, also under another place. */
  sameEnds: (item: ForecastItem) => readonly ForecastItem[];
  phraseOf: (line: Line) => string;
}

/**
 * "Tot wanneer?" for a road that is shut both ways by a melding for each direction (`sides`), as if
 * one said it: up to the moment that one direction opens. The end of the first alone read "in beide
 * richtingen, tot di 20 okt 07:00, daarna weg dicht" (the N206 in Leiden, September 2026). What comes
 * back is read by the hours of both: on the N281 one direction was, and it said "weer dicht".
 */
function phraseForPair({ items, street }: Line, sides: readonly Group[], mode: VehicleMode, at: number): string {
  const as = (level: 'dicht' | 'rijbaan', item: ForecastItem): [ForecastItem, ForecastItem] => [item, withImpact(item, (was) => (was === 'dicht' || was === 'rijbaan' ? level : was))];
  const [opensLast = [], ...opensFirst] = sides
    .map((side) => side.items.map((x) => x.item))
    .sort((a, b) => shutUntil(b, mode, at) - shutUntil(a, mode, at));
  const both = opensFirst.flat().map((item) => as('dicht', item));
  const read = new Map([...both, ...opensLast.map((item) => as('rijbaan', item))]);
  const own = saysBothWays(items[0]) ? items[0].item : (both[0]?.[1] ?? items[0].item);
  return untilPhrase(own, street.map((item) => read.get(item) ?? item), mode, at, street.map(readTogether(street, mode, at, at)));
}

/** The hours of a window: with a melding for each direction those at which nobody gets through, or all of them when that never happens. */
function phraseInWindow({ items, street }: Line, sides: readonly Group[], mode: VehicleMode, from: number, to: number): string {
  const asOneWay = (item: ForecastItem): ForecastItem => withImpact(item, (was) => (was === 'dicht' ? 'rijbaan' : was));
  const together = sides.length > 1 ? readTogether(street, mode, from, to) : (item: ForecastItem): ForecastItem => item;
  const read = isInTurn(items) ? asOneWay : together;
  return streetPhraseIn(items.map((x) => read(x.item)), mode, from, to, street.map(read));
}

/** Nobody publishes the end of an opening: then the reason says more than "einde niet opgegeven". */
const BRIDGE_IS_OPEN = 'brug open voor de scheepvaart';

/** The works beside an open bridge have an end of their own; the opening says nothing about it. */
function worksOf(line: Line): Line {
  const [first, ...rest] = line.items.filter((x) => !isOpening(x));
  if (!first || first.verdict.level !== line.items[0].verdict.level) return line;
  return { ...line, items: [first, ...rest], street: line.street.filter((item) => !isOpening({ item })) };
}

/**
 * "Tot wanneer?" for a line about one direction. For its carriageway "weg dicht" is no more than "dicht in één richting", so
 * the next closure of it is "weer dicht", however the two are filed.
 */
function phraseOneWay({ items: [{ item: own }], street }: Line, mode: VehicleMode, at: number): string {
  const asOneWay = (item: ForecastItem): ForecastItem => (shutsOneSide(item) ? withImpact(item, (was) => (was === 'dicht' ? 'rijbaan' : was)) : item);
  const read = new Map([own, ...street].map((item) => [item, asOneWay(item)]));
  return untilPhrase(read.get(own) ?? own, street.map((item) => read.get(item) ?? item), mode, at);
}

function phraseAtMoment(line: Line, sides: readonly Group[], mode: VehicleMode, at: number): string {
  if (sides.length > 1) return phraseForPair(line, sides, mode, at);
  return line.items.every(leavesSideOpen) ? phraseOneWay(line, mode, at) : untilPhrase(line.items[0].item, line.street, mode, at);
}

/** "Tot wanneer?" for one street or stretch: over all its meldingen, never over the first alone. */
function phraseFor(whole: Line, mode: VehicleMode, when: When): string {
  // A period is about every closure in it: works that start tonight do not undo the bridge that is open now.
  const line = when.kind === 'window' ? whole : worksOf(whole);
  const sides = sidesOf(line.items.filter(leavesSideOpen));
  if (when.kind === 'window') return phraseInWindow(line, sides, mode, when.from, when.to);
  const until = phraseAtMoment(line, sides, mode, when.at);
  return until === OPEN_END_PHRASE && line.items.every(isOpening) ? BRIDGE_IS_OPEN : until;
}

function isOpposite(a: AnsweredItem, b: AnsweredItem): boolean {
  const [x, y] = [fromTo(a.item), fromTo(b.item)];
  return x !== null && y !== null && normalizeText(x.from) === normalizeText(y.to) && normalizeText(x.to) === normalizeText(y.from);
}

/**
 * A melding that shuts only the other direction. Also one filed as "weg dicht", on a line that names its own direction:
 * "daarna weer dicht" was read as about that one. Of a line that names none nobody can tell, and then it is a warning.
 */
function isOtherSide(dir: string | undefined, item: ForecastItem, isWayNamed: boolean): boolean {
  const { d, f } = item;
  const isAboutOne = f.properties.imp !== 'dicht' || (isWayNamed && shutsOneSide(item));
  return dir !== undefined && d?.dir !== undefined && d.dir !== dir && isAboutOne && !shutsBothWays(item);
}

/**
 * Another melding on the stretch speaks for this line when it is about the same direction, or about
 * both. By the names too: on the A10 the other side of the ring has the direction of this one.
 */
function isSameWay(x: AnsweredItem, other: ForecastItem): boolean {
  if (shutsBothWays(other)) return true;
  return !isOtherSide(x.item.d?.dir, other, fromTo(x.item) !== null) && normalizeText(directionOf(x.item) ?? '') === normalizeText(directionOf(other) ?? '');
}

/** Everything known about a road that is shut one way now, without what shuts only the other way. */
function onThisSide(items: Items, all: readonly ForecastItem[], isWayNamed: boolean): readonly ForecastItem[] {
  const [dir, ...others] = new Set(items.map((x) => x.item.d?.dir));
  return others.length > 0 || isBothWays(items) ? all : all.filter((item) => !isOtherSide(dir, item, isWayNamed));
}

/**
 * What lies at the closures of a line that names a stretch: its end and its return are read as those
 * of that stretch. "A28 Assen → Oranjekanaal: tot di 5 jan, daarna weer dicht wo 6 jan" gave the
 * night of another one, 8 km further on (Beilen, 4 January 2027).
 */
function atStretch(items: Items, all: readonly ForecastItem[]): readonly ForecastItem[] {
  return all.filter((item) => items.some((x) => isSameSpot(x.item, item)));
}

/**
 * Everything known about the closures of a line on a road: of their place, or of the stretch they
 * name. "Emmeloord → Lemmer: tot zo 27 sep 19:30" kept silent about the melding that shut the same
 * stretch both ways from that minute, filed under another town (the A6, September 2026).
 */
function knownAbout(items: Items, place: Group, c: LineContext): readonly ForecastItem[] {
  const ofPlace = c.allOf(place);
  return fromTo(items[0].item) ? atStretch(items, [...new Set([...ofPlace, ...items.flatMap((x) => c.sameEnds(x.item))])]) : ofPlace;
}

/**
 * A stretch that one melding shuts both ways is one line, also when others shut one direction for
 * longer: that is in its phrase. "Bij Klazienaveen: beide richtingen, een deel tot ma 15 feb" stood
 * right above "Bij Klazienaveen: in één richting, tot zo 28 feb" (the N862, 2026-12-24).
 */
function bothWaysLine(place: Group, c: LineContext): Line | null {
  const first = place.items.find(saysBothWays);
  if (!first) return null;
  const items: Items = [first, ...place.items.filter((x) => x !== first)];
  return { place: place.key, label: placeLabel(first, c.subject), note: 'beide richtingen', items, street: knownAbout(items, place, c) };
}

/** The lines of one stretch of a numbered road: one per direction, or one for both with the same end. */
function stretchLines(place: Group, c: LineContext): Line[] {
  const whole = bothWaysLine(place, c);
  if (whole) return [whole];
  // Without a stretch the place has one name: "Bij Terneuzen" also for a melding of which only the gemeente is known.
  // An open bridge has its own.
  const isNamed = (x: AnsweredItem): boolean => fromTo(x.item) !== null || isOpening(x);
  const near = place.items.find((x) => !isNamed(x));
  const labelOf = (x: AnsweredItem): string => placeLabel(isNamed(x) ? x : (near ?? x), c.subject);
  // The arrow in the label tells the directions apart, else the direction that is named.
  const lines = groupBy(place.items, (x) => `${labelOf(x)}|${fromTo(x.item) ? '' : (wayOf(x.item, c.subject) ?? '')}`).map(
    ({ items }): Line => ({ place: place.key, label: labelOf(items[0]), note: directionNote(items, c), items, street: knownAbout(items, place, c).filter((item) => items.some((x) => isSameWay(x, item))) }),
  );
  const [there, back] = lines;
  if (!there || !back || lines.length > 2 || !isOpposite(there.items[0], back.items[0]) || c.phraseOf(there) !== c.phraseOf(back)) return lines;
  const ends = fromTo(there.items[0].item);
  const road = c.subject.kind === 'road' ? '' : `${numberedRoad(there.items[0].item) ?? ''} `;
  const items: Items = [...there.items, ...back.items];
  return [{ ...there, label: `${road}${ends ? bothEnds(ends) : there.label}`, note: 'beide richtingen', items, street: knownAbout(items, place, c) }];
}

/**
 * What is shut on the bridge, or close to it: one line; one per direction when those end at
 * different moments and the reader can tell them apart.
 */
function crossingLines(place: Group, c: LineContext): Line[] {
  const all = c.allOf(place);
  const [first] = place.items;
  const isOnIt = place.key === c.subject.crossing?.on;
  const note = wayNote(place.items, c);
  const whole: Line = { place: place.key, label: placeLabel(first, c.subject), note, items: place.items, street: onThisSide(place.items, all, note !== '') };
  // A street that is shut is shut both ways: not said, as in its headline.
  if (streetBeside(first.item, c.subject) !== null) return [{ ...whole, note: isOneWay(place.items, c.subject) && !c.isOneWaySaid ? ONE_WAY.trim() : '' }];
  if (place.items.some((x) => saysBothWays(x) || wayOf(x.item, c.subject) === null)) return [whole];
  const ways = groupBy(place.items, (x) => x.item.d?.dir ?? '').map(({ key, items }): Line => {
    const note = wayNote(items, { ...c, isOneWaySaid: false });
    // On the bridge itself the headline named the place: "Richting Venlo: tot …".
    return { ...whole, ...(isOnIt ? { label: capital(note), note: '' } : { note }), items, street: all.filter((item) => shutsBothWays(item) || item.d?.dir === key) };
  });
  const [there, back] = ways;
  return there && back && c.phraseOf(there) !== c.phraseOf(back) ? ways : [whole];
}

/** The one line of a street, or of a numbered road on a place page ("N214: op 2 plekken"). */
function wayLine(place: Group, c: LineContext): Line {
  const { items } = place;
  const words = wayLabel(place, c.subject, c.isOneWaySaid);
  const note = stretchBothWays(items) && isBothWays(items) ? 'beide richtingen' : words.note;
  // Without a name another melding may be about another street of the town.
  if (!words.label) return { ...words, note, place: place.key, items, street: items.map((x) => x.item) };
  const road = numberedRoad(items[0].item);
  const isStretch = road !== null && words.label !== road;
  const all = onThisSide(items, c.allOf(place), isStretch);
  return { ...words, note, place: place.key, items, street: isStretch ? atStretch(items, all) : all };
}

function lineText(line: Line, subject: AnswerSubject, phrase: string): string {
  const label = line.label || namelessLabel(line.items[0].item, subject);
  const what = [line.note, phrase].filter((s) => s !== '').join(', ');
  if (!label) return capital(what);
  return what ? `${label}: ${what}` : label;
}

/** Every closure on its line, the ones without a name last. */
function linesOf(places: readonly Group[], c: LineContext): Line[] {
  const byStretch = (g: Group): boolean => c.subject.kind === 'road' || (c.subject.kind === 'gebied' && numberedRoad(g.items[0].item) !== null);
  const linesFor = (g: Group): Line[] => {
    if (crossingWhere(g.items[0].item, c.subject)) return crossingLines(g, c);
    return byStretch(g) ? stretchLines(g, c) : [wayLine(g, c)];
  };
  const all = places.flatMap(linesFor);
  return [...all.filter((l) => l.label !== ''), ...all.filter((l) => l.label === '')];
}

/* --------------------------------- headline --------------------------------- */

/** "in beide richtingen" / "richting Eemnes". A street that is shut is shut both ways: not said. */
function headlineDirection({ items }: Group, subject: AnswerSubject): string {
  const inTurn = isInTurn(items) ? inTurnNote(items, subject) : null;
  if (inTurn !== null) return inTurn && `, ${inTurn}`;
  if (isBothWays(items)) return isLocal(subject) && !numberedRoad(items[0].item) ? '' : ', in beide richtingen';
  const way = items.map((x) => wayOf(x.item, subject)).find((w) => w !== null);
  return way ? `, ${way}` : '';
}

/**
 * "Merwedebrug dicht, in beide richtingen"; "N206 dicht in één richting vlak bij de brug, richting
 * Leiden"; "A16 dicht in de tunnel" when the traffic goes through the other tube.
 */
function crossingHeadline({ items }: Group, where: string, subject: AnswerSubject, shut: string, direction: string): string {
  const [{ item }] = items;
  if (subject.crossing && where === subject.crossing.on && !isPartShut(items, subject)) return `${subject.crossing.name} ${shut}${direction}`;
  const street = streetBeside(item, subject);
  const road = items.map((x) => numberedRoad(x.item)).find((r) => r !== null);
  return `${street || road || streetOf(item) || 'Weg'} ${shut} ${where}${street === null && road ? direction : ''}`;
}

/** One closed street or stretch: "Coolsingel dicht", "Dicht tussen Vianen en Everdingen, richting Utrecht". */
function headlineOfOne(place: Group, subject: AnswerSubject): string {
  const [first] = place.items;
  const shut = `dicht${isOneWay(place.items, subject) && !isInTurn(place.items) ? ONE_WAY : ''}`;
  const direction = headlineDirection(place, subject);
  const crossing = crossingWhere(first.item, subject);
  if (crossing) return crossingHeadline(place, crossing, subject, shut, direction);
  // A street page is about one street: its name, not the wording of the first melding's title.
  if (subject.kind === 'straat') return `${subject.name} ${shut}${direction}`;
  const where = (isLocal(subject) ? '' : onOpenBridge(place.items)) || wherePhrase(first, subject);
  // "Dicht bij Leiden" can be read as "close to Leiden".
  const at = where ? ` ${shut === 'dicht' ? where.replace(/^bij /, 'ter hoogte van ') : where}` : '';
  if (subject.kind === 'road') return `D${shut.slice(1)}${at}${direction}`;
  const name = numberedRoad(first.item) ?? place.items.map((x) => streetOf(x.item)).find((s) => s !== null) ?? null;
  if (name) return `${name} ${shut}${at}${direction}`;
  // "Weg dicht in Vleuten" / "Weg dicht in Utrecht": the title itself named no street.
  return `Weg ${shut}${at || (subject.name ? ` in ${subject.name}` : '')}${direction}`;
}

/** The two directions of one spot, each under a place of its own (by the arrow of the one, the town of the other). */
function isOpposed(a: ForecastItem, b: ForecastItem): boolean {
  const road = numberedRoad(a);
  return Boolean(a.d?.dir && b.d?.dir) && a.d?.dir !== b.d?.dir && road !== null && road === numberedRoad(b) && isSameSpot(a, b);
}

/**
 * Every place is shut one way. Not when two of them are the two directions of one spot: nobody gets
 * past Roermond, and it read "Dicht in één richting op 2 plekken" (the A73, 23 September 2026).
 */
function isAllOneWay(places: readonly Group[], subject: AnswerSubject): boolean {
  if (!places.every((g) => isOneWay(g.items, subject))) return false;
  return !places.some((g, i) => places.slice(i + 1).some((other) => g.items.some((x) => other.items.some((y) => isOpposed(x.item, y.item)))));
}

function headlineOf(places: readonly Group[], subject: AnswerSubject, isOneWaySaid: boolean): string {
  const [only] = places;
  const crossing = places.find((g) => g.key === subject.crossing?.on);
  if (crossing) return headlineOfOne(crossing, subject);
  if (only && places.length === 1) return headlineOfOne(only, subject);
  const oneWay = isOneWaySaid ? ONE_WAY : '';
  return isLocal(subject) ? `${places.length} wegen dicht${oneWay}` : `Dicht${oneWay} op ${places.length} plekken`;
}

/**
 * Under "dicht in één richting": what it means for the reader. Only for one place: with several,
 * one direction would suggest the others are open. "Niet gemeld" only when the detail is loaded and
 * has none; on the map (`d: null`) the direction may simply not be loaded.
 */
function sublineOf(places: readonly Group[], subject: AnswerSubject): string {
  const [only] = places;
  if (!only || places.length > 1 || !isOneWay(only.items, subject) || isInTurn(only.items)) return '';
  const way = only.items.map((x) => wayOf(x.item, subject)).find((w) => w !== null);
  if (way) return `Rijd je ${way}, houd dan rekening met een omleiding.`;
  return only.items[0].item.d ? 'De richting is niet gemeld; houd rekening met een omleiding.' : '';
}

/* ---------------------------------- summary ---------------------------------- */

/** The numbered road that is the only closed one of a place, when it is shut on several stretches. */
function onlyRoad(places: readonly Group[], subject: AnswerSubject): string | null {
  const [only] = places;
  if (!only || places.length > 1 || !isLocal(subject)) return null;
  const road = numberedRoad(only.items[0].item);
  return road && groupBy(only.items, (x) => stretchKey(x.item)).length > 1 ? road : null;
}

function phrases({ subject, mode, when }: Pick<ClosureQuestion, 'subject' | 'mode' | 'when'>): LineContext['phraseOf'] {
  const made = new Map<Items, string>();
  return (line) => {
    const phrase = made.get(line.items) ?? phraseFor(line, mode, when);
    made.set(line.items, phrase);
    // Two meldingen on one street can be about different parts of it; a bridge has no parts. Its name
    // is in the headline: "Haringvlietbrug dicht", "open voor de scheepvaart".
    return line.place === subject.crossing?.on ? phrase.replace(/^(?:een deel:? |brug )/, '') : phrase;
  };
}

/** What stands under the headline: the end of what it names, and lines for the rest. */
interface UnderHeadline {
  timePhrase: string;
  lines: readonly Line[];
  /** `timePhrase` holds for every line too: said once. */
  isSaidForAll: boolean;
}

/**
 * The bridge itself is shut: the headline and its end are about the bridge. What is shut close to it
 * has a line, unless it ends at the same moment and shuts no other direction.
 */
function underCrossing(own: readonly [Line, ...Line[]], others: readonly Line[], phraseOf: LineContext['phraseOf']): UnderHeadline {
  const [first] = own;
  if (own.length > 1) return { timePhrase: '', lines: [...own, ...others], isSaidForAll: false };
  const side = first.items[0].item.d?.dir;
  const isCovered = (l: Line): boolean => phraseOf(l) === phraseOf(first) && (isBothWays(first.items) || l.items.every((x) => !saysBothWays(x) && x.item.d?.dir === side));
  return { timePhrase: phraseOf(first), lines: others.filter((l) => !isCovered(l)), isSaidForAll: false };
}

function underHeadline(lines: readonly Line[], subject: AnswerSubject, phraseOf: LineContext['phraseOf']): UnderHeadline {
  const [crossing, ...ways] = lines.filter((l) => l.place === subject.crossing?.on);
  if (crossing) return underCrossing([crossing, ...ways], lines.filter((l) => l.place !== crossing.place), phraseOf);
  const [first] = lines;
  const common = first && lines.every((l) => phraseOf(l) === phraseOf(first)) ? phraseOf(first) : '';
  return { timePhrase: common, lines: lines.length > 1 ? lines : [], isSaidForAll: common !== '' };
}

/**
 * At most `max` lines, none of them twice, and how many places have one that is not among them. Two
 * keys can be one stretch, by the arrow of a title and by the town of another melding (the N35, 21
 * January 2027). It stays counted as two: the map has no more than the titles, and says as many.
 */
function pickLines(lines: readonly Line[], max: number, textOf: (line: Line) => string): Pick<ClosedSummary, 'lines' | 'left'> {
  const shown = new Map<string, string>();
  const left = new Set<string>();
  for (const line of lines) {
    const text = shown.size < max ? textOf(line) : null;
    if (text !== null && !shown.has(text)) shown.set(text, line.place);
    else if (text === null || shown.get(text) !== line.place) left.add(line.place);
  }
  return { lines: [...shown.keys()], left: left.size };
}

/** The closures of an answer, in its order, as one headline and at most `max` lines. */
export function summarizeClosures(q: ClosureQuestion): ClosedSummary {
  const { closed, all, subject, max } = q;
  const places = groupBy(closed, (x) => placeKey(x.item, subject));
  const road = onlyRoad(places, subject);
  if (road) {
    const own = summarizeClosures({ ...q, all: all.filter((item) => wayKey(item) === wayKey(closed[0].item)), subject: { kind: 'road', name: road } });
    return { ...own, headline: `${road} ${own.headline.charAt(0).toLowerCase()}${own.headline.slice(1)}` };
  }
  const phraseOf = phrases(q);
  const isOneWaySaid = isAllOneWay(places, subject);
  const every = linesOf(places, { subject, isOneWaySaid, allOf: perPlace(all, subject), sameEnds: perEnds(all), phraseOf });
  const { timePhrase, lines, isSaidForAll } = underHeadline(every, subject, phraseOf);
  return {
    count: places.length,
    unit: isLocal(subject) ? 'weg' : 'plek',
    headline: headlineOf(places, subject, isOneWaySaid),
    timePhrase,
    subline: sublineOf(places, subject),
    ...pickLines(lines, max, (l) => lineText(l, subject, isSaidForAll ? '' : phraseOf(l))),
  };
}
