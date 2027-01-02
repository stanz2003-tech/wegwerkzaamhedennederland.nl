/**
 * One row, or one folded group of rows, of the lists on the generated pages (ui/entity-list.ts).
 * On the road, place, bridge and street pages a row opens in place (`disclosure`): the answer to
 * "tot wanneer, hoe laat, welke omleiding" is one tap away and costs no room until then. The list
 * pages (/afsluitingen/, /vandaag/ …) have no details and keep a link to the map.
 */
import type { AnswerSubject } from '../data/answer';
import { UPCOMING_DAYS, featureFromIndexItem } from '../data/entity';
import { aheadWindow, closedBothWays, type ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import { namesStreet, streetSlug } from '../data/street';
import { MS, itemInterval } from '../data/time';
import { closedPhrase, closedStretches, holdsPhrase, nextClosure, untilPhrase } from '../data/time-phrase';
import { slugify, type ItemDetail } from '../data/types';
import type { Verdict, VehicleMode } from '../data/verdict';
import { esc } from './format';
import { groupNote, groupToggleLabel, seriesWhen, type ListGroup } from './list-group';
import { renderGroupHtml } from './list-group-row';
import { listItemVerdict, modelFromIndexItem, renderListItem, type ListItemOptions } from './list-item';
import { mapHashHref } from './map-link';
import { rowFactsHtml, type RowLinks } from './row-facts';

export interface EntityRowOptions {
  /** Extra query parameters appended to the deep link, e.g. `cat=file`. */
  linkQuery?: string;
  /**
   * The page's vehicle and moment or day (`v=vracht&dag=2026-10-06`, `t=2026-10-03T08:00`; built by
   * ui/map-link.ts), appended to every deep link so the map opens on the verdict the row's pill
   * shows instead of "nu" for auto (zoek-10).
   */
  mapQuery?: string;
  /** Vehicle mode the verdict pills are computed for (default: auto). */
  mode?: VehicleMode;
  /** The moment the verdicts are asked for (period check); defaults to `now`. */
  at?: number;
  /** A window instead of a moment (a day picked in the strip); wins over `at`. */
  window?: { from: number; to: number };
  /** Full details by id when the page has them (EntityFile): periods, timeline, from/to. */
  details?: ReadonlyMap<string, ItemDetail>;
  /** Rows open in place with their facts (ui/row-facts.ts); a row without a detail stays a link. */
  disclosure?: boolean;
  /** The street pages this page may link to ("/straat/nedereindseweg-utrecht/"). */
  streetHrefs?: ReadonlySet<string>;
  /** The place the page is about: said once in its heading, not on every line. */
  here?: string;
  /** The road the page is about: its rows carry no sign. */
  onRoad?: string;
  /**
   * The list looks ahead (ui/entity-sections.ts): a measure that runs but is not shut right now is
   * judged on its next closure, and a closure still to come says from when to when.
   */
  coming?: boolean;
}

/**
 * What the rows of a page need not repeat: its place, or its road. Around a crossing lie the
 * meldingen of several roads and streets, so there every row keeps its sign and its place.
 * @param at  `place` of a street page, `bridge` of a crossing.
 */
export function saidByPage(subject: AnswerSubject, at: { bridge?: string; place?: string } = {}): Pick<EntityRowOptions, 'here' | 'onRoad'> {
  if (subject.kind === 'woonplaats' || subject.kind === 'gemeente') return { here: subject.name };
  if (subject.kind === 'road') return at.bridge ? {} : { onRoad: subject.name };
  return at.place ? { here: at.place } : {};
}

export function itemHref(id: string, opts: Pick<EntityRowOptions, 'mapQuery' | 'linkQuery'> = {}): string {
  return mapHashHref(`id=${encodeURIComponent(id)}`, opts.mapQuery, opts.linkQuery);
}

/** A folded closure shows its stretches at once when it opens, up to this many. */
const OPEN_SECTIONS_MAX = 6;
/** Without an end the closed stretches of a measure are looked up this far ahead. */
const OPEN_END_AHEAD_MS = 400 * MS.day;

/**
 * The stretch a row is about when that is not the asked moment. A picked day or moment asks about
 * that day; without one a planned row is about its own run, and in a list that looks ahead a
 * running measure is about its next closure.
 */
export function judgedStretch(item: ForecastItem, now: number, opts: Pick<EntityRowOptions, 'mode' | 'at' | 'window' | 'coming'>): { from: number; to: number } | null {
  if (opts.window) return null;
  const p = item.f.properties;
  const at = opts.at ?? now;
  const ahead = aheadWindow(p, at, item.d?.tlTo);
  if (ahead || !opts.coming || p.per !== true || !item.d) return ahead;
  return nextClosure(item, opts.mode ?? 'auto', at, UPCOMING_DAYS * MS.day);
}

/** Until when the closed stretches of a measure are looked up. */
function lookUntil(it: IndexItem, from: number): number {
  const { end } = itemInterval(it);
  return Number.isFinite(end) ? end : from + OPEN_END_AHEAD_MS;
}

/**
 * The "when" of a row in a list that looks ahead: from when to when for what is still to come (a
 * closure, a ramp), and until when this closure lasts for one with working hours ("tot do 25 dec
 * 05:00", not the end of the whole works), with when it shuts again: that end alone reads as open
 * from then on. Undefined where the row words it itself.
 */
function comingWhen(item: ForecastItem, it: IndexItem, judge: { from: number } | null, now: number, opts: EntityRowOptions): string | undefined {
  if (!opts.coming || opts.window) return undefined;
  const mode = opts.mode ?? 'auto';
  if (judge) {
    const until = lookUntil(it, judge.from);
    return closedPhrase(item, mode, judge.from, until) || holdsPhrase(item, mode, judge.from, until) || undefined;
  }
  return it.per && item.d ? untilPhrase(item, [item], mode, opts.at ?? now) || undefined : undefined;
}

/** The list-item options of one row: mode, moment or window, and the detail when the page has it. */
export function rowOptions(it: IndexItem, now: number, opts: EntityRowOptions): ListItemOptions {
  const d = opts.details?.get(it.id);
  const item: ForecastItem = { f: featureFromIndexItem(it), d: d ?? null };
  const judge = judgedStretch(item, now, opts);
  const whenText = comingWhen(item, it, judge, now, opts);
  return {
    mode: opts.mode ?? 'auto',
    ...(whenText ? { whenText } : {}),
    ...(opts.at !== undefined ? { at: opts.at } : {}),
    ...(opts.window ? { window: opts.window } : {}),
    ...(judge ? { judge } : {}),
    ...(d ? { hasDetail: true } : {}),
    ...(d?.periods ? { periods: d.periods } : {}),
    ...(d?.tl ? { tl: d.tl } : {}),
    ...(d?.tlTo ? { tlTo: d.tlTo } : {}),
    ...(d?.to ? { to: d.to } : {}),
    ...(d?.from ? { from: d.from } : {}),
    ...(closedBothWays(d) ? { both: true } : {}),
    ...(d?.queueM !== undefined ? { queueM: d.queueM } : {}),
    ...(it.cat === 'file' && d?.delaySec !== undefined ? { delaySec: d.delaySec } : {}),
    ...(opts.here ? { here: opts.here } : {}),
    ...(opts.onRoad ? { onRoad: opts.onRoad } : {}),
  };
}

/** The verdict the row's pill shows for these options (same inputs as `rowGroupHtml`). */
export function rowVerdict(it: IndexItem, now: number, opts: EntityRowOptions = {}): Verdict {
  return listItemVerdict(modelFromIndexItem(it), now, rowOptions(it, now, opts));
}

/** Where a row belongs in a list that looks ahead (ui/entity-sections.ts). */
export interface RowState {
  level: Verdict['level'];
  /** The row is about a later stretch, not about now. */
  later: boolean;
  /** When what the row is about begins: the first closure, else the start of the measure. */
  from: number;
}

export function rowState(it: IndexItem, now: number, opts: EntityRowOptions): RowState {
  const item: ForecastItem = { f: featureFromIndexItem(it), d: opts.details?.get(it.id) ?? null };
  const judge = judgedStretch(item, now, opts);
  const level = rowVerdict(it, now, opts).level;
  if (!judge) return { level, later: false, from: itemInterval(it).start };
  const first = closedStretches(item, opts.mode ?? 'auto', judge.from, lookUntil(it, judge.from))[0];
  return { level, later: true, from: first?.start ?? judge.from };
}

/**
 * The page of the row's street, when the build made one. The address is the one of
 * scripts/lib/street-pages.mjs: the street and the slug of its place, which has the gemeente in it
 * when the place shares its name with another ("hoofdstraat-velp-rheden", 149 of 2,503 places).
 */
export function streetLink(it: IndexItem, d: ItemDetail, opts: EntityRowOptions): RowLinks['street'] {
  const street = d.street?.trim();
  const { streetHrefs } = opts;
  if (!streetHrefs || it.road || !street || !it.woonplaats) return undefined;
  // The page of a street lists what names it (data/street.ts `onStreet`): no link to one without this melding.
  if (!namesStreet({ f: { properties: it }, d }, street)) return undefined;
  const place = slugify(it.woonplaats);
  const href = [`${place}-${slugify(it.gemeente ?? '')}`, place].map((slug) => `/straat/${streetSlug(street, slug)}/`).find((h) => streetHrefs.has(h));
  return href ? { name: street, href } : undefined;
}

/** What a caller adds to one row: the wording of a group, the stagger index. */
type RowExtra = Partial<ListItemOptions>;

/** What the lead row of a folded group says about it: the dates of a series, or the number of parts. */
export function groupExtra(group: ListGroup<IndexItem>): RowExtra {
  if (group.members.length < 2) return {};
  return group.kind === 'series' ? { whenText: seriesWhen(group.members) } : { note: groupNote(group) };
}

function linkRow(it: IndexItem, now: number, opts: EntityRowOptions, extra: RowExtra): string {
  return renderListItem(modelFromIndexItem(it), now, { href: itemHref(it.id, opts), ...rowOptions(it, now, opts), ...extra });
}

/** What the row of a folded group adds: the list of its meldingen stands inside the opened part. */
interface OpenedGroup {
  kind: string;
  members: string;
  isBothWaysInPart: boolean;
}

/** A row that opens. */
function openRow(it: IndexItem, d: ItemDetail, now: number, opts: EntityRowOptions, extra: RowExtra, group?: OpenedGroup): string {
  const options = { ...rowOptions(it, now, opts), ...extra };
  const model = modelFromIndexItem(it);
  const street = streetLink(it, d, opts);
  const facts = rowFactsHtml(
    { row: it, detail: d, verdict: listItemVerdict(model, now, options), mode: options.mode ?? 'auto', now, ...(extra.whenText ? { whenText: extra.whenText } : {}), ...(group?.isBothWaysInPart ? { isBothWaysInPart: true } : {}) },
    { mapHref: itemHref(it.id, opts), ...(street ? { street } : {}) },
    group?.members,
  );
  return `<details class="item-row"${group ? ` data-group="${esc(group.kind)}"` : ''}>${renderListItem(model, now, { ...options, disclosure: true })}${facts}</details>`;
}

function row(it: IndexItem, now: number, opts: EntityRowOptions, extra: RowExtra): string {
  const d = opts.disclosure ? opts.details?.get(it.id) : undefined;
  return d ? openRow(it, d, now, opts, extra) : linkRow(it, now, opts, extra);
}

/** A folded group as one row that opens: the facts of its lead, then every member as its own row. */
function openGroup(group: ListGroup<IndexItem>, d: ItemDetail, now: number, opts: EntityRowOptions, index: number): string {
  const members = group.members.map((m) => row(m, now, opts, { index: 99 })).join('');
  const label = groupToggleLabel(group, (m) => m);
  // The row names one stretch of the closure, so the others are what it leaves open.
  const open = group.kind === 'sections' && group.members.length <= OPEN_SECTIONS_MAX ? ' open' : '';
  return openRow(group.lead, d, now, opts, { index, ...groupExtra(group) }, {
    kind: group.kind,
    isBothWaysInPart: group.members.some((m) => closedBothWays(opts.details?.get(m.id))),
    members: `<details class="item-group__more"${open}><summary class="item-group__toggle">${esc(label)}</summary><div class="item-group__members">${members}</div></details>`,
  });
}

/** One group from ui/list-group.ts; `index` staggers the entrance of the first rows. */
export function rowGroupHtml(group: ListGroup<IndexItem>, now: number, opts: EntityRowOptions, index: number): string {
  const d = opts.disclosure ? opts.details?.get(group.lead.id) : undefined;
  if (d && group.members.length > 1) return openGroup(group, d, now, opts, index);
  return renderGroupHtml(group, (it, extra) => row(it, now, opts, { index, ...extra }));
}
