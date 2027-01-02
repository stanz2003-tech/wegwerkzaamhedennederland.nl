/**
 * The closed streets and stretches in a sentence that names a few of them: the rows of the agenda
 * (data/agenda.ts) and the description of a page (data/lasting.ts). As many as the headline of the
 * answer card counts, in its order (data/closed-places.ts). Pure; tested in
 * web/test/answer-closed-places.test.mjs, agenda.test.mjs and lasting.test.mjs.
 */
import type { AnswerSubject } from './answer';
import type { ShutWay } from './closed-runs';
import {
  bothEnds, crossingWhere, directionNote, fromTo, groupBy, IN_TURN, inTurnNote, isBothWays, isOneSide, isOneWay, isPartShut, isSameSpot, namelessLabel, numberedRoad, placeKey,
  onOpenBridge, streetBeside, nearTown, wayLabel, wayNote,
  type Group, type Items,
} from './closed-ways';
import { normalizeText } from './filter';
import type { AnsweredItem } from './forecast';
import { sectionName } from './way-name';

/**
 * What a place is called in a text that names a few of them (data/agenda.ts): "Spijksedijk" "in
 * Dalem", "N214" "op 2 plekken", "Noordeloos → Gorinchem" "", "bij Arcen" "richting Venlo".
 */
interface NameInText {
  head: string;
  /** Said of this place only; after two names it would read as if it holds for both. */
  tail: string;
  /** Nobody named it: `head` is "een weg" or "op een niet genoemde plek". */
  isNameless: boolean;
  /** The name without the direction; '' when nobody named it. */
  spot: string;
}

/** One closed street or stretch. */
export interface ClosedPlace extends Group {
  name: NameInText;
}

/**
 * "op de brug" "in beide richtingen", "vlak bij de tunnel" "richting Venlo"; "Zeeweg vlak bij de brug"
 * for another street there, and "A16 in de tunnel" when the traffic goes through the other tube.
 */
function crossingInText(where: string, items: Items, subject: AnswerSubject, mixed: string): NameInText {
  const [{ item }] = items;
  const street = streetBeside(item, subject);
  const context = { subject, isOneWaySaid: false };
  if (street !== null) {
    const head = `${street || 'een weg'} ${where}`;
    return { head, tail: mixed || (isOneWay(items, subject) ? 'in één richting' : ''), isNameless: street === '', spot: street && head };
  }
  const road = where === subject.crossing?.on && isPartShut(items, subject) ? numberedRoad(item) : null;
  const head = road ? `${road} ${where}` : where;
  return { head, tail: mixed || (isBothWays(items) ? 'in beide richtingen' : wayNote(items, context)), isNameless: false, spot: head };
}

function namesOneStretch([{ item }, ...others]: Items): boolean {
  const ends = fromTo(item);
  const isSame = (x: AnsweredItem): boolean => {
    const other = fromTo(x.item);
    return ends !== null && other !== null && bothEnds(other) === bothEnds(ends);
  };
  return others.every((x) => isSame(x) || isSameSpot(x.item, item));
}

/**
 * A stretch of the road of the page: both directions of one stretch are one place. Several stretches
 * near one town are "bij Amsterdam op meerdere plekken": "Amstel–Rivierenbuurt, en nog 2 keer" put
 * the works on the east and the north side of the A10 on its south side (January 2027).
 */
function stretchInText({ items }: Group, subject: AnswerSubject, mixed: string): NameInText {
  const [first] = items;
  const ends = fromTo(first.item);
  const town = onOpenBridge(items) || nearTown(first.item);
  if (town && !namesOneStretch(items)) {
    const way = mixed || (isOneWay(items, subject) || isOneSide(items, subject) ? 'in één richting' : '');
    return { head: town, tail: ['op meerdere plekken', way].filter(Boolean).join(' '), isNameless: false, spot: town };
  }
  if (ends) return { head: mixed || isBothWays(items) ? bothEnds(ends) : `${ends.from} → ${ends.to}`, tail: mixed, isNameless: false, spot: bothEnds(ends) };
  const head = town || sectionName(first.item);
  const tail = mixed || (isBothWays(items) ? '' : directionNote(items, { subject, isOneWaySaid: false }));
  return { head: head ?? 'op een niet genoemde plek', tail, isNameless: head === null, spot: head ?? '' };
}

/** What a place is called for the closures that shut it which `way` (data/closed-runs.ts). */
function nameInText(items: Items, subject: AnswerSubject, way: string): NameInText {
  const place: Group = { key: '', items };
  const crossing = crossingWhere(items[0].item, subject);
  if (crossing) return crossingInText(crossing, items, subject, way);
  const mixed = way === IN_TURN ? inTurnNote(items, subject) : way;
  if (subject.kind === 'road') return stretchInText(place, subject, mixed);
  const { label, note } = wayLabel(place, subject, false, mixed);
  const nameless = namelessLabel(items[0].item, subject);
  const [head = '', town] = label ? label.split(', ') : [nameless.charAt(0).toLowerCase() + nameless.slice(1)];
  const ends = numberedRoad(items[0].item) && fromTo(items[0].item);
  const spot = ends ? `${numberedRoad(items[0].item)} ${bothEnds(ends)}` : label;
  return { head, tail: [town ? `in ${town}` : '', note.replace(', ', ' ')].filter(Boolean).join(' '), isNameless: label === '', spot };
}

/**
 * The closures of an answer per street or stretch, in its order: as many as the headline counts. On
 * the page of a bridge the bridge comes first.
 */
export function closedPlaces(closed: readonly AnsweredItem[], subject: AnswerSubject): ClosedPlace[] {
  const places = groupBy(closed, (x) => placeKey(x.item, subject)).map((place) => ({ ...place, name: nameInText(place.items, subject, '') }));
  const isOnIt = (place: ClosedPlace): boolean => place.key === subject.crossing?.on;
  return [...places.filter(isOnIt), ...places.filter((place) => !isOnIt(place))];
}

/** The same place, called by the meldingen that shut it on the dates of the sentence: in the order of the answer. */
export function namedFor<P extends ClosedPlace>(place: P, { items, mixed }: Pick<ShutWay, 'items' | 'mixed'>, subject: AnswerSubject): P {
  const order = new Map(place.items.map((x, i) => [x.item, i]));
  const rank = (x: AnsweredItem): number => (x.verdict.level === 'dicht' ? 0 : 1);
  const at = (x: AnsweredItem): number => order.get(x.item) ?? place.items.length;
  const [first, ...rest] = [...items].sort((a, b) => rank(a) - rank(b) || at(a) - at(b));
  return first ? { ...place, name: nameInText([first, ...rest], subject, mixed) } : place;
}

/** A place in a sentence, with the keys it is counted under. */
export interface NamedPlace extends ClosedPlace {
  keys: readonly string[];
}

/**
 * Places with one name are one entry in a sentence: the description of the A2 had "Born–Urmond" twice,
 * once by the arrow in a title and once by the detail of another melding (January 2027). The answer
 * card keeps counting them apart: it has to say the same number as the map.
 */
export function byName(places: readonly ClosedPlace[]): NamedPlace[] {
  const found = new Map<string, NamedPlace>();
  for (const place of places) {
    const spot = normalizeText(place.name.spot) || `|${place.key}`;
    const same = found.get(spot);
    found.set(spot, same ? { ...same, items: [...same.items, ...place.items], keys: [...same.keys, place.key] } : { ...place, keys: [place.key] });
  }
  return [...found.values()];
}

/** "Spijksedijk in Dalem". */
export function placeName({ name: { head, tail } }: { name: Pick<NameInText, 'head' | 'tail'> }): string {
  return tail ? `${head} ${tail}` : head;
}

/**
 * Two places in one breath: "Noordschans en Dotterbloem in Dalem" when the end holds for both, else
 * the one with an end first: "Welsummerweg en Tempelhof in één richting" said it of both.
 */
export function pairNames(a: ClosedPlace, b: ClosedPlace): string {
  if (a.name.tail === b.name.tail) return placeName({ name: { head: `${a.name.head} en ${b.name.head}`, tail: a.name.tail } });
  return a.name.tail ? `${placeName(a)} en ${placeName(b)}` : `${placeName(b)} en ${placeName(a)}`;
}
