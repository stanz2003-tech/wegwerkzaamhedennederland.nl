/**
 * "Motorways this weekend" at the top of /this-weekend/, /tonight/ and /today/: one line per
 * motorway with a closure in the window, with its worst verdict, where and when — so a reader who
 * wants to know about the M25 does not have to scroll past the streets of Swanley.
 *
 * Pure: the lines come from the same rows and the same verdict the list pills show. Only roads
 * with a "Road closed" or "Closed in one direction" row get a line; without any, the block is
 * left out rather than claiming that the motorways are open.
 */
import { roadKey } from '../data/entity';
import type { IndexItem } from '../data/index';
import { parseRoadNumber, roadSlug, roadTypeOf } from '../data/road-number';
import { MAP_PARAMS, roadPath } from '../data/routes';
import { localDateKey, toMs } from '../data/time';
import { VERDICT_META, VERDICT_SEVERITY, type VerdictLevel } from '../data/verdict';
import { endDayLabel, isLondonMidnight } from '../data/words';
import { roadBadge } from './badge';
import { esc, fmtDay, fmtDayTime, fmtPeriodMs } from './format';
import { renderVerdictPill } from './verdict-pill';

export interface MotorwayLine {
  road: string;
  level: Extract<VerdictLevel, 'dicht' | 'rijbaan'>;
  /** "near Dartford", or '' when the row names no place. */
  place: string;
  /** "Sat 3 Oct 22:00 to Sun 4 Oct 10:00" / "all weekend" / "until Sun 4 Oct 18:00". */
  when: string;
  /** More closed rows on this road in the window than the one named. */
  more: boolean;
  /** The road page opened on the day the named row starts in the window, today at the earliest (`?day=`). */
  href: string;
}

/** A motorway, A(M) stretches included: by road number first, then by the row's road type. */
function isMotorway(it: Pick<IndexItem, 'road' | 'roadType'>): boolean {
  const number = parseRoadNumber(it.road);
  if (number) return roadTypeOf(number) === 'M';
  return it.roadType === 'M';
}

/** "until Sun 4 Oct 18:00", "until the end of Sun 4 Oct" for an end at midnight. */
function untilWords(end: number): string {
  return isLondonMidnight(end) ? `until the end of ${endDayLabel(end)}` : `until ${fmtDayTime(end)}`;
}

/** "from Sat 3 Oct 22:00", "from Sat 3 Oct" for a start at midnight. */
function fromWords(start: number): string {
  return `from ${isLondonMidnight(start) ? fmtDay(start) : fmtDayTime(start)}`;
}

/**
 * When a row applies inside [from, to], clipped to the window. `whole` names the whole window
 * ("all weekend"). Recurring work gets "at certain times": the index has no periods.
 */
export function whenInWindow(it: Pick<IndexItem, 'start' | 'end' | 'per'>, from: number, to: number, whole: string): string {
  const s = toMs(it.start);
  const endMs = toMs(it.end);
  const e = Number.isNaN(endMs) ? Number.POSITIVE_INFINITY : endMs;
  let text: string;
  if (s <= from && e >= to) text = whole;
  else if (s <= from) text = untilWords(e);
  else if (e >= to) text = fromWords(s);
  else text = fmtPeriodMs(s, e);
  return it.per ? `${text}, at certain times` : text;
}

/** Sort key of a road number: M before A(M), then the number. */
function roadNumberOrder(a: string, b: string): number {
  const num = (r: string): number => Number.parseInt(r.slice(1), 10) || 0;
  return num(a) - num(b) || a.localeCompare(b);
}

function byLevelThenNumber(a: { road: string; level: string }, b: { road: string; level: string }): number {
  if (a.level !== b.level) return a.level === 'dicht' ? -1 : 1;
  return roadNumberOrder(a.road, b.road);
}

/** "near Dartford" for a town; an area (county or district) is something a road runs in: "in Kent". */
function placeWords(it: Pick<IndexItem, 'woonplaats' | 'gemeente'>): string {
  if (it.woonplaats) return `near ${it.woonplaats}`;
  return it.gemeente ? `in ${it.gemeente}` : '';
}

/** One line per motorway with a closure, "Road closed" first, then by road number. */
export function motorwayLines(
  items: readonly IndexItem[],
  levelOf: (it: IndexItem) => VerdictLevel,
  window: { from: number; to: number },
  whole: string,
  /** The road page's strip starts today: a closure that began on Friday opens on today. */
  now: number = window.from,
): MotorwayLine[] {
  const byRoad = new Map<string, { level: MotorwayLine['level']; rows: IndexItem[] }>();
  for (const it of items) {
    const level = levelOf(it);
    if (level !== 'dicht' && level !== 'rijbaan') continue;
    if (!isMotorway(it)) continue;
    const road = roadKey(it.road);
    if (!road) continue;
    const entry = byRoad.get(road);
    if (!entry) byRoad.set(road, { level, rows: [it] });
    else {
      entry.rows.push(it);
      if (VERDICT_SEVERITY.indexOf(level) < VERDICT_SEVERITY.indexOf(entry.level)) entry.level = level;
    }
  }
  const lines: MotorwayLine[] = [];
  for (const [road, { level, rows }] of byRoad) {
    // The row named is the first of the worst level to start: the one the reader meets first.
    const lead = rows.filter((it) => levelOf(it) === level).sort((a, b) => toMs(a.start) - toMs(b.start))[0] as IndexItem;
    const day = localDateKey(Math.max(window.from, now, toMs(lead.start)));
    lines.push({
      road,
      level,
      place: placeWords(lead),
      when: whenInWindow(lead, window.from, window.to, whole),
      more: rows.length > 1,
      href: `${roadPath(roadSlug(road))}?${MAP_PARAMS.day}=${day}`,
    });
  }
  return lines.sort(byLevelThenNumber);
}

/** Most roads one sentence names per level; the others become "and 3 others". */
const SENTENCE_ROADS = 10;

function namesList(roads: readonly string[]): string {
  const shown = roads.slice(0, SENTENCE_ROADS);
  const rest = roads.length - shown.length;
  const parts = rest > 0 ? [...shown, `${rest} ${rest === 1 ? 'other' : 'others'}`] : shown;
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "This weekend a stretch of the M25 is fully closed." / "… 3 motorways have a fully closed stretch: …". */
function closedSentence(roads: readonly string[], when: string): string {
  if (roads.length === 1) return `${capitalise(when)} a stretch of the ${roads[0]} is fully closed.`;
  return `${capitalise(when)} ${roads.length} motorways have a fully closed stretch: ${namesList(roads)}.`;
}

/** "The M1 is closed in one direction." / "2 other motorways are closed in one direction: …". */
function oneWaySentence(roads: readonly string[], when: string, afterClosed: boolean): string {
  const lead = afterClosed ? '' : `${capitalise(when)} `;
  if (roads.length === 1) return `${lead}${afterClosed ? 'The' : 'the'} ${roads[0]} is closed in one direction.`;
  const other = afterClosed ? 'other ' : '';
  return `${lead}${roads.length} ${other}motorways are closed in one direction: ${namesList(roads)}.`;
}

/**
 * The motorway block in one sentence, for the top of the window pages and the words a searcher
 * recognises: "This weekend 3 motorways have a fully closed stretch: M1, M4 and M25. 2 other
 * motorways are closed in one direction: M20 and M40." `when` is "this weekend", "tonight" or
 * "today". From the same lines as the block, so the two never disagree; '' when the block is
 * left out.
 */
export function motorwaySentence(lines: readonly MotorwayLine[], when: string): string {
  const closed = lines.filter((l) => l.level === 'dicht').map((l) => l.road);
  const oneWay = lines.filter((l) => l.level === 'rijbaan').map((l) => l.road);
  const sentences: string[] = [];
  if (closed.length > 0) sentences.push(closedSentence(closed, when));
  if (oneWay.length > 0) sentences.push(oneWaySentence(oneWay, when, closed.length > 0));
  return sentences.join(' ');
}

/** The block above the list; '' when no motorway has a closure. */
export function renderMotorwayBlock(title: string, lines: readonly MotorwayLine[]): string {
  if (lines.length === 0) return '';
  const rows = lines
    .map((l) => {
      const facts = [l.place, l.when, l.more ? 'and in more places' : ''].filter((x) => x !== '').join(' · ');
      const pill = renderVerdictPill({ level: l.level, label: VERDICT_META[l.level].label }, { size: 'sm' });
      return `<li><a class="motorways__row" href="${esc(l.href)}">${roadBadge(l.road, 'M', { size: 'sm' })}<span class="motorways__text">${pill}<span class="motorways__facts">${esc(facts)}</span></span><span class="item__chevron" aria-hidden="true"></span></a></li>`;
    })
    .join('');
  return `<section class="motorways" aria-labelledby="motorways-title">
      <h2 class="entity-list__group-title" id="motorways-title">${esc(title)}</h2>
      <ul class="motorways__list">${rows}</ul>
    </section>`;
}
