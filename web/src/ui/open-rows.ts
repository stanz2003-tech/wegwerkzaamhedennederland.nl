/**
 * What a reader has opened in a list (ui/entity-list.ts), so a list that is built again shows it
 * open again: the live list replaces the one of the build a second after the page opens, and the
 * vehicle and day buttons rebuild it too. Rows are known by their melding, sections by their key;
 * what stands inside a group row is known as part of it (`keyOf`). Of a section it also knows how
 * many rows the reader asked for: without that a row opened behind "Toon nog 20" was gone.
 */

interface RowSummary {
  dataset: { id?: string | undefined };
  focus(options?: FocusOptions): void;
}

interface Fold {
  open: boolean;
  dataset: { section?: string | undefined };
  parentElement: { closest(selector: string): unknown } | null;
  querySelector(selector: string): unknown;
}

interface Section {
  dataset: { section?: string | undefined; shown?: string | undefined };
  querySelector(selector: string): unknown;
}

interface FoldRoot {
  querySelectorAll(selector: string): Iterable<unknown> | ArrayLike<unknown>;
}

export interface OpenState {
  /** The keys of what stood open. */
  open: ReadonlySet<string>;
  /** Rows the reader asked for per section, by its key; `Infinity` for all of them. */
  rows: ReadonlyMap<string, number>;
  /** The melding whose row had the keyboard focus. */
  focus: string | null;
}

/**
 * The `<details>` that get an address of their own: the questions of the page. Not the rows of the
 * list, which open in place: opening one would replace the `#melding=<id>` a reader came with.
 */
export function linkableDetails<T extends { closest(selector: string): unknown }>(all: Iterable<T>): T[] {
  return Array.from(all).filter((d) => !d.closest('#entity-list'));
}

const ROW = 'details.item-row';
const FOLDS = `${ROW}, details[data-section], details.item-group__more`;
const SECTIONS = '[data-section]';
/** The other meldingen as the build wrote them, one line each, unfolded. */
const LINES_OPEN = ':scope > details.entity-list__rest[open]';

function foldsOf(root: FoldRoot): Fold[] {
  return Array.from(root.querySelectorAll(FOLDS)) as Fold[];
}

function rowOf(fold: Fold): RowSummary | null {
  return fold.querySelector(':scope > summary[data-id]') as RowSummary | null;
}

/**
 * What a fold is known by in the next list. A group row (ui/entity-row.ts) carries the id of its
 * first part, which stands inside it as a row of its own: the two are told apart, or opening the
 * group would open that part too.
 */
function keyOf(fold: Fold): string | null {
  if (fold.dataset.section !== undefined) return `section ${fold.dataset.section}`;
  const around = fold.parentElement?.closest(ROW) as Fold | null | undefined;
  const id = rowOf(fold)?.dataset.id;
  if (id !== undefined) return around ? `part ${id}` : `row ${id}`;
  const group = around ? rowOf(around)?.dataset.id : undefined;
  return group === undefined ? null : `parts ${group}`;
}

/** Only ever more: nothing on the page makes a section shorter, a day or vehicle with fewer rows does. */
function rowsAskedFor(root: FoldRoot, before: OpenState | null): ReadonlyMap<string, number> {
  const rows = new Map(before?.rows ?? []);
  for (const section of Array.from(root.querySelectorAll(SECTIONS)) as Section[]) {
    const key = section.dataset.section ?? '';
    const asked = section.querySelector(LINES_OPEN) ? Number.POSITIVE_INFINITY : Number(section.dataset.shown ?? 0);
    if (asked > (rows.get(key) ?? 0)) rows.set(key, asked);
  }
  return rows;
}

/**
 * `focusId` is the melding of the row that has the focus right now, if any. `before` is what was
 * open in the list before this one: of that, what this list does not show (another day was picked)
 * still counts as open.
 */
export function rememberOpen(root: FoldRoot, focusId: string | null, before: OpenState | null = null): OpenState {
  const folds = foldsOf(root).flatMap((f) => {
    const key = keyOf(f);
    return key === null ? [] : [{ key, open: f.open }];
  });
  const shown = new Set(folds.map((f) => f.key));
  const unseen = Array.from(before?.open ?? []).filter((key) => !shown.has(key));
  return { open: new Set([...unseen, ...folds.filter((f) => f.open).map((f) => f.key)]), rows: rowsAskedFor(root, before), focus: focusId };
}

/**
 * A street page is about one closure: its row stands open, so until when and which detour take no
 * tap. The build writes it open (ui/entity-snapshot.ts) and `restoreOpen` keeps it so; this is for
 * a list that came without one.
 */
export function openFirstRow(root: FoldRoot): void {
  const rows = foldsOf(root).filter((f) => rowOf(f) !== null);
  const [first] = rows;
  if (first && !rows.some((f) => f.open)) first.open = true;
}

export function restoreOpen(root: FoldRoot, state: OpenState): void {
  let focused = false;
  for (const fold of foldsOf(root)) {
    const key = keyOf(fold);
    if (key !== null && state.open.has(key)) fold.open = true;
    const row = rowOf(fold);
    const id = row?.dataset.id;
    if (!focused && id !== undefined && id === state.focus) {
      row?.focus({ preventScroll: true });
      focused = true;
    }
  }
}
