/**
 * What a row of a road, place, bridge or street page says when it opens in place: since when and
 * until when, at what hours, which detour, for whom, which way, what the work is and who reported
 * it. These are the questions people ask Google after "is die weg dicht?" (research of 24 Dec 2026);
 * until then a row only led to the map. Only facts the wegbeheerder gave, each on its own line and
 * left out when there is nothing to say; free text only through data/safe-text.ts. Pure, no DOM.
 */
import { detourRoute } from '../data/detour';
import { featureFromIndexItem } from '../data/entity';
import { closedBothWays, itemVerdict, periodsOf, type ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import { dailyWord, summarizePeriods, type Period } from '../data/periods';
import { safeDetour, safeSummary } from '../data/safe-text';
import { MS, itemInterval } from '../data/time';
import { OPEN_END_PHRASE, clockLabel, closedStretches, closureLabel, dayLabel, dayRangeLabel, dayTimeLabel, edgeOf, endLabel, heldStretches, knownEdges, stretchLabel } from '../data/time-phrase';
import { PASSING_CATEGORIES, type Category, type ItemDetail } from '../data/types';
import { isOutsideHours, roadLeftParts, type Verdict, type VehicleMode } from '../data/verdict';
import { lighterReason, publisherWords } from './check-notes';
import { delayLabel, esc, fmtDayTimeYear, sourceLabel, subLabel, vehiclesLabel } from './format';

export interface RowFactsInput {
  row: IndexItem;
  detail: ItemDetail | null | undefined;
  /** The verdict the row's pill shows. */
  verdict: Verdict;
  mode: VehicleMode;
  now: number;
  /** The "when" of a folded series ("ma 28 sep – do 1 okt, 4 nachten · 20:00–05:00"). */
  whenText?: string;
  /** One of the meldingen of a folded street is for both directions. */
  isBothWaysInPart?: boolean;
}

export interface RowFact {
  label: string;
  /** Escaped; several blocks of time are split by `<br>`. */
  html: string;
}

export interface RowLinks {
  /** This melding on the big map. */
  mapHref: string;
  /** The page of its street, when the build made one. */
  street?: { name: string; href: string };
}

/** Blocks of time listed one by one before "en nog N keer". */
const MAX_BLOCKS = 3;
/** Two moments this close are the same one (the pipeline cuts at whole minutes). */
const SAME_MS = MS.minute;
/** How far ahead the closed stretches are looked up when a melding has no end. */
const OPEN_END_AHEAD_MS = 400 * MS.day;

function isClosed(verdict: Verdict): boolean {
  return verdict.level === 'dicht' || verdict.level === 'rijbaan';
}

function capitalized(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "sinds do 10 dec 07:00, tot do 24 dec 16:00"; to come "do 14 jan 09:00–16:00" or "vanaf …, einde niet opgegeven". */
function whenFact({ row, now, whenText }: RowFactsInput): string {
  if (whenText) return whenText;
  const { start, end } = itemInterval(row);
  if (start > now && Number.isFinite(end)) return stretchLabel({ start, end }, now, Number.POSITIVE_INFINITY);
  const from = start <= now ? `sinds ${fmtDayTimeYear(start, now)}` : `vanaf ${dayTimeLabel(start)}`;
  return `${from}, ${Number.isFinite(end) ? endLabel(end) : OPEN_END_PHRASE}`;
}

/** Whether a single block says no more than the start and end of the melding itself. */
function isWholeMelding(blocks: readonly Period[], row: IndexItem): boolean {
  const { start, end } = itemInterval(row);
  const only = blocks.length === 1 ? blocks[0] : undefined;
  if (!only) return false;
  const sameEnd = only.end === end || Math.abs(only.end - end) <= SAME_MS;
  return Math.abs(only.start - start) <= SAME_MS && sameEnd;
}

/** "vanaf vr 22 jan nog niet bekend": where the published hours stop before the measure does. */
function unknownFrom(edge: number): string {
  return clockLabel(edge) === '00:00' ? `vanaf ${dayLabel(edge)} nog niet bekend` : `na ${dayTimeLabel(edge)} nog niet bekend`;
}

/** The pattern goes on for as long as the melding does: no other block would fit before or after it. */
function fillsSpan(blocks: readonly Period[], span: Period): boolean {
  const [first] = blocks;
  const last = blocks[blocks.length - 1];
  if (!first || !last) return true;
  const step = Math.max(...blocks.slice(1).map((b, i) => b.start - (blocks[i] as Period).start));
  return first.start - span.start < step && span.end - last.end < step;
}

/**
 * "ma–wo 22:00–05:00", "elke nacht …", or the blocks by date with "en nog N keer" after the third,
 * in the words of the row itself. A pattern that fills a part of the works has its dates: "ma–vr
 * 07:00–17:00" stood under works of seven weeks that shut the street in the first (2 January 2027).
 */
function blockLines({ blocks, edges, span, isUnclearAfter }: Hours, now: number): string[] {
  const pairs = blocks.map((b): [string, string] => [new Date(b.start).toISOString(), Number.isFinite(b.end) ? new Date(b.end).toISOString() : '']);
  const summary = summarizePeriods(pairs, now, MAX_BLOCKS);
  const tail = edges.map(unknownFrom);
  if (summary.kind === 'none') return [];
  if (summary.kind === 'pattern') {
    const hours = `${summary.days === 'dagelijks' ? dailyWord(summary.from, summary.to) : summary.days} ${summary.from}–${summary.to}`;
    if (fillsSpan(blocks, span)) return [hours, ...tail];
    const last = blocks[blocks.length - 1]?.start ?? summary.first;
    return [`${dayRangeLabel(summary.first, last)}, ${hours}`, ...(isUnclearAfter ? ['daarna gevolgen onduidelijk'] : []), ...tail];
  }
  const lines = summary.items.map((b) => closureLabel(b, now, edges));
  if (summary.more > 0) return [...lines, `en nog ${edges.length > 0 ? 'minstens ' : ''}${summary.more} keer`, ...tail];
  // "minstens t/m do 21 jan" has said it already.
  return summary.items.some((b) => edgeOf(b, edges) !== undefined) ? lines : [...lines, ...tail];
}

interface Hours {
  /** When the road is shut; else when the measure hinders, or applies at all. */
  isClosure: boolean;
  blocks: readonly Period[];
  /** Where the published hours stop, when that is before the end (data/time-phrase.ts `knownEdges`). */
  edges: readonly number[];
  /** The melding from now on, as far as its hours are known. */
  span: Period;
  /** After the last block its effect is not known: no word of that reads as open. */
  isUnclearAfter: boolean;
}

/** The hours the row is about, from now on; null when they say no more than its start and end. */
function hoursOf({ row, detail, mode, now, whenText }: RowFactsInput): Hours | null {
  if (whenText) return null;
  const item: ForecastItem = { f: featureFromIndexItem(row), d: detail ?? null };
  const { start, end } = itemInterval(row);
  const from = Math.max(now, start);
  const to = Number.isFinite(end) ? end : from + OPEN_END_AHEAD_MS;
  const closed = closedStretches(item, mode, from, to);
  const hindered = closed.length === 0 && itemVerdict(item, mode, undefined, { from, to }).level === 'hinder' ? heldStretches(item, mode, from, to) : [];
  const blocks = [closed, hindered, periodsOf(item).filter((p) => p.end > now)].find((list) => list.length > 0) ?? [];
  if (blocks.length === 0 || isWholeMelding(blocks, row)) return null;
  const edges = knownEdges([item], mode);
  const span = { start: from, end: Math.min(end, ...edges) };
  const lastEnd = Math.max(...blocks.map((b) => b.end));
  const isUnclearAfter = lastEnd < span.end && itemVerdict(item, mode, undefined, { from: lastEnd, to: Math.min(to, span.end) - 1 }).level === 'onbekend';
  return { isClosure: closed.length > 0, blocks, edges, span, isUnclearAfter };
}

function hoursFact({ now }: RowFactsInput, hours: Hours): RowFact {
  return { label: hours.isClosure ? 'Dicht' : 'Tijden', html: blockLines(hours, now).map(esc).join('<br>') };
}

/**
 * "Wanneer", unless the hours under it begin later: then this line is about the works, and "sinds
 * ma 23 nov" over "Dicht: ma 4 jan" would read as shut since November.
 */
function whenLabelOf({ row, now }: RowFactsInput, hours: Hours | null): string {
  const first = hours?.blocks[0];
  if (!first || first.start - Math.max(now, itemInterval(row).start) <= SAME_MS) return 'Wanneer';
  return row.cat === 'evenement' ? 'Evenement' : 'Werk';
}

/** "Verkeer wordt omgeleid", "u kunt omrijden via …": a detour the detour field does not hold. */
const DETOUR_WORD_RE = /omleid|omgeleid|omrijd/i;

/**
 * The detour in the words of the wegbeheerder. A closure without any detour says so: "wat is de
 * omleiding?" is the question asked most, and silence reads as something we left out. Not when the
 * title or the text speaks of one: that text may hold a name, so it is not quoted either.
 */
function detourFact({ row, detail, verdict }: RowFactsInput): string | null {
  const words = safeDetour(detail?.detour);
  if (words) return words;
  const isMentioned = [row.title, detail?.gevolg, detail?.desc].some((text) => DETOUR_WORD_RE.test(text ?? ''));
  const none = !detail?.detour && !detourRoute(detail) && !isMentioned;
  // No one publishes a detour for what is gone within the hour.
  return none && isClosed(verdict) && !PASSING_CATEGORIES.has(row.cat) ? 'niet opgegeven' : null;
}

/**
 * For whom it is, when the wegbeheerder filled that in. Who is left off a list with cars is "niet
 * genoemd": nobody said they can pass. Only the list of the melding: without one a measure holds
 * for everyone, and the list in the detail is that of the cycle path shut beside the road.
 */
function vehiclesFact({ row }: RowFactsInput): string | null {
  const veh = row.veh ?? [];
  const label = vehiclesLabel([...veh]);
  if (!label || !veh.includes('car')) return label;
  const unnamed = [...(veh.includes('lorry') ? [] : ['vrachtverkeer']), ...(veh.includes('bicycle') ? [] : ['fietsers'])];
  return unnamed.length > 0 ? `${label} (${unnamed.join(' en ')} niet genoemd)` : label;
}

/** What is left of a road you can pass, or why a measure that runs gives no hindrance now. */
function hinderFact({ row, verdict }: RowFactsInput): string | null {
  if (isOutsideHours(verdict)) return 'geen, want buiten werktijden';
  // A queue already is its length and delay, in the row itself.
  return verdict.level === 'hinder' && row.cat !== 'file' ? roadLeftParts(row).join(', ') : null;
}

/** Which way it holds. Melvin's "één richting" without a side is said as that; no side is guessed. */
function directionFact({ detail, verdict, isBothWaysInPart }: RowFactsInput): string | null {
  if (closedBothWays(detail)) return 'beide richtingen';
  if (detail?.to) return detail.to;
  if (verdict.level !== 'dicht' || detail?.gevolg !== 'Weg dicht in een richting') return null;
  return isBothWaysInPart ? 'beide richtingen' : 'gemeld als dicht in één richting; welke kant is niet opgegeven';
}

/** Their sub type says what is going on ("brug open"); that of works only repeats the effect. */
const TELLING_SUBS: ReadonlySet<Category> = new Set(['evenement', 'incident', 'brug', 'overig']);

const lettersOf = (s: string): string => s.toLowerCase().replace(/[^\p{L}\d]/gu, '');

/** What they are doing: the wegbeheerder's own words when they are safe to print and not quoted already, else the kind. */
function workFact({ row, detail }: RowFactsInput, quoted: string | null): string | null {
  const summary = safeSummary(detail?.desc);
  if (summary && !lettersOf(quoted ?? '').includes(lettersOf(summary))) return summary;
  const kind = subLabel(detail?.works) ?? (TELLING_SUBS.has(row.cat) ? subLabel(row.sub) : null);
  return kind ? capitalized(kind) : null;
}

/** The estimate of the wegbeheerder; "nauwelijks" under "Weg dicht" would contradict it. */
function delayFact({ row, detail, verdict }: RowFactsInput): string | null {
  if (row.cat === 'file' && detail?.delaySec) return null;
  if (detail?.delay === 'negligible' && !detail.delaySec) return isClosed(verdict) ? null : 'nauwelijks';
  const label = delayLabel(detail?.delay, detail?.delaySec);
  return label ? `${label} verwacht` : null;
}

/** The facts of an opened row, most asked first. */
export function rowFacts(input: RowFactsInput): RowFact[] {
  const line = (label: string, text: string | null | undefined): RowFact[] => (text ? [{ label, html: esc(text) }] : []);
  const hours = hoursOf(input);
  const notice = lighterReason(input.detail?.chk) ?? publisherWords(input.detail?.chk);
  return [
    ...line(whenLabelOf(input, hours), whenFact(input)),
    ...(hours ? [hoursFact(input, hours)] : []),
    ...line('Hinder', hinderFact(input)),
    ...line('Let op', notice),
    ...line('Omleiding', detourFact(input)),
    ...line('Geldt voor', vehiclesFact(input)),
    ...line('Richting', directionFact(input)),
    ...line('Wat', workFact(input, notice)),
    ...line('Vertraging', delayFact(input)),
    ...line('Gemeld door', sourceLabel(input.detail?.src)),
  ];
}

/** The opened part of a row: the facts, under them the ways on, then `tail` (a group's members). */
export function rowFactsHtml(input: RowFactsInput, links: RowLinks, tail = ''): string {
  const facts = rowFacts(input)
    .map((f) => `<div><dt>${esc(f.label)}</dt><dd>${f.html}</dd></div>`)
    .join('');
  const route = detourRoute(input.detail);
  const ways = [
    ...(route ? [`<a class="btn btn--secondary" href="${esc(route.href)}" rel="nofollow noopener noreferrer" target="_blank">${esc(route.label)}</a>`] : []),
    `<a class="item-row__link" href="${esc(links.mapHref)}">Op de kaart</a>`,
    ...(links.street ? [`<a class="item-row__link" href="${esc(links.street.href)}">${esc(links.street.name)}</a>`] : []),
  ];
  return `<div class="item-row__more"><dl class="item-facts">${facts}</dl><p class="item-row__links">${ways.join(' ')}</p>${tail}</div>`;
}
