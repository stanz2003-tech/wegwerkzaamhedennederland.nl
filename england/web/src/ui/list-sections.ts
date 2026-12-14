/**
 * The content of the data-driven list pages (/road-closures/, /today/, /tonight/,
 * /this-weekend/) for a set of index rows: the summary line, the sections and the motorway
 * block. Shared by the page script (pages/list.ts) and the build, which writes the first rows
 * into the HTML (scripts/lib/snapshot.mjs). Pure, no DOM.
 */
import { compareImpact, compareStart } from '../data/entity';
import { groupByWindow } from '../data/filter';
import type { IndexItem } from '../data/index';
import { MEDIUM_RUN_MS, timeWindowBounds, toMs } from '../data/time';
import type { VerdictLevel } from '../data/verdict';
import { rowVerdict, type EntitySection } from './entity-list';
import { BACKGROUND_TITLE, LIST_TITLES, LIST_WHEN, LIST_WINDOW, MOTORWAY_TITLES, listSummary, windowOrder, type DataList, type ListCounts } from './list-summary';
import { motorwayLines, motorwaySentence, renderMotorwayBlock, type MotorwayLine } from './motorway-block';

/** Which items a list page shows: closures only on the closures page, everything on the window pages. */
export const LIST_MATCH: Record<DataList, (it: IndexItem) => boolean> = {
  closures: (it) => it.cat === 'afsluiting' || it.closed,
  today: () => true,
  tonight: () => true,
  weekend: () => true,
};

export interface ListView {
  counts: ListCounts;
  summary: string;
  sections: EntitySection[];
  /** The motorway block above the list on the window pages; '' on the closures page. */
  motorwayHtml: string;
  /** The lines of that block, for the page titles (scripts/lib/text.mjs); [] on the closures page. */
  motorways: MotorwayLine[];
  /** The block in one sentence, for the top of the page; '' when the block is left out. */
  motorwayAnswer: string;
}

/** Rows that belong on the page and are not already over. */
function matchingRows(id: DataList, rows: readonly IndexItem[], now: number): IndexItem[] {
  return rows.filter((it) => {
    if (!LIST_MATCH[id](it)) return false;
    const end = toMs(it.end);
    // Anything that is already over is not news for any window.
    return Number.isNaN(end) || end >= now;
  });
}

export function listView(id: DataList, rows: readonly IndexItem[], now: number): ListView {
  const matched = matchingRows(id, rows, now);
  const window = LIST_WINDOW[id];

  // What actually happens inside the window, separated from the long-standing measures that
  // merely overlap it. Without this split every years-long restriction that happens to cross
  // Friday 20:00 would read as "active now". Today, tonight and this weekend answer "what
  // happens then", so a measure that has already stood for a month belongs in the collapsed
  // background group rather than at the top of the page. The 7-day closures list keeps the
  // 90-day default.
  const longRunMs = window === '7d' ? undefined : MEDIUM_RUN_MS;
  const groups = groupByWindow(matched, window, now, { longRunMs });
  const active = groups.changes.filter((it) => it.active).sort((a, b) => compareImpact(a, b, now));
  const upcoming = groups.changes.filter((it) => !it.active).sort(compareStart);
  const background = [...groups.background].sort((a, b) => compareImpact(a, b, now));
  // The window pages lead with the closures, motorways first, as their intro promises; the pill
  // each row shows decides, so the order can never disagree with it.
  const motorway = MOTORWAY_TITLES[id];
  const levelOf = (it: IndexItem): VerdictLevel => rowVerdict(it, now).level;
  const activeRows = motorway ? windowOrder(active, levelOf) : active;
  const upcomingRows = motorway ? windowOrder(upcoming, levelOf) : upcoming;

  const counts: ListCounts = {
    changes: groups.changes.length,
    active: active.length,
    upcoming: upcoming.length,
    background: background.length,
  };
  const titles = LIST_TITLES[id];
  const sections: EntitySection[] = [{ title: titles.active, items: activeRows }];
  if (titles.upcoming) sections.push({ title: titles.upcoming, items: upcomingRows });
  sections.push({ title: BACKGROUND_TITLE, items: background, collapsed: true, note: titles.backgroundNote });
  if (!motorway || id === 'closures') {
    return { counts, summary: listSummary(id, counts), sections, motorwayHtml: '', motorways: [], motorwayAnswer: '' };
  }
  const motorways = motorwayLines([...activeRows, ...upcomingRows, ...background], levelOf, timeWindowBounds(window, now), motorway.whole, now);
  return {
    counts,
    summary: listSummary(id, counts),
    sections,
    motorwayHtml: renderMotorwayBlock(motorway.title, motorways),
    motorways,
    motorwayAnswer: motorwaySentence(motorways, LIST_WHEN[id]),
  };
}
