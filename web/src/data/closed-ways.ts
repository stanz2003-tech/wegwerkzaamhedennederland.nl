/**
 * What counts as one closed street or stretch, which way it is shut, and what it is called: the
 * words of the answer card (data/closed-places.ts), of the agenda and the description
 * (data/closed-names.ts) and of the day strip.
 *
 * What counts as one:
 *   on a gemeente or woonplaats page   a street (name and town), or a numbered road
 *   on a road page                     a stretch, both directions together; else the town it is near
 *   on the page of a bridge or tunnel  the crossing itself, its own road close to it, and each other
 *                                      street or path there
 *   in an area (map, route)            a stretch of a numbered road, or a street
 * The count reads the title and the town only, never the detail: the map has no detail (`d: null`)
 * and must say the same number as the page. Pure; tested in web/test/answer-closed-places.test.mjs.
 */
import type { AnswerSubject } from './answer';
import { isWithinKm } from './crossing-geometry';
import { normalizeText } from './filter';
import { shutsBothWays, type AnsweredItem, type ForecastItem } from './forecast';
import { lazy } from './lazy';
import { MS } from './time';
import { mergeStretches, sharedBy, type ClosedStretch } from './time-phrase';
import { arrowSection, itemPlaceName, itemSection, sectionName, streetKey } from './way-name';

/** Never empty, in answer order: the heaviest first. */
export type Items = readonly [AnsweredItem, ...AnsweredItem[]];

export interface Group {
  key: string;
  items: Items;
}

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function groupBy(items: readonly AnsweredItem[], keyOf: (x: AnsweredItem) => string): Group[] {
  const groups = new Map<string, [AnsweredItem, ...AnsweredItem[]]>();
  for (const x of items) {
    const key = keyOf(x);
    const list = groups.get(key);
    if (list) list.push(x);
    else groups.set(key, [x]);
  }
  return Array.from(groups, ([key, list]) => ({ key, items: list }));
}

export function isLocal(subject: AnswerSubject): boolean {
  return subject.kind === 'gemeente' || subject.kind === 'woonplaats';
}

/** "A27", "N214"; null for a street, also when it has a city number ("s113 · Middenweg"). */
export function numberedRoad(item: ForecastItem): string | null {
  const { road } = item.f.properties;
  if (!road) return null;
  return /^s\d/i.test(road) && sectionName(item) !== null ? null : road;
}

function townOf(item: ForecastItem): string | undefined {
  const p = item.f.properties;
  return p.woonplaats ?? p.gemeente;
}

/**
 * "bij Hank"; "in de gemeente Apeldoorn" when nothing more is known: "bij Apeldoorn" stood over works
 * near Uddel, 14 km from that town (the N310, 5 October 2026). '' when neither is known.
 */
export function nearTown({ f: { properties: p } }: ForecastItem): string {
  if (p.woonplaats) return `bij ${p.woonplaats}`;
  return p.gemeente ? `in de gemeente ${p.gemeente}` : '';
}

/** A bridge that stands open for ships. */
export function isOpening({ item }: Pick<AnsweredItem, 'item'>): boolean {
  return item.f.properties.cat === 'brug';
}

/**
 * "op de Haringvlietbrug": one open bridge is all that shuts this place, and its title has the name.
 * "In de gemeente Hoeksche Waard" stood over it on the A29 (23 September 2026). '' for everything else.
 */
export function onOpenBridge(items: Items): string {
  const names = new Set(items.map(({ item }) => (sectionName(item) ?? '').replace(/ \(.*\)$/, '')));
  const [name = ''] = names;
  // "Brug open" is the title when the address lookup failed (pipeline/src/title.js).
  const isOneBridge = names.size === 1 && /brug(?![a-z])/i.test(name) && !/^brug open$/i.test(name) && items.every(isOpening);
  return isOneBridge ? `op de ${name.replace(/^B(?=rug )/, 'b')}` : '';
}

/* ------------------------------ what counts as one ------------------------------ */

/** A stretch of a road, the same for both directions ("gorinchem|werkendam"); else the town. */
export function stretchKey(item: ForecastItem): string {
  const arrow = arrowSection(item);
  if (arrow) return [arrow.from, arrow.to].map(normalizeText).sort().join('|');
  return normalizeText(townOf(item) ?? itemSection(item));
}

/**
 * On the page of a bridge or tunnel: "op de brug" or "vlak bij de brug". Null for what lies further
 * on, and on every other page.
 */
export function crossingWhere(item: ForecastItem, { crossing }: AnswerSubject): string | null {
  const spot = crossing?.spotOf(item);
  if (!crossing || !spot) return null;
  return spot === 'op' ? crossing.on : crossing.beside;
}

/** "A29", "Rijksweg A29": how the geocoder calls a numbered road. */
function isSameRoad(street: string, road: string): boolean {
  return normalizeText(street).replace(/^(?:rijksweg|provinciale ?weg) /, '') === normalizeText(road);
}

/**
 * What is shut close to a bridge and is not the road over it: "Zeeweg", "Fietspad aan de westzijde",
 * '' when nobody named it; null for the road itself, on the bridge and on every other page. Taken as
 * one place, the Zeeweg gave its two directions and its end to the N206, which was shut one way for a
 * night (the Nieuwe Roversbrug, 30 September 2026).
 */
export function streetBeside(item: ForecastItem, { crossing, name }: AnswerSubject): string | null {
  if (item.f.properties.road || crossing?.spotOf(item) !== 'bij') return null;
  const path = crossing.pathOf(item);
  if (path !== null) return path;
  const street = streetOf(item);
  return isSameRoad(street ?? item.d?.street ?? '', name) ? null : (street ?? '');
}

/** The place of a melding on the page of a bridge: on it, its own road close to it, or a street there. */
function crossingKey(item: ForecastItem, subject: AnswerSubject): string | null {
  const where = crossingWhere(item, subject);
  return where !== null && streetBeside(item, subject) !== null ? `${where}|${wayKey(item)}` : where;
}

/** Per feature: a title is read once, not after every pan of the map (INP). */
const wayKeys = new WeakMap<ForecastItem['f'], string>();

/** A numbered road, or a street in its town. */
export function wayKey(item: ForecastItem): string {
  const known = wayKeys.get(item.f);
  if (known !== undefined) return known;
  const street = item.f.properties.road ? normalizeText(streetOf(item) ?? '') : streetKey(item);
  const key = numberedRoad(item)?.toUpperCase() ?? `${street}|${normalizeText(townOf(item) ?? '')}`;
  wayKeys.set(item.f, key);
  return key;
}

/** The street or stretch a melding is about, closed or not. */
export function placeKey(item: ForecastItem, subject: AnswerSubject): string {
  if (subject.kind === 'straat') return '';
  if (subject.kind === 'road') return crossingKey(item, subject) ?? stretchKey(item);
  const road = subject.kind === 'gebied' ? numberedRoad(item) : null;
  return road ? `${road.toUpperCase()}|${stretchKey(item)}` : wayKey(item);
}

/** How many different roads and streets the closures are on ("In beeld: 3 wegen dicht"). */
export function closedWayCount(closed: readonly AnsweredItem[]): number {
  return new Set(closed.map((x) => wayKey(x.item))).size;
}

/** Everything that shuts the bridge or tunnel leaves another tube or side of it open. */
export function isPartShut(items: Items, { crossing }: AnswerSubject): boolean {
  return crossing !== undefined && items.every((x) => crossing.isPart(x.item));
}

/* ----------------------------------- where ----------------------------------- */

/** From and to of the measure: the detail's, else the title's arrow; null when neither has both. */
export function fromTo(item: ForecastItem): { from: string; to: string } | null {
  const { d } = item;
  if (d?.from && d?.to) return { from: d.from, to: d.to };
  return arrowSection(item);
}

/** The direction that is closed, when the data says it ("Eemnes"); null when it does not. */
export function directionOf(item: ForecastItem): string | null {
  return item.d?.to ?? arrowSection(item)?.to ?? null;
}

/**
 * "richting Eemnes"; null when the data does not say it. On the page of a bridge a closure can end
 * at that bridge, and "Merwedebrug dicht, richting Merwedebrug" leads nowhere: "vanuit Werkendam".
 */
export function wayOf(item: ForecastItem, { crossing }: AnswerSubject): string | null {
  const isBridge = (place: string): boolean => crossing !== undefined && new RegExp(`^${normalizeText(crossing.name)}(?![a-z0-9])`).test(normalizeText(place));
  const to = directionOf(item);
  if (!to) return null;
  if (!isBridge(to)) return `richting ${to}`;
  const from = fromTo(item)?.from;
  return from && !isBridge(from) ? `vanuit ${from}` : null;
}

/** One melding that says the road is shut both ways. */
export function saysBothWays(x: AnsweredItem): boolean {
  return x.verdict.level === 'dicht' && shutsBothWays(x.item);
}

/**
 * The meldingen per direction, the ones without left out. By the direction of the record when there
 * is one: near a town "richting Amstel" and "richting De Nieuwe Meer" are the same way round the A10.
 */
export function sidesOf(items: readonly AnsweredItem[]): Group[] {
  const recorded = items.filter((x) => x.item.d?.dir);
  return groupBy(recorded.length > 0 ? recorded : items, ({ item }) => item.d?.dir ?? normalizeText(directionOf(item) ?? '')).filter((g) => g.key !== '');
}

/**
 * "Weg dicht" that is about one carriageway: Rijkswaterstaat has a melding per direction. It names that
 * direction, or the road is a motorway, which has a carriageway for each. Not when only its place on
 * the map has a direction (Gemeente Haarlem, the Buitenrustbrug): nobody says the other side is open.
 * Nor for an open bridge: nobody gets over it.
 */
export function shutsOneSide(item: ForecastItem): boolean {
  const road = numberedRoad(item);
  if (road === null || !item.d?.dir || isOpening({ item }) || shutsBothWays(item)) return false;
  return /^A\d/i.test(road) || directionOf(item) !== null;
}

/** The other direction stays open beside this closure. */
export function leavesSideOpen(x: AnsweredItem): boolean {
  return !saysBothWays(x) && (x.verdict.level === 'rijbaan' || shutsOneSide(x.item));
}

function leavesOneSide(items: Items): boolean {
  return items.every((x) => x.verdict.level === 'rijbaan' || shutsOneSide(x.item));
}

/**
 * Another melding shuts the other direction of this stretch in the same hours, maybe one that the page does not have:
 * Gorinchem read "A27 op 3 plekken in één richting" while Altena has the other one (15 January 2027). Then nothing is
 * said of one direction. On the page of a bridge every closure is at hand, and this may be about another part of it.
 */
function isShutBothSides(items: readonly AnsweredItem[], { crossing, isWholeTold }: AnswerSubject): boolean {
  return crossing === undefined && !isWholeTold && items.some((x) => x.item.f.properties.both === 'samen');
}

/** Each of them shuts one carriageway, also when it is filed as "weg dicht", and none the other one. */
export function isOneSide(items: Items, subject: AnswerSubject): boolean {
  return leavesOneSide(items) && !isBothWays(items) && !isShutBothSides(items, subject);
}

/** Two directions that are shut together for no longer than this are shut in turn. */
export function slackIn(lengthMs: number): number {
  return Math.min(2 * MS.hour, lengthMs / 4);
}

/** The directions are shut at the same time: by the hours of the asked window, and at one moment always. */
function areTogether(sides: readonly Group[]): boolean {
  const runs = sides.map(({ items }) => items.flatMap((x) => x.shut ?? []));
  if (sides.some(({ items }) => items.some((x) => x.shut === undefined))) return true;
  const length = (list: readonly ClosedStretch[]): number => mergeStretches(list).reduce((sum, s) => sum + s.end - s.start, 0);
  const shared = runs.flatMap((a, i) => runs.slice(i + 1).flatMap((b) => sharedBy(a, b)));
  return length(shared) > slackIn(length(runs.flat()));
}

/** What is said of a road that is shut one way at one time and the other way at another. */
export const IN_TURN = 'telkens in één richting';

/** `IN_TURN`; '' when that is not the whole story. */
export function inTurnNote(items: readonly AnsweredItem[], subject: AnswerSubject): string {
  return isShutBothSides(items, subject) ? '' : IN_TURN;
}

/**
 * Each direction is shut at its own hours of the asked window: the N281 until 07:00 one way and from
 * 19:00 the other was "in beide richtingen" (25 September 2026).
 */
export function isInTurn(items: Items): boolean {
  const sides = sidesOf(items);
  return sides.length > 1 && leavesOneSide(items) && !items.some(saysBothWays) && !areTogether(sides);
}

/** Shut both ways: one melding says so, or there is one for either direction. */
export function isBothWays(items: Items): boolean {
  return items.some(saysBothWays) || (sidesOf(items).length > 1 && !isInTurn(items));
}

/** Every stretch is shut in one direction only. A place on a road or at a bridge is one stretch. */
export function isOneWay(items: Items, subject: AnswerSubject): boolean {
  const stretches = subject.kind === 'road' ? [{ items }] : groupBy(items, (x) => stretchKey(x.item));
  return !isShutBothSides(items, subject) && stretches.every((g) => g.items.every((x) => x.verdict.level === 'rijbaan') && !isBothWays(g.items));
}

/** Where the measure is, for the headline: "tussen Vianen en Everdingen" / "bij Hank" / "op de brug" / "in Dalem" / "". */
export function wherePhrase({ item }: Pick<AnsweredItem, 'item'>, subject: AnswerSubject): string {
  const crossing = crossingWhere(item, subject);
  if (crossing) return crossing;
  const ft = fromTo(item);
  if (ft) return `tussen ${ft.from} en ${ft.to}`;
  if (subject.kind === 'road' || (subject.kind === 'gebied' && numberedRoad(item))) return nearTown(item);
  const { woonplaats } = item.f.properties;
  return woonplaats && (subject.kind === 'gebied' || (subject.kind === 'gemeente' && woonplaats !== subject.name)) ? `in ${woonplaats}` : '';
}

/** The street of a melding: from its title, or the street that a city number stands for. */
export function streetOf(item: ForecastItem): string | null {
  const section = item.f.properties.road ? sectionName(item) : null;
  return section ? (section.split(',')[0] ?? section).trim() : itemPlaceName(item);
}

/** "Vianen → Everdingen"; "Everdingen–Vianen" when that melding shuts it both ways. */
function stretchName(x: AnsweredItem): string | null {
  const ft = fromTo(x.item);
  if (!ft) return null;
  return saysBothWays(x) ? bothEnds(ft) : `${ft.from} → ${ft.to}`;
}

/** The two meldingen of a pair name the stretch in opposite order; sorted, they read the same. */
export function bothEnds(ft: { from: string; to: string }): string {
  return [ft.from, ft.to].sort((a, b) => a.localeCompare(b, 'nl')).join('–');
}

/** "Avelingen–Werkendam": the one stretch of a numbered road that these shut both ways, or in turn; else null. */
export function stretchBothWays(items: Items): string | null {
  const [{ item }] = items;
  if (numberedRoad(item) === null || !(isBothWays(items) || isInTurn(items)) || items.some((x) => stretchKey(x.item) !== stretchKey(item))) return null;
  const ends = fromTo(item);
  return ends && bothEnds(ends);
}

/** A structure that is itself the place of the works, also when the location code starts there. */
const STRUCTURE_RE = /(?:brug|tunnel|sluis|sluizen|viaduct|aquaduct)\b/i;

/**
 * What stands behind the number of a road on a place page: the street or the bridge in its title,
 * else the town of the works when that is another one. Not the junction where the location code
 * starts: "N749 Ommen" stood over works in Wierden, 19.6 km from Ommen (5 October 2026).
 */
function roadPlace(item: ForecastItem, subject: AnswerSubject): string {
  const name = sectionName(item);
  if (name !== null && (STRUCTURE_RE.test(name) || normalizeText(name) !== normalizeText(item.d?.from ?? ''))) return name;
  const { woonplaats } = item.f.properties;
  return name !== null && woonplaats && woonplaats !== subject.name ? `bij ${woonplaats}` : '';
}

/**
 * Where a melding is, at the head of its line: "Vianen → Everdingen" / "Bij Hank" on a road page,
 * "Croeselaan" / "Dorpsstraat, Bathmen" / "N214 Wijngaarden → Goudriaan" on a place page, "A27 bij
 * Hank" in an area. '' when nothing names it.
 */
export function placeLabel(x: AnsweredItem, subject: AnswerSubject): string {
  const { item } = x;
  const crossing = crossingWhere(item, subject);
  if (crossing) {
    const street = streetBeside(item, subject);
    return street === null ? capital(crossing) : `${street || 'Een weg'} ${crossing}`;
  }
  const stretch = stretchName(x);
  if (subject.kind === 'road') {
    return stretch ?? (capital(onOpenBridge([x]) || nearTown(item)) || (sectionName(item) ?? ''));
  }
  const road = numberedRoad(item);
  if (road) {
    if (stretch) return `${road} ${stretch}`;
    const where = subject.kind === 'gebied' ? onOpenBridge([x]) || wherePhrase(x, subject) : roadPlace(item, subject);
    return where ? `${road} ${where}` : road;
  }
  const street = streetOf(item);
  if (!street) return '';
  const { woonplaats } = item.f.properties;
  return woonplaats && subject.kind !== 'straat' && woonplaats !== subject.name ? `${street}, ${woonplaats}` : street;
}

/** Two meldingen this close are about one stretch, also when they name its ends differently (the A76 at Geleen). */
const SAME_STRETCH_KM = 1;

export function isSameSpot(a: ForecastItem, b: ForecastItem): boolean {
  return a === b || isWithinKm(a.f.geometry, b.f.geometry, SAME_STRETCH_KM);
}

/* ----------------------------------- which way ----------------------------------- */

export interface WayContext {
  subject: AnswerSubject;
  /** The headline says "in één richting" for all of them. */
  isOneWaySaid: boolean;
}

/** "beide richtingen", "richting Venlo", "in één richting"; '' when it is not known, or said above. */
export function wayNote(items: Items, { subject, isOneWaySaid }: WayContext): string {
  if (isInTurn(items)) return inTurnNote(items, subject);
  if (isBothWays(items)) return 'beide richtingen';
  const way = items.map((x) => wayOf(x.item, subject)).find((w) => w !== null);
  if (way) return way;
  const isHalf = items[0].verdict.level === 'rijbaan' && !isShutBothSides(items, subject);
  return (isHalf || isOneSide(items, subject)) && !isOneWaySaid ? 'in één richting' : '';
}

/** The direction, for a line whose label has no arrow. */
export function directionNote(items: Items, c: WayContext): string {
  const [first] = items;
  return fromTo(first.item) && !saysBothWays(first) ? '' : wayNote(items, c);
}

export interface WayWords {
  /** '' when nothing names it. */
  label: string;
  /** "richting Venlo", "beide richtingen", "op 2 plekken"; '' when the label or the headline says it. */
  note: string;
}

/**
 * What a street is called, or a numbered road on a place page ("N214" "op 2 plekken"). Shut both ways
 * it has its two ends: the arrow of the first melding read as if the other way was open. `mixed`: the
 * direction differs per closure ("telkens in één richting").
 */
export function wayLabel({ items }: Group, subject: AnswerSubject, isOneWaySaid: boolean, mixed = isInTurn(items) ? inTurnNote(items, subject) : ''): WayWords {
  const [first] = items;
  const road = numberedRoad(first.item);
  const ends = stretchBothWays(items);
  if (road && ends) return { label: `${road} ${ends}`, note: mixed };
  const stretches = road ? groupBy(items, (x) => stretchKey(x.item)).length : 1;
  const named = items.find((x) => placeLabel(x, subject) !== '');
  const oneWay = (isOneWay(items, subject) || isOneSide(items, subject)) && (stretches > 1 || !fromTo(first.item));
  const to = stretches === 1 && oneWay ? directionOf(first.item) : null;
  const direction = mixed || (to ? `richting ${to}` : oneWay && !isOneWaySaid ? 'in één richting' : '');
  return {
    label: stretches > 1 && road ? road : named ? placeLabel(named, subject) : '',
    note: [stretches > 1 ? `op ${stretches} plekken` : '', direction].filter(Boolean).join(', '),
  };
}

/** "Een weg in Dalem": a closure that nobody named still counts. */
export function namelessLabel(item: ForecastItem, subject: AnswerSubject): string {
  return subject.kind === 'road' ? '' : `Een weg ${nearTown(item).replace(/^bij /, 'in ')}`.trim();
}

/** The meldingen per key, looked up only when asked. */
function indexBy(all: readonly ForecastItem[], keyOf: (item: ForecastItem) => string | null): () => ReadonlyMap<string, readonly ForecastItem[]> {
  return lazy(() => {
    const known = new Map<string, ForecastItem[]>();
    for (const item of all) {
      const key = keyOf(item);
      if (key === null) continue;
      const list = known.get(key);
      if (list) list.push(item);
      else known.set(key, [item]);
    }
    return known;
  });
}

/** The meldingen per place, the ones that have yet to start included. */
export function perPlace(all: readonly ForecastItem[], subject: AnswerSubject): (place: Group) => readonly ForecastItem[] {
  const known = indexBy(all, (item) => placeKey(item, subject));
  return ({ key, items }) => known().get(key) ?? items.map((x) => x.item);
}

/** The road and the two ends that the detail names, the same for both directions. */
function endsKey(item: ForecastItem): string | null {
  const { from, to } = item.d ?? {};
  return from && to ? [numberedRoad(item)?.toUpperCase() ?? '', ...[from, to].map(normalizeText).sort()].join('|') : null;
}

/**
 * The meldingen with the same two ends. Without an arrow in its title a melding is filed under its
 * town, so one stretch can be two places.
 */
export function perEnds(all: readonly ForecastItem[]): (item: ForecastItem) => readonly ForecastItem[] {
  const known = indexBy(all, endsKey);
  return (item) => known().get(endsKey(item) ?? '') ?? [];
}
