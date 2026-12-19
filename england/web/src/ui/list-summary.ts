/**
 * Window semantics and wording of the data-driven list pages (/road-closures/, /today/,
 * /tonight/, /this-weekend/). Pure: no DOM, no fetch, so `web/test/` can assert on the exact
 * sentences a reader gets.
 *
 * Every one of these pages answers "what happens in this window?", and the honest answer has
 * two halves. `changes` are the measures that start, end or have a sub-period inside the window
 * — the news. `background` are the semi-permanent measures (longer than 90 days) that were
 * already there before the window and are still there after it. Reporting them together is what
 * made the Dutch sister site's weekend page claim 4,544 notices "active now" for a weekend, so
 * they are shown separately. /today/, /tonight/ and /this-weekend/ print no counts at all: their
 * line says what the list is, and the list leads with the closures, motorways first.
 *
 * England has no queue data, so the Dutch queue page is gone; /tonight/ is new.
 */
import type { RoadType } from '../data/types';
import type { TimeWindowId } from '../data/time';
import { VERDICT_SEVERITY, type VerdictLevel } from '../data/verdict';
import { windowListIntro } from './copy';
import { backgroundPhrase, formatCount, plural } from './format';

/** The list pages: the `data-list` value of templates/list.html. */
export type DataList = 'closures' | 'today' | 'tonight' | 'weekend';

/** Every list page, in navigation order. */
export const DATA_LISTS: readonly DataList[] = ['closures', 'today', 'tonight', 'weekend'];

export function isDataList(v: string | null | undefined): v is DataList {
  return typeof v === 'string' && (DATA_LISTS as readonly string[]).includes(v);
}

/** Horizon of the closures page, in days (matches the bounds of the `7d` window). */
export const SOON_DAYS = 7;

/** Heading of the collapsed group that holds the background measures. */
export const BACKGROUND_TITLE = 'In place for some time';

/** What a page counted after the window split. `changes` = `active` + `upcoming`. */
export interface ListCounts {
  changes: number;
  active: number;
  upcoming: number;
  background: number;
}

/** The window whose *calendar* bounds decide what counts as a change on each page. */
export const LIST_WINDOW: Record<DataList, TimeWindowId> = {
  closures: '7d',
  today: 'today',
  tonight: 'tonight',
  weekend: 'weekend',
};

/** The window in a sentence: "today", "tonight", "this weekend". */
export const LIST_WHEN: Record<Exclude<DataList, 'closures'>, string> = {
  today: 'today',
  tonight: 'tonight',
  weekend: 'this weekend',
};

export interface ListTitles {
  active: string;
  /** Empty when the page has no "upcoming" group. */
  upcoming: string;
  /** One sentence explaining the collapsed background group. */
  backgroundNote: string;
}

export const LIST_TITLES: Record<DataList, ListTitles> = {
  closures: {
    active: 'Closed now',
    upcoming: `Closing soon (next ${SOON_DAYS} days)`,
    backgroundNote: `These closures have been in place for more than three months and don't change in the next ${SOON_DAYS} days.`,
  },
  today: {
    active: 'Active now',
    upcoming: 'Starting later today',
    backgroundNote: 'These measures were already in place before today began and carry on tomorrow.',
  },
  tonight: {
    active: 'Already in place and running tonight',
    upcoming: 'Starting tonight',
    backgroundNote: 'These measures were already in place before 18:00 and carry on after 06:00 tomorrow.',
  },
  weekend: {
    active: 'Already in place and running this weekend',
    upcoming: 'Starting this weekend',
    backgroundNote: 'These measures were already in place before Friday 20:00 and carry on after Monday 06:00.',
  },
};

function closuresSummary({ active, upcoming, background }: ListCounts): string {
  if (active === 0 && upcoming === 0 && background === 0) return 'No closures are listed at the moment';
  const parts: string[] = [active > 0 ? `${plural(active, 'closure')} now` : 'Nothing closed now'];
  if (upcoming > 0) parts.push(`${formatCount(upcoming)} starting within ${SOON_DAYS} days`);
  if (background > 0) parts.push(backgroundPhrase(background));
  return parts.join(' · ');
}

/** "Below: what is closed or restricted this weekend, …", or that nothing has been announced yet. */
function windowLine({ changes, background }: ListCounts, label: string): string {
  if (changes === 0 && background === 0) return `Nothing has been announced for ${label} yet`;
  return windowListIntro(label);
}

/**
 * The one line under the heading. The closures page names every number it prints, so
 * "34 closures" can never be read as something else; the window pages print no numbers.
 */
export function listSummary(id: DataList, counts: ListCounts): string {
  if (id === 'closures') return closuresSummary(counts);
  return windowLine(counts, LIST_WHEN[id]);
}

/** Title of the motorway block on the window pages; `whole` names the whole window. */
export const MOTORWAY_TITLES: Partial<Record<DataList, { title: string; whole: string }>> = {
  today: { title: 'Motorways today', whole: 'all day' },
  tonight: { title: 'Motorways tonight', whole: 'all night' },
  weekend: { title: 'Motorways this weekend', whole: 'all weekend' },
};

/** M > A > B > local: the bigger the road, the more readers it concerns. */
const ROAD_RANK: Record<RoadType, number> = { M: 0, A: 1, B: 2, lokaal: 3 };

function roadRank(t: RoadType | null): number {
  return t && t in ROAD_RANK ? ROAD_RANK[t] : ROAD_RANK.lokaal;
}

/**
 * Order of the window pages: the closures first ("Road closed" and "Closed in one direction"
 * together, so a closed motorway is not pushed below a hundred closed side streets), then every
 * lighter level in severity order; inside each, the bigger road first, then the heavier level,
 * then the start. Only the order changes: every row keeps the pill `levelOf` gives it.
 */
export function windowOrder<T extends { id: string; roadType: RoadType | null; start: string }>(
  items: readonly T[],
  levelOf: (it: T) => VerdictLevel,
): T[] {
  const level = new Map(items.map((it) => [it.id, VERDICT_SEVERITY.indexOf(levelOf(it))]));
  const closedRank = VERDICT_SEVERITY.indexOf('rijbaan');
  const tier = (it: T): number => Math.max(level.get(it.id) ?? VERDICT_SEVERITY.length, closedRank);
  const start = (it: T): number => {
    const ms = Date.parse(it.start);
    return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
  };
  return [...items].sort(
    (a, b) =>
      tier(a) - tier(b) ||
      roadRank(a.roadType) - roadRank(b.roadType) ||
      (level.get(a.id) ?? 0) - (level.get(b.id) ?? 0) ||
      start(a) - start(b) ||
      a.id.localeCompare(b.id),
  );
}
