/**
 * Item lists on the generated pages: sections ("Nu dicht" / "Binnenkort dicht"), each with its
 * first rows and a button for the rest. A row opens in place, or on the list pages is a link to
 * the map (ui/entity-row.ts); it looks like the rows of the app panel.
 */
import { featureFromIndexItem } from '../data/entity';
import type { IndexItem } from '../data/index';
import { MS } from '../data/time';
import { closedStretches } from '../data/time-phrase';
import { VERDICT_SEVERITY } from '../data/verdict';
import { linesHtml } from './entity-lines';
import { rowGroupHtml, rowVerdict, type EntityRowOptions } from './entity-row';
import { esc, formatCount, plural } from './format';
import { groupSeries, memberCount, type GroupFields, type ListGroup, type RowClosure } from './list-group';

export { itemHref, rowVerdict } from './entity-row';

/** Default number of items rendered before "Toon meer". */
export const ENTITY_BATCH = 25;

export interface EntitySection {
  /** Heading above the group; omitted for a single ungrouped list. */
  title?: string;
  items: readonly IndexItem[];
  /**
   * Render the group as a collapsed `<details>` instead of an open section. Used for the
   * background measures on the window pages ("loopt al langer"): they are honest context, not
   * the news of that window, so they must not push the actual changes off the screen.
   */
  collapsed?: boolean;
  /** One-line explanation shown inside a collapsed group, above the items. */
  note?: string;
  /** Names the section, so it is unfolded and as long again when the list is rebuilt (ui/open-rows.ts). */
  key?: string;
  /**
   * Rows before the button, for a section of a road or place page. The build then writes the other
   * meldingen too, one line each (ui/entity-lines.ts), instead of stopping at a limit.
   */
  batch?: number;
  /** What the button counts: "Toon nog 21 geplande afsluitingen". */
  noun?: readonly [one: string, many: string];
}

export interface EntityListOptions extends EntityRowOptions {
  batch?: number;
  /**
   * Render every closure ("Weg dicht" / "Rijbaan dicht") of a section in its first batch, so
   * none sits behind "Toon meer". Road and place pages turn this on; the list pages whose whole
   * subject is closures (/afsluitingen/) keep plain batches.
   */
  revealClosures?: boolean;
  /** How many rows of a section, by its key, the reader asked for in the list before this one (ui/open-rows.ts). */
  asked?: ReadonlyMap<string, number>;
}

/**
 * Worst row verdict first; a stable sort, so within one level the caller's order (impact) stays.
 * Only the order changes — every row keeps the pill it had.
 */
export function sortByVerdict(items: readonly IndexItem[], now: number, opts: EntityListOptions = {}): IndexItem[] {
  const rank = new Map(items.map((it) => [it.id, VERDICT_SEVERITY.indexOf(rowVerdict(it, now, opts).level)]));
  return [...items].sort((a, b) => (rank.get(a.id) ?? VERDICT_SEVERITY.length) - (rank.get(b.id) ?? VERDICT_SEVERITY.length));
}

/**
 * Size of the first batch: at least `batch`, and far enough to include the last closure. In a
 * section sorted worst first that is simply the number of closures; in one sorted by start time
 * ("Gepland") it still guarantees no closure is hidden behind "Toon meer".
 */
export function firstBatchSize(items: readonly IndexItem[], batch: number, now: number, opts: EntityListOptions = {}): number {
  if (!opts.revealClosures) return batch;
  let last = -1;
  items.forEach((it, i) => {
    const level = rowVerdict(it, now, opts).level;
    if (level === 'dicht' || level === 'rijbaan') last = i;
  });
  return Math.max(batch, last + 1);
}

/** What grouping reads of a row: its section and direction from the detail, its index point. */
function groupFields(it: IndexItem, opts: EntityListOptions): GroupFields {
  const d = opts.details?.get(it.id);
  // A live extra without a point geometry carries 0,0: no position rather than a false neighbour.
  const pos: [number, number] | null = it.lon === 0 && it.lat === 0 ? null : [it.lon, it.lat];
  return { id: it.id, road: it.road, sub: it.sub, title: it.title, start: it.start, end: it.end, from: d?.from, to: d?.to, dir: d?.dir, pos };
}

/** How far ahead the closure of a row is looked for. */
const AHEAD_MS = 90 * MS.day;

/** The closure that a row is about: the one that runs at the asked moment, else the next. */
function closureOf(it: IndexItem, now: number, opts: EntityListOptions): RowClosure {
  const at = opts.window?.from ?? opts.at ?? now;
  const item = { f: featureFromIndexItem(it), d: opts.details?.get(it.id) ?? null };
  const [first] = closedStretches(item, opts.mode ?? 'auto', at, at + AHEAD_MS);
  return first ? { from: first.start > at ? first.start : 0, until: first.end } : { from: 0, until: 0 };
}

/**
 * The rows of a section folded into series and street parts (ui/list-group.ts), judged with the
 * same verdict the pills show. Each member keeps its own pill in the expansion.
 */
export function groupRows(items: readonly IndexItem[], now: number, opts: EntityListOptions = {}): ListGroup<IndexItem>[] {
  return groupSeries(items, (it) => rowVerdict(it, now, opts).level, (it) => groupFields(it, opts), (it) => closureOf(it, now, opts));
}

/** `firstBatchSize` for grouped rows: no group with a closure behind "Toon meer". */
export function firstGroupBatch(groups: readonly ListGroup<IndexItem>[], batch: number, opts: EntityListOptions = {}): number {
  if (!opts.revealClosures) return batch;
  let last = -1;
  groups.forEach((g, i) => {
    if (g.level === 'dicht' || g.level === 'rijbaan') last = i;
  });
  return Math.max(batch, last + 1);
}

/** Fewer hidden rows than this are shown right away: the button would take as much room. */
const MORE_MIN = 3;
/** "Toon nog 21 afsluitingen" shows them all; only the few places with a hundred go in steps. */
const MORE_STEP = 60;

/** How many of a section's `count` rows stand on the page before its button; `asked` as in `EntityListOptions`. */
export function visibleRows(section: EntitySection, count: number, asked?: ReadonlyMap<string, number>): number {
  const rows = Math.max(section.batch ?? ENTITY_BATCH, asked?.get(section.key ?? '') ?? 0);
  if (section.batch === undefined) return Math.min(rows, count);
  return count - rows < MORE_MIN ? count : rows;
}

/** Rows of a section in the live list before its button, as long as the reader has not asked for more. */
function firstRows(section: EntitySection, rows: readonly ListGroup<IndexItem>[], opts: EntityListOptions): number {
  if (section.batch !== undefined) return visibleRows(section, rows.length);
  return Math.min(firstGroupBatch(rows, opts.batch ?? ENTITY_BATCH, opts), rows.length);
}

/** "Toon nog 21 geplande afsluitingen"; the lists without a noun of their own say "Toon meer (…)". */
export function moreLabel(section: EntitySection, count: number): string {
  return section.noun ? `Toon nog ${plural(count, ...section.noun)}` : `Toon meer (${plural(count, 'melding', 'meldingen')})`;
}

function batchHtml(groups: readonly ListGroup<IndexItem>[], from: number, count: number, now: number, opts: EntityListOptions): string {
  return groups
    .slice(from, from + count)
    .map((g, i) => rowGroupHtml(g, now, opts, from === 0 ? i : 99))
    .join('');
}

function renderBatch(container: HTMLElement, groups: readonly ListGroup<IndexItem>[], from: number, count: number, now: number, opts: EntityListOptions): void {
  container.insertAdjacentHTML('beforeend', batchHtml(groups, from, count, now, opts));
}

/** Inner HTML of a group's `<h2>`, or of the `<summary>` of a collapsed one. */
function headingHtml(section: EntitySection): string {
  const count = `<span class="entity-list__group-count">${formatCount(section.items.length)}</span>`;
  return section.collapsed ? `<span>${esc(section.title ?? '')}</span> ${count}` : `${esc(section.title ?? '')} ${count}`;
}

/** `<h2>` heading of an open group, or the `<summary>` of a collapsed one. */
function buildHeading(section: EntitySection): HTMLElement {
  const el = document.createElement(section.collapsed ? 'summary' : 'h2');
  el.className = 'entity-list__group-title';
  el.innerHTML = headingHtml(section);
  return el;
}

export interface SectionsHtml {
  html: string;
  /** Meldingen behind the row limit, over all sections. */
  more: number;
}

/** Opening tag and heading of a section, shared by the two ways the build writes one. */
function sectionHtml(section: EntitySection, body: string): string {
  const tag = section.collapsed ? 'details' : 'section';
  const cls = section.collapsed ? 'entity-list__group entity-list__group--collapsed' : 'entity-list__group';
  const key = section.key ? ` data-section="${esc(section.key)}"` : '';
  const titleTag = section.collapsed ? 'summary' : 'h2';
  const heading = section.title ? `<${titleTag} class="entity-list__group-title">${headingHtml(section)}</${titleTag}>` : '';
  const note = section.note ? `<p class="entity-list__group-note">${esc(section.note)}</p>` : '';
  return `<${tag} class="${cls}"${key}>${heading}${note}${body}</${tag}>`;
}

/** A section of a road or place page: the rows the live list shows, the others as one line each. */
function wholeSectionHtml(section: EntitySection, rows: readonly ListGroup<IndexItem>[], now: number, opts: EntityListOptions): SectionsHtml {
  const shown = section.collapsed ? 0 : visibleRows(section, rows.length);
  const rest = rows.slice(shown);
  const lines = linesHtml(rest, now, opts);
  const first = shown > 0 ? `<div class="entity-list__items">${batchHtml(rows, 0, shown, now, opts)}</div>` : '';
  const button = `<summary class="btn btn--secondary entity-list__more">${esc(moreLabel(section, memberCount(rest)))}</summary>`;
  const tail = section.collapsed || rest.length === 0 ? lines.html : `<details class="entity-list__rest">${button}${lines.html}</details>`;
  return { html: sectionHtml(section, `${first}${tail}`), more: lines.more };
}

/**
 * The same sections as `renderEntityList`, as an HTML string: the build writes it into the page
 * (ui/entity-snapshot.ts) for readers that run no script, and the page script replaces it with the
 * live list. A section with its own `batch` comes whole; the others stop at `limit` rows in all.
 */
export function renderSectionsHtml(sections: readonly EntitySection[], now: number, opts: EntityListOptions = {}, limit = ENTITY_BATCH): SectionsHtml {
  let left = limit;
  let more = 0;
  const parts: string[] = [];
  for (const section of sections) {
    if (section.items.length === 0) continue;
    const rows = groupRows(section.items, now, opts);
    if (section.batch !== undefined || section.key) {
      const whole = wholeSectionHtml(section, rows, now, opts);
      parts.push(whole.html);
      more += whole.more;
      continue;
    }
    const shown = Math.min(rows.length, left);
    left -= shown;
    more += memberCount(rows.slice(shown));
    if (shown > 0) parts.push(sectionHtml(section, `<div class="entity-list__items">${batchHtml(rows, 0, shown, now, opts)}</div>`));
  }
  return { html: parts.join(''), more };
}

/** The rows card of a group, filled with `rows[from, to)`. */
function buildItems(rows: readonly ListGroup<IndexItem>[], from: number, to: number, now: number, opts: EntityListOptions): HTMLElement {
  const items = document.createElement('div');
  items.className = 'entity-list__items';
  renderBatch(items, rows, from, to - from, now, opts);
  return items;
}

/**
 * One section as DOM: its heading and rows, with "Toon meer" when there are more. With `splitAt`
 * inside the first batch it comes in two parts, the heading with the first `splitAt` rows and a
 * second card with the rest, so the list's break (an ad slot) can stand between them.
 */
function buildSection(section: EntitySection, rows: readonly ListGroup<IndexItem>[], now: number, opts: EntityListOptions, splitAt = 0): HTMLElement[] {
  const first = Math.max(firstRows(section, rows, opts), opts.asked ? visibleRows(section, rows.length, opts.asked) : 0);
  const split = splitAt > 0 && splitAt < first ? splitAt : 0;
  const group = document.createElement(section.collapsed ? 'details' : 'section');
  group.className = section.collapsed ? 'entity-list__group entity-list__group--collapsed' : 'entity-list__group';
  if (section.key) group.dataset.section = section.key;

  if (section.title) group.appendChild(buildHeading(section));
  if (section.note) {
    const note = document.createElement('p');
    note.className = 'entity-list__group-note';
    note.textContent = section.note;
    group.appendChild(note);
  }
  if (split > 0) group.appendChild(buildItems(rows, 0, split, now, opts));

  /** The part that grows with "Toon meer": the whole section, or what follows the break. */
  const tail = split > 0 ? document.createElement('div') : group;
  if (split > 0) {
    tail.className = 'entity-list__group entity-list__group--rest';
    tail.setAttribute('role', 'group');
    tail.setAttribute('aria-label', `${section.title ?? 'Meldingen'}, vervolg`);
  }
  const items = buildItems(rows, split, first, now, opts);
  tail.appendChild(items);

  let shown = first;
  if (shown < rows.length) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn btn--secondary entity-list__more';
    const step = section.batch === undefined ? (opts.batch ?? ENTITY_BATCH) : MORE_STEP;
    const label = (): void => {
      more.textContent = moreLabel(section, memberCount(rows.slice(shown)));
    };
    label();
    more.addEventListener('click', () => {
      const before = shown - split;
      renderBatch(items, rows, shown, step, now, opts);
      shown = Math.min(shown + step, rows.length);
      group.dataset.shown = String(shown);
      if (shown >= rows.length) more.remove();
      else label();
      const next = items.children[before];
      (next?.matches('.item') ? (next as HTMLElement) : next?.querySelector<HTMLElement>('.item'))?.focus();
    });
    tail.appendChild(more);
  }
  return split > 0 ? [group, tail] : [group];
}

/* ------------------------------ the break in the list ------------------------------ */

/** Rows above the break: about one phone screen of list, so the break is a screen below the ad above the list. */
export const BREAK_AFTER_ROWS = 12;
/** Rows that must follow the break; with fewer the list simply ends and the break comes after it. */
export const BREAK_MIN_ROWS_AFTER = 4;

export interface ListBreak {
  /** Index of the section the break falls in (or directly before, when `row` is 0). */
  section: number;
  /** Rows of that section above the break. */
  row: number;
}

/**
 * Where the list's break goes: after `after` rows, counted through the open sections in order,
 * when at least `minRest` rows follow. A folded section ends the count (a break never goes
 * inside it). Null when the list is too short: the break then follows the whole list.
 */
export function listBreakAt(
  sections: ReadonlyArray<{ rows: number; collapsed?: boolean }>,
  after = BREAK_AFTER_ROWS,
  minRest = BREAK_MIN_ROWS_AFTER,
): ListBreak | null {
  const firstFolded = sections.findIndex((s) => s.collapsed);
  const open = firstFolded < 0 ? sections : sections.slice(0, firstFolded);
  const total = open.reduce((n, s) => n + s.rows, 0);
  if (total < after + minRest) return null;
  let above = 0;
  for (const [section, s] of open.entries()) {
    if (above + s.rows > after) return { section, row: after - above };
    above += s.rows;
  }
  return null;
}

/**
 * The element inside the list that must never leave the page: the ad slot the templates put
 * there (`data-list-break`). Taking an ad out of the document and putting it back reloads it, so
 * every renderer below builds the list around this element and leaves it where it is.
 */
function listBreak(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(':scope > [data-list-break]');
}

/**
 * True while the break shows something or still may (an ad slot that waits or is open). Its own
 * display decides, not whether it is visible right now: the list itself is hidden while a melding
 * is open (a visitor who lands on `#id=…`), and it must still be built around the break then.
 */
function breakIsLive(el: HTMLElement | null): el is HTMLElement {
  return el !== null && !el.hidden && getComputedStyle(el).display !== 'none';
}

/** Replaces the list's content: `above` the break and `below` it; the break itself stays put. */
function setListContent(root: HTMLElement, above: readonly Node[], below: readonly Node[] = []): void {
  const keep = listBreak(root);
  if (!keep) {
    root.replaceChildren(...above, ...below);
    return;
  }
  for (const child of Array.from(root.childNodes)) if (child !== keep) child.remove();
  keep.before(...above);
  keep.after(...below);
}

/** The children of a throwaway element holding `html`, for the renderers that write a fragment. */
function nodesFromHtml(html: string): Node[] {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  return Array.from(holder.childNodes);
}

/** Replaces the contents of `root` with the given sections. Empty sections are skipped. */
export function renderEntityList(
  root: HTMLElement,
  sections: readonly EntitySection[],
  now: number,
  opts: EntityListOptions = {},
): void {
  root.setAttribute('aria-busy', 'false');
  const filled = sections.filter((s) => s.items.length > 0).map((section) => ({ section, rows: groupRows(section.items, now, opts) }));
  // No break to place (no slot in this list, or it shows nothing): the list in one piece.
  const at = breakIsLive(listBreak(root)) ? listBreakAt(filled.map(({ section, rows }) => ({ rows: firstRows(section, rows, opts), collapsed: section.collapsed === true }))) : null;
  if (!at) {
    setListContent(root, filled.flatMap(({ section, rows }) => buildSection(section, rows, now, opts)));
    return;
  }
  const built = filled.map(({ section, rows }, i) => buildSection(section, rows, now, opts, i === at.section ? at.row : 0));
  // The section the break falls in gave two parts when it was split: the first goes above.
  const above = built.flatMap((parts, i) => (i < at.section ? parts : i === at.section && parts.length === 2 ? parts.slice(0, 1) : []));
  setListContent(root, above, built.flat().filter((node) => !above.includes(node)));
}

/**
 * Placeholder rows so the list has its final height before the data arrives (no layout shift).
 * Rendered synchronously at page start; replaced by `renderEntityList`.
 */
export function renderEntitySkeleton(root: HTMLElement, rows = 4): void {
  root.setAttribute('aria-busy', 'true');
  setListContent(
    root,
    nodesFromHtml(
      `<div class="skeleton" aria-hidden="true">${Array.from(
        { length: rows },
        () => '<div class="skeleton__row"><span class="skeleton__badge"></span><span class="skeleton__lines"><span></span><span></span><span></span></span></div>',
      ).join('')}</div><p class="sr-only">Meldingen worden geladen</p>`,
    ),
  );
}

/** Quiet Dutch notice in place of the list when the data could not be loaded. */
export function renderEntityNotice(root: HTMLElement, text: string): void {
  root.setAttribute('aria-busy', 'false');
  setListContent(root, nodesFromHtml(`<p class="entity-list__notice" role="status">${esc(text)}</p>`));
}
