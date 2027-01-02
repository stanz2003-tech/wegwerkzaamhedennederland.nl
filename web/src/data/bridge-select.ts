/**
 * Which meldingen count for "Kan ik over de Merwedebrug?": the item SELECTION of a road bridge's
 * page. Whether a closure is on the bridge or on the road beside it, and what a melding says about
 * the bridge in its own words, is in data/crossing-closure.ts. The answer over the items chosen
 * here is made like that of a road (data/answer.ts).
 *
 * The site's promise is that it never says someone can pass when they cannot, so the rule leans
 * towards including: over-warning is acceptable, missing a closure on the bridge is not.
 *
 *   An item on the bridge's road (same road number, "A27 hrb" included) counts when its geometry
 *   comes within the bridge's radius (any segment of its line, not only its vertices: a closure
 *   whose line runs straight over the bridge has its vertices kilometres away), or when its text
 *   names the bridge or an alias (within NAME_MAX_KM, so a namesake elsewhere on the road does not).
 *
 *   An item on another road number never counts, however close: the A27 bridge is not closed by
 *   work on a parallel N-road 900 m away.
 *
 *   An item without a road number counts when it lies within the radius AND its text names the
 *   bridge, an alias or the bridge's road number ("de N359 is dicht bij de brug"), or when it names
 *   the bridge within NO_ROAD_NAME_MAX_KM. Distance alone is not enough there: next to a motorway
 *   bridge the items without a road number are the streets of the town underneath (18 of them within
 *   1,2 km of the A15 bridge over the Merwedekanaal on 2026-11-04), which do not close the bridge.
 *   Nor is a title the geocoder made of such a street ("A10, Amsterdam"): those are nobody's words.
 *   For a bridge in a motorway a report of the gemeente counts only when it names the bridge itself:
 *   only Rijkswaterstaat or a province closes a motorway. An opening, an incident or a queue is on
 *   the road its title names, whoever sends it.
 *
 * Pure; unit-tested in web/test/bridge-select.test.mjs.
 */
import type { AnswerSubject } from './answer';
import { BRIDGE_EXTRAS, DEFAULT_BRIDGE_RADIUS_KM, type BridgeExtra } from './bridge-aliases';
import { crossingKind } from './crossing';
import { asOnCrossing, closedPathName, crossingSpot, hasOtherWayThrough } from './crossing-closure';
import { distanceToGeometryKm } from './crossing-geometry';
import { matchesRoad, roadKey } from './entity';
import { normalizeText } from './filter';
import type { ForecastItem } from './forecast';
import { perObject } from './lazy';
import { isRoadNumberName } from './street';
import type { Category } from './types';

export { distanceToGeometryKm };

/** A name match on the same road beyond this distance is another bridge of that name. */
export const NAME_MAX_KM = 15;
/** A melding without a road number that names the bridge must lie at least this close. */
export const NO_ROAD_NAME_MAX_KM = 5;

/** What the selection needs to know about a bridge (registry entry or manifest row). */
export interface BridgeRef {
  slug: string;
  name: string;
  road?: string | null;
  lon: number;
  lat: number;
}

export interface BridgeProfile {
  slug: string;
  name: string;
  /** Road number the bridge carries ("A27"); null for a bridge without one. */
  road: string | null;
  point: [number, number];
  radiusKm: number;
  /** Other names, as written (for "Ook bekend als" and the search box). */
  aliases: readonly string[];
  /** Normalised names a melding text is matched against. */
  terms: readonly string[];
}

/** "Merwedebrug" from "Merwedebrug bij Gorinchem", "Maasbrug" from "Maasbrug (A2)". */
export function coreBridgeName(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+bij\s+.*$/i, '')
    .replace(/,.*$/, '')
    .trim();
}

/** A core name that says "bridge" or "tunnel" and is long enough to mean one ("De Mark" is neither). */
function usableCore(core: string): boolean {
  return core.length >= 6 && /brug|tunnel/i.test(core);
}

export function bridgeProfile(b: BridgeRef, extras: Readonly<Record<string, BridgeExtra>> = BRIDGE_EXTRAS): BridgeProfile {
  const extra = extras[b.slug] ?? {};
  const aliases = extra.aliases ?? [];
  const core = coreBridgeName(b.name);
  const names = [b.name, ...(usableCore(core) ? [core] : []), ...aliases];
  const terms = Array.from(new Set(names.map((n) => normalizeText(n).replace(/\s+/g, ' ')).filter((t) => t.length >= 4)));
  return {
    slug: b.slug,
    name: b.name,
    road: b.road && b.road.trim() !== '' ? b.road.trim() : null,
    point: [b.lon, b.lat],
    radiusKm: typeof extra.radiusKm === 'number' && extra.radiusKm > 0 ? extra.radiusKm : DEFAULT_BRIDGE_RADIUS_KM,
    aliases,
    terms,
  };
}

/** True for a bridge with curated names or radius (data/bridge-aliases.ts). */
export function hasBridgeExtra(slug: string, extras: Readonly<Record<string, BridgeExtra>> = BRIDGE_EXTRAS): boolean {
  return Object.prototype.hasOwnProperty.call(extras, slug);
}

/* ----------------------------------- text ---------------------------------- */

/** The texts of a melding that can name a bridge: title, description, from and to. */
function itemText(item: ForecastItem): string {
  return joinTexts([item.f.properties.title, ...detailTexts(item)]);
}

function detailTexts(item: ForecastItem): (string | undefined)[] {
  const d = item.d ?? null;
  return [d?.desc, d?.from, d?.to];
}

function joinTexts(texts: readonly (string | undefined)[]): string {
  return normalizeText(texts.filter(Boolean).join(' \n ')).replace(/\s+/g, ' ');
}

/**
 * "A10, Amsterdam", "Weg bij de A10, Amsterdam": the title of a local report next to a numbered
 * road, made by the pipeline from the name the geocoder gives that spot (pipeline/src/title.js).
 */
function isGeocodedRoadTitle(title: string): boolean {
  return isRoadNumberName((title.split(',')[0] ?? '').replace(/^weg bij de /i, ''));
}

/** The title, unless the geocoder's road number made it. */
function ownTitle(item: ForecastItem): string | undefined {
  const { title } = item.f.properties;
  return isGeocodedRoadTitle(title) ? undefined : title;
}

/** An opening, an incident and a queue are on the road itself, whoever reports them. */
const ON_THE_ROAD: ReadonlySet<Category> = new Set<Category>(['brug', 'incident', 'file']);

/** Only Rijkswaterstaat or a province closes a motorway (pipeline/src/roads.js). */
const MOTORWAY_PUBLISHER_RE = /^(?:rijkswaterstaat|provincie)\b/i;

/** A report about a street of the gemeente near a bridge in a motorway: it cannot close that. */
function isBesideMotorway(item: ForecastItem, profile: BridgeProfile): boolean {
  const { cat, src } = item.f.properties;
  return /^A\d/i.test(profile.road ?? '') && !ON_THE_ROAD.has(cat) && !MOTORWAY_PUBLISHER_RE.test(src);
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "via de Velsertunnel", "omgeleid via Velsertunnel": the bridge or tunnel as the way round, which
 * says it is open, not closed. On 2026-11-30 a closed lock road in IJmuiden, 3.4 km from the
 * Velsertunnel, ended its text with "Via pont Velsen / Via Velsertunnel" and made the tunnel's
 * page say "Dicht tot 2031".
 */
const DETOUR_BEFORE = /(^|[^a-z0-9])via (de |het )?$/;
/** "omgeleid via de ring a10/coentunnel": the way round has more than one part, in one clause. */
const DETOUR_LIST_BEFORE = /(^|[^a-z0-9])via [^.,;:!?()]+$/;
const SHUT_AFTER = /^[^.,;:!?()]*\b(dicht|afgesloten|gesloten|gestremd|afgezet|afsluiting)\b/;
const CLAUSE_CHARS = 60;

function isWayRound(before: string, after: string): boolean {
  return DETOUR_BEFORE.test(before) || (DETOUR_LIST_BEFORE.test(before) && !SHUT_AFTER.test(after));
}

/**
 * True when the text names one of the terms; a term must start at a word ("merwedebruggen"
 * counts). A mention as the way round ("via …") does not count; another one in the same text does.
 */
export function textNamesBridge(text: string, terms: readonly string[]): boolean {
  const hay = normalizeText(text).replace(/\s+/g, ' ');
  return terms.some((t) => {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRe(t)}`, 'g');
    for (let m = re.exec(hay); m !== null; m = re.exec(hay)) {
      const start = m.index + (m[1] ?? '').length;
      const end = start + t.length;
      if (!isWayRound(hay.slice(Math.max(0, start - CLAUSE_CHARS), start), hay.slice(end, end + CLAUSE_CHARS))) return true;
    }
    return false;
  });
}

/** True when the text names the road number as a word ("A10, Amsterdam", "afrit A 27"). */
export function textNamesRoad(text: string, road: string | null): boolean {
  const key = roadKey(road);
  if (!key) return false;
  const letter = key.charAt(0).toLowerCase();
  const num = key.slice(1);
  return new RegExp(`(^|[^a-z0-9])${letter}\\s?0*${num}([^0-9]|$)`).test(normalizeText(text));
}

/* --------------------------------- selection -------------------------------- */

/** Why an item counts for the bridge: near it on its road, or naming it; null when it does not. */
export type BridgeMatch = 'afstand' | 'naam' | null;

export function bridgeMatch(item: ForecastItem, profile: BridgeProfile): BridgeMatch {
  const p = item.f.properties;
  // A bridge opening closes the bridge, never a tunnel: the Botlekbrug opens 80 m from the
  // Botlektunnel on the same A15 (2026-11-30), while traffic in the tunnel goes on.
  if (p.cat === 'brug' && crossingKind({ name: profile.name }) === 'tunnel') return null;
  const road = typeof p.road === 'string' && p.road.trim() !== '' ? p.road : null;
  if (road && (!profile.road || !matchesRoad(road, profile.road))) return null;
  const km = distanceToGeometryKm(item.f.geometry, profile.point);
  if (road) {
    if (km <= profile.radiusKm) return 'afstand';
    // Without a location the distance is unknown: a name on the same road is then enough.
    return textNamesBridge(itemText(item), profile.terms) && (km <= NAME_MAX_KM || !Number.isFinite(km)) ? 'naam' : null;
  }
  return km <= NO_ROAD_NAME_MAX_KM ? localMatch(item, profile, km) : null;
}

/**
 * A report without a road number, near the bridge. Beside a motorway only one that names the bridge
 * in its own words counts: from and to are the nearest VILD names, which the pipeline adds, and a
 * road number in its text is the slip road or the way round.
 */
function localMatch(item: ForecastItem, profile: BridgeProfile, km: number): BridgeMatch {
  if (isBesideMotorway(item, profile)) {
    return textNamesBridge(joinTexts([ownTitle(item), item.d?.desc]), profile.terms) ? 'naam' : null;
  }
  if (textNamesBridge(itemText(item), profile.terms)) return 'naam';
  const title = ON_THE_ROAD.has(item.f.properties.cat) ? item.f.properties.title : ownTitle(item);
  return km <= profile.radiusKm && textNamesRoad(joinTexts([title, ...detailTexts(item)]), profile.road) ? 'afstand' : null;
}

/**
 * The items that count for the bridge, in input order, each id once. One whose own words close the
 * bridge itself counts as a closure here, one about its cycle path not (data/crossing-closure.ts).
 */
export function selectBridgeItems<T extends ForecastItem>(items: readonly T[], profile: BridgeProfile): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const id = it.f.properties.id;
    if (seen.has(id) || bridgeMatch(it, profile) === null) continue;
    seen.add(id);
    out.push(asOnCrossing(it, profile));
  }
  return out;
}

/** What the reader calls it after the headline named it: "de brug", "de tunnel", "de sluis". */
function crossingNoun(name: string): string {
  if (crossingKind({ name }) === 'tunnel') return 'tunnel';
  const core = coreBridgeName(name);
  return /sluis$/i.test(core) && !/^brug\b/i.test(core) ? 'sluis' : 'brug';
}

/**
 * The answer subject of a bridge page: its road, and the crossing itself, so the headline reads
 * "Merwedebrug dicht" or "A27 dicht vlak bij de brug" (data/closed-ways.ts).
 */
export function bridgeSubject(profile: BridgeProfile): AnswerSubject {
  const core = coreBridgeName(profile.name);
  const noun = crossingNoun(profile.name);
  return {
    kind: 'road',
    name: profile.road ?? profile.name,
    crossing: {
      // "Brug over de Schipbeek" is what it is over: the question above the headline names it.
      name: /^brug over\b/i.test(core) ? 'Brug' : core,
      on: `${noun === 'tunnel' ? 'in' : 'op'} de ${noun}`,
      beside: `vlak bij de ${noun}`,
      spotOf: perObject((item: ForecastItem) => crossingSpot(item, profile)),
      isPart: perObject(hasOtherWayThrough),
      pathOf: perObject(closedPathName),
    },
  };
}

/**
 * The bridge with its article for a question: "de Merwedebrug bij Gorinchem", "de brug over de
 * Dintel", but "De Mark" (the name already has one).
 */
export function bridgeWithArticle(name: string): string {
  if (/^(de|het)\s/i.test(name)) return name;
  if (/^sluiscomplex\s/i.test(name)) return `het ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
  if (/^(brug|tunnel)\s/i.test(name)) return `de ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
  return `de ${name}`;
}

/** "1,2 km" as the page says it. */
export function radiusLabel(km: number): string {
  return `${String(Math.round(km * 10) / 10).replace('.', ',')} km`;
}
