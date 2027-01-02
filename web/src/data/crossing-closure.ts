/**
 * "Is de Merwedebrug dicht?": whether a closure on the page of a bridge or tunnel is on it, or on
 * the road beside it. The page takes everything within its radius (data/bridge-select.ts), because
 * work just before the bridge stops you as well; but on 24 Dec 2026 the page of the Buitenrustbrug
 * said "Dicht bij Haarlem", and that of the Wantijbrug "Dicht op 3 plekken".
 *
 * And what a melding says about the crossing in its own words. In October 2026 "De Botlekbrug
 * richting Rotterdam is gestremd voor alle verkeer" stood under "Doorrijden mogelijk": true for the
 * A15, which goes on through the tunnel, and false for the page of the bridge.
 *
 * Pure; unit-tested in web/test/crossing-closure.test.mjs.
 */
import { DEFAULT_BRIDGE_RADIUS_KM } from './bridge-aliases';
import type { BridgeProfile } from './bridge-select';
import { crossingKind } from './crossing';
import { distanceToGeometryKm, runsPast } from './crossing-geometry';
import { normalizeText } from './filter';
import type { ForecastItem } from './forecast';
import { MS, toMs } from './time';
import type { Impact } from './types';
import { arrowSection, itemSection } from './way-name';
import { withImpact } from './with-impact';

/** On (or in) the crossing, beside it, or null: further on, or without a location. */
export type CrossingSpot = 'op' | 'bij' | null;

/** What the answer of data/answer.ts needs to know on the page of a bridge or tunnel. */
export interface CrossingSubject {
  /** What is shut: "Merwedebrug", "Coentunnel"; "Brug" for "Brug over de Schipbeek". */
  name: string;
  /** "op de brug", "in de tunnel". */
  on: string;
  /** "vlak bij de brug", "vlak bij de tunnel". */
  beside: string;
  spotOf: (item: ForecastItem) => CrossingSpot;
  /** One tube or side of it is shut and the traffic goes through the other: "A16 dicht in de tunnel". */
  isPart: (item: ForecastItem) => boolean;
  /** "Fietspad aan de westzijde" when that is what is shut, else null. */
  pathOf: (item: ForecastItem) => string | null;
}

type ClosedLevel = Extract<Impact, 'dicht' | 'rijbaan'>;

/* ----------------------------------- words ----------------------------------- */

const CLOSED_RE = /^(?![a-z0-9])([^,;:]{0,90}?)\b(?:dicht|afgesloten|gesloten|gestremd)\b([^,;:]*)/;
/** The name starts the sentence or follows its verb, so nothing else is what is closed. */
const SUBJECT_BEFORE_RE = /(?:^|[·:(–-]\s*|\b(?:is|zijn|wordt|worden|gaat|gaan|blijft|blijven)\s)(?:de |het )?$/;
/** "De Roertunnel en tunnel Swalmen zijn …": two names before one verb. */
const PAIR_BEFORE_RE = /^(?!.*\b(?:tussen|van|vanaf|bij|op|langs|over|naar|richting)\b)(?:\S+ ){1,3}en (?:de |het )?$/;
/** "Stremming N33 Eelwerderbrug", "Afsluiting van de Zeelandbrug". */
const NOUN_BEFORE_RE = /\b(?:stremming|afsluiting)(?: van)?(?: de| het)?(?: [an]\d+)? $/;
const DENIED_RE = /\b(?:niet|nooit|geen|open|maar|waardoor|omdat|want)\b/;
/** "Merwedebrug fietspad afgesloten", "is voor fietsers en voetgangers afgesloten". */
const FOR_THE_PATH_RE = /\b(?:fiets|voet|wandel)/;
const FOR_CARS_RE = /\b(?:auto|motor|voertuig|verkeer\b)/;
const FOR_OTHERS_RE = /\bvoor (?:de |het |alle )?(?:scheepvaart|doorvaart|fiets|bromfiets|voetgang|vracht|landbouw|langzaam|bussen)/;
const ONE_WAY_RE = /\brichting\b|\bhr[lr]\b|\b(?:li|re)\b|buis\b/;
const BOTH_WAYS_RE = /\bbeide (?:rij)?richtingen\b/;
const CLOCK_RE = /\b\d{1,2}[.:]\d{2}\b/g;
/** Words of one day, night or phase of a longer job. */
const PART_OF_JOB_RE = /\b(?:maan|dins|woens|donder|vrij|zater|zon)dag|\b(?:jan|feb|maart|april|mei|jun|jul|aug|sept|okt|nov|dec)[a-z]*\b|\b\d{1,2}[-/]\d{1,2}\b|nacht|weekend|avond|ochtend|\bfase\b/;

function sentencesOf(text: string): string[] {
  return normalizeText(text)
    .replace(/([.!?])\s+/g, '$1\n')
    .split(/\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s !== '');
}

/** The words between the name and "dicht" are about something else, or deny it. */
function isAboutOther(words: string): boolean {
  return DENIED_RE.test(words) || (FOR_THE_PATH_RE.test(words) && !FOR_CARS_RE.test(words));
}

/** The part of a sentence that says the crossing itself is closed, from its name on; null without one. */
function closingWords(sentence: string, term: string): string | null {
  for (let i = sentence.indexOf(term); i >= 0; i = sentence.indexOf(term, i + 1)) {
    const before = sentence.slice(0, i);
    const after = sentence.slice(i + term.length);
    if (/[a-z0-9]$/.test(before)) continue;
    if (NOUN_BEFORE_RE.test(before)) return after;
    if (!SUBJECT_BEFORE_RE.test(before) && !PAIR_BEFORE_RE.test(before)) continue;
    const m = CLOSED_RE.exec(after);
    if (m && !isAboutOther(m[1] ?? '') && !FOR_OTHERS_RE.test(m[0])) return m[0];
  }
  return null;
}

/**
 * How far a text closes the crossing with one of these names: 'rijbaan' when it names a direction,
 * null when it does not close it. Only a sentence about the crossing itself counts, not one about
 * its cycle path, one of its tubes or a road that ends there, and not a closure of half an hour.
 *
 * @param isLong  the melding lasts for days: a sentence about one day of them says nothing about the rest.
 */
export function saysCrossingShut(text: string, terms: readonly string[], isLong = false): ClosedLevel | null {
  const found = sentencesOf(text)
    .filter((s) => (s.match(CLOCK_RE) ?? []).length < 2 && !(isLong && PART_OF_JOB_RE.test(s)))
    .flatMap((s) => terms.map((t) => closingWords(s, t)))
    .filter((s): s is string => s !== null);
  if (found.length === 0) return null;
  return found.some((s) => BOTH_WAYS_RE.test(s)) || !found.some((s) => ONE_WAY_RE.test(s)) ? 'dicht' : 'rijbaan';
}

const LONG_MS = 3 * MS.day;

function ownWords(item: ForecastItem, profile: BridgeProfile): ClosedLevel | null {
  const { title, start, end } = item.f.properties;
  const isLong = !(toMs(end) - toMs(start) <= LONG_MS);
  return saysCrossingShut([title, item.d?.desc ?? ''].join('\n'), profile.terms, isLong);
}

/** "Afsluiting fietspad Merwedebrug westzijde", "Merwedebrug: fiets- en voetpad afgesloten". */
const PATH_SHUT_RE = /\b(?:afsluit|stremming)\w*(?: van)?(?: het)? (?:(?:fiets|voet)-? ?en )?(?:fiets|voet)pad|\b(?:fiets|voet)pad(?: (?:is|wordt))? (?:dicht|afgesloten|gestremd)\b/;
const MORE_THAN_THE_PATH_RE = /\b(?:rijbaan|rijbanen|rijstro\w+|rijweg|rijrichting\w*|autoverkeer|motorvoertuigen|gemotoriseerd|al(?:le)? (?:het )?verkeer|(?:weg|brug) (?:is|wordt|dicht|afgesloten))\b/;

/**
 * The cycle path of the bridge is shut, not the bridge. Only for a report without a road number: of
 * the road itself the road authority has its own melding.
 */
function isPathClosure(item: ForecastItem): boolean {
  if (item.f.properties.road) return false;
  const text = normalizeText([item.f.properties.title, item.d?.desc ?? ''].join('. '));
  return PATH_SHUT_RE.test(text) && !MORE_THAN_THE_PATH_RE.test(text);
}

const PATH_NAME_RE = /\b((?:fiets|voet)-? ?en )?(fiets|voet)pad\b(?:[^.,;:]*?\b((?:noord|zuid)?(?:oost|west)|noord|zuid)(?:elijke )?(zijde|kant)\b)?/;

/** "Fietspad aan de westzijde", "Fiets- en voetpad": the path that the title says is shut; null for a road. */
export function closedPathName(item: ForecastItem): string | null {
  const m = isPathClosure(item) ? PATH_NAME_RE.exec(normalizeText(item.f.properties.title)) : null;
  if (!m) return null;
  const [, both = '', path = '', side, end] = m;
  const name = `${both.replace(/-? ?en $/, '- en ')}${path}pad`;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}${side ? ` aan de ${side}${end}` : ''}`;
}

/** "De naastgelegen tunnelbuis", "de parallelbaan", "de Zuid-sluis": the part that stays open. */
const PART_SIDE = 'naastgelegen|andere|linker|rechter|oostelijke|westelijke|noordelijke|zuidelijke';
const OPEN_PART = [
  `(?:(?:${PART_SIDE}|[an]\\d+) )?(?:(?:tunnel|oost|west|noord|zuid|binnen|buiten)?-?buis|parallel(?:rij)?baan|hoofdrijbaan)`,
  `(?:${PART_SIDE}|oost|west|noord|zuid)[- ]?(?:rijbaan|weghelft|sluis|zijde|kant)`,
].join('|');
const THROUGH_PART_RE = new RegExp(`\\b(?:via|door|over) (?:de )?(?:${OPEN_PART})\\b`);
const ABOUT_TRAFFIC_RE = /\bverkeer\b|geleid\b/;
const ABOUT_OTHERS_RE = /fiets|voetgang|langzaam|landbouw|scheepvaart/;
/** The carriageway beside the main one, which is not shut. */
const PARALLEL_SHUT_RE = /\bparallel(?:rij)?baan is dicht\b/;

/**
 * The road authority shuts one tube, carriageway or lock and leads the traffic through the other:
 * "Verkeer kan via de naastgelegen tunnelbuis rijden" (the Drechttunnel, October 2026). The road is
 * shut that way, but "Drechttunnel dicht" would not be true.
 */
export function hasOtherWayThrough(item: ForecastItem): boolean {
  const text = [item.f.properties.title, item.d?.desc ?? '', item.d?.detour ?? ''].join('\n');
  return sentencesOf(text).some(
    (s) => PARALLEL_SHUT_RE.test(s) || (THROUGH_PART_RE.test(s) && ABOUT_TRAFFIC_RE.test(s) && !ABOUT_OTHERS_RE.test(s)),
  );
}

/**
 * The melding as the page of the crossing must count it: a copy that is closed when its own words
 * close the crossing, or that is for cyclists when it is about the cycle path; else the melding
 * itself. A closure of the road is never made lighter.
 */
export function asOnCrossing<T extends ForecastItem>(item: T, profile: BridgeProfile): T {
  const { imp } = item.f.properties;
  if (imp === 'dicht' || imp === 'rijbaan') {
    return isPathClosure(item) ? { ...item, f: { ...item.f, properties: { ...item.f.properties, veh: ['bicycle', 'moped'] } } } : item;
  }
  const level = ownWords(item, profile);
  return level === null ? item : withImpact(item, (was) => (was === 'dicht' || was === 'rijbaan' ? was : level));
}

/* ----------------------------------- place ----------------------------------- */

/** A closure this close to the middle of a bridge shuts it, wherever it begins or ends. */
const MIDDLE_KM = 0.02;
/** One that is named after the bridge shuts it when it also reaches it: some begin on the bank. */
const NAMED_KM = 0.04;
/** A bridge is some 50 to 400 m long, and a wide road has carriageways side by side. */
const ON_BRIDGE_KM = 0.12;
/** Most tunnels are 0.5 to 1.5 km with their slopes, and nobody can turn off in them. */
const ON_TUNNEL_KM = 0.4;
/** A closure that runs over a bridge goes on for at least this far on both sides of it. */
const REACH_KM = 0.15;

/** "N99 in beide richtingen dicht op de brug", "De A2 tunnelbuis vanuit Eindhoven is dicht". */
const SAYS_ON_BRIDGE_RE = /\b(?:dicht|afgesloten|gestremd)\b[^.]*\bop de brug\b|\bop de brug\b[^.]*\b(?:dicht|afgesloten|gestremd)\b/;
const SAYS_IN_TUNNEL_RE = /\b(?:tunnelbuis|in de tunnel)\b[^.]*\b(?:dicht|afgesloten|gestremd)\b/;

const isTunnel = (profile: BridgeProfile): boolean => crossingKind({ name: profile.name }) === 'tunnel';

/** How far from its middle one is still on the crossing: a long one has its length in its radius. */
function insideKm(profile: BridgeProfile): number {
  return Math.max(isTunnel(profile) ? ON_TUNNEL_KM : MIDDLE_KM, profile.radiusKm - DEFAULT_BRIDGE_RADIUS_KM);
}

/** The melding names the crossing as its place, or as an end of its stretch. */
function isNamedAfter(item: ForecastItem, profile: BridgeProfile): boolean {
  const arrow = arrowSection(item);
  const places = [arrow?.from, arrow?.to, item.d?.from, item.d?.to, arrow ? undefined : itemSection(item)];
  return places.some((place) => {
    const name = normalizeText(place ?? '').replace(/\s+/g, ' ');
    return profile.terms.some((t) => name.startsWith(t) && !/^[a-z0-9]/.test(name.slice(t.length)));
  });
}

function saysOnIt(item: ForecastItem, profile: BridgeProfile): boolean {
  const text = normalizeText([item.f.properties.title, item.d?.desc ?? ''].join('. '));
  return (isTunnel(profile) ? SAYS_IN_TUNNEL_RE : SAYS_ON_BRIDGE_RE).test(text);
}

/** Where a melding on the page of a crossing is. */
export function crossingSpot(item: ForecastItem, profile: BridgeProfile): CrossingSpot {
  const { geometry, properties } = item.f;
  const km = distanceToGeometryKm(geometry, profile.point);
  const isInRadius = km <= profile.radiusKm;
  // The path of the bridge is not the bridge: the signed way round can go over the same one.
  if (isPathClosure(item)) return isInRadius ? 'bij' : null;
  if (ownWords(item, profile) !== null) return 'op';
  if (!isInRadius) return null;
  // The part that opens can lie far from the middle: 600 m on the Haringvlietbrug. Its title is the
  // name of the bridge, in the words of the same register as the page (pipeline/src/bridge-road.js).
  if (properties.cat === 'brug' && isNamedAfter(item, profile)) return 'op';
  const isNear = km <= Math.max(ON_BRIDGE_KM, insideKm(profile));
  // Without a road number it is a street of the town: over the bridge, or under it.
  if (!properties.road) return isNear && isNamedAfter(item, profile) ? 'op' : 'bij';
  if (km <= insideKm(profile) || saysOnIt(item, profile)) return 'op';
  const isNamed = km <= NAMED_KM && isNamedAfter(item, profile);
  return isNamed || (isNear && runsPast(geometry, profile.point, REACH_KM)) ? 'op' : 'bij';
}
