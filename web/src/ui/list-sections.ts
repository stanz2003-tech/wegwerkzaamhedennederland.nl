/**
 * The content of the data-driven list pages (/afsluitingen/, /files/, /vandaag/, /dit-weekend/)
 * for a set of index rows: the summary line, the sections and the motorway block. Shared by the
 * page script (pages/list.ts) and the build, which writes the first rows into the HTML
 * (scripts/lib/snapshot.mjs). Pure, no DOM.
 */
import { compareImpact, compareStart } from '../data/entity';
import { groupByWindow } from '../data/filter';
import { LIVE_CATEGORIES, liveAppliesAt } from '../data/forecast';
import type { IndexItem } from '../data/index';
import { MEDIUM_RUN_MS, timeWindowBounds, toMs } from '../data/time';
import type { VerdictLevel } from '../data/verdict';
import { rowVerdict, type EntitySection } from './entity-list';
import { BACKGROUND_TITLE, INCIDENTS_TITLE, LIST_TITLES, LIST_WINDOW, MOTORWAY_TITLES, listSummary, windowOrder, type DataList, type ListCounts } from './list-summary';
import { motorwayLines, motorwaySentence, renderMotorwayBlock, type MotorwayLine } from './motorway-block';

const isIncident = (it: IndexItem): boolean => it.cat === 'incident';
/** An arrow board that a road crew left on the verge, some for weeks (pipeline/src/classify.js). */
const isRoadCrew = (it: IndexItem): boolean => it.sub === 'roadCrewVehicle';

/** Which items a list page shows. */
export const LIST_MATCH: Record<DataList, (it: IndexItem) => boolean> = {
  afsluitingen: (it) => it.cat === 'afsluiting' || it.closed,
  files: (it) => it.cat === 'file' || (isIncident(it) && !isRoadCrew(it)),
  vandaag: () => true,
  weekend: () => true,
};

export interface ListView {
  counts: ListCounts;
  summary: string;
  sections: EntitySection[];
  /** The motorway block above the list on /vandaag/ and /dit-weekend/; '' elsewhere. */
  motorwayHtml: string;
  /** The lines of that block, for the title of /dit-weekend/ (scripts/lib/text.mjs); [] elsewhere. */
  motorways: MotorwayLine[];
  /** The block in one sentence, for the top of the page; '' when the block is left out. */
  motorwayAnswer: string;
  /** Extra query on every row link (the filter of the map, on /files/). */
  linkQuery?: string;
}

/**
 * The rows that a list is about. Anything that is already over is not news for any window, nor is the
 * queue of this hour for one that has yet to begin: on a Wednesday evening seven motorways stood
 * under "Snelwegen dit weekend" for it (23 September 2026).
 */
function rowsFor(id: DataList, rows: readonly IndexItem[], now: number): IndexItem[] {
  const asked = timeWindowBounds(LIST_WINDOW[id], now).from > now ? Number.POSITIVE_INFINITY : now;
  return rows.filter((it) => {
    if (!LIST_MATCH[id](it) || !liveAppliesAt(it, asked, now)) return false;
    const end = toMs(it.end);
    return Number.isNaN(end) || end >= now;
  });
}

/**
 * Whether a closure may name its motorway above the list. An open bridge lets the traffic through again
 * within minutes, and the accident of this hour says nothing about a weekend.
 */
function namesMotorway(id: DataList, it: IndexItem): boolean {
  return it.cat !== 'brug' && (id === 'vandaag' || it.end !== null || !LIVE_CATEGORIES.has(it.cat));
}

export function listView(id: DataList, rows: readonly IndexItem[], now: number): ListView {
  const matched = rowsFor(id, rows, now);

  // What actually happens inside the window, separated from the semi-permanent measures that
  // merely overlap it. Without this split every years-long width restriction that happens to
  // cross Friday 20:00 was reported as "nu actief" — 4.544 of them for one weekend.
  // "Vandaag" and "dit weekend" answer "what happens then", so a measure that has already stood
  // for a month belongs in the collapsed background group rather than at the top of the page.
  // The broader 7-day and "nu" lists keep the 90-day default.
  const longRunMs = id === 'vandaag' || id === 'weekend' ? MEDIUM_RUN_MS : undefined;
  const groups = groupByWindow(matched, LIST_WINDOW[id], now, { longRunMs });
  // Before the weekend some of those have yet to begin: 21 closures stood in the fold "Loopt al langer".
  // By their start, not by `active`: at 07:00 works by day that began weeks ago are not active either.
  const isAhead = (it: IndexItem): boolean => id === 'weekend' && toMs(it.start) > now;
  const active = groups.changes.filter((it) => it.active).sort((a, b) => compareImpact(a, b, now));
  const upcoming = [...groups.changes.filter((it) => !it.active), ...groups.background.filter(isAhead)].sort(compareStart);
  const background = groups.background.filter((it) => !isAhead(it)).sort((a, b) => compareImpact(a, b, now));
  // Today and the weekend lead with the closures, motorways first, as their intro promises
  // (overzicht-12); the pill each row shows decides, so the order can never disagree with it.
  const motorway = MOTORWAY_TITLES[id];
  const levelOf = (it: IndexItem): VerdictLevel => rowVerdict(it, now).level;
  const activeRows = motorway ? windowOrder(active, levelOf) : active;
  const upcomingRows = motorway ? windowOrder(upcoming, levelOf) : upcoming;

  const counts: ListCounts = {
    changes: active.length + upcoming.length,
    active: active.length,
    upcoming: upcoming.length,
    background: background.length,
    ...(id === 'files' ? { incidents: active.filter(isIncident).length } : {}),
  };
  // In the weekend itself the queues and open bridges of this moment are in it, and those do not last.
  const isOn = id === 'weekend' && timeWindowBounds(LIST_WINDOW[id], now).from <= now;
  const titles = { ...LIST_TITLES[id], ...(isOn ? { active: LIST_TITLES.vandaag.active } : {}) };
  const sections: EntitySection[] =
    id === 'files'
      ? [{ title: titles.active, items: activeRows.filter((it) => !isIncident(it)) }, { title: INCIDENTS_TITLE, items: activeRows.filter(isIncident) }]
      : [{ title: titles.active, items: activeRows }];
  if (titles.upcoming) sections.push({ title: titles.upcoming, items: upcomingRows });
  sections.push({ title: BACKGROUND_TITLE, items: background, collapsed: true, note: titles.backgroundNote });
  const motorways = motorway
    ? motorwayLines([...activeRows, ...upcomingRows, ...background].filter((it) => namesMotorway(id, it)), levelOf, timeWindowBounds(LIST_WINDOW[id], now), motorway.whole, now)
    : [];
  const motorwayHtml = motorway ? renderMotorwayBlock(motorway.title, motorways) : '';
  const motorwayAnswer = motorway ? motorwaySentence(motorways, id === 'weekend' ? 'dit weekend' : 'vandaag') : '';
  return {
    counts, summary: listSummary(id, counts), sections, motorwayHtml, motorways, motorwayAnswer,
    ...(id === 'files' ? { linkQuery: 'cat=file,incident' } : {}),
  };
}
