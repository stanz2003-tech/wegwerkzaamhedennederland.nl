/**
 * The notice someone came for, on the road or place page they opened from the map: "More about
 * this closure" in the map's detail view links to `/road/m25/#notice=<id>` (ui/detail.ts). The
 * page opens on that notice: its folded group open, the row marked and in view. A fragment, not
 * a query parameter: it never makes another URL for search engines.
 */

/** Notice ids: "SM-AD01869351250-01", "NH-00306067-120-A428", "TIMS-123456". */
const ID_RE = /^[A-Za-z0-9_.:-]{1,160}$/;

/** The id in `#notice=<id>`, or null for anything else (nothing that could leave a selector). */
export function noticeFromHash(hash: string): string | null {
  const m = /^#notice=(.+)$/.exec(hash);
  if (!m?.[1]) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  return ID_RE.test(id) ? id : null;
}

interface FocusRow {
  classList: { add(name: string): void };
  closest(selector: string): unknown;
  scrollIntoView(options: ScrollIntoViewOptions): void;
  setAttribute(name: string, value: string): void;
  focus(options: FocusOptions): void;
}

interface Foldable {
  open: boolean;
  parentElement: { closest(selector: string): unknown } | null;
}

interface FocusRoot {
  querySelector(selector: string): unknown;
  querySelectorAll(selector: string): ArrayLike<{ click(): void }>;
}

/** Presses of "Show more" before giving up (a batch is 25 rows: 1,250 rows is far beyond any page). */
const MAX_MORE_ROUNDS = 50;

/** The row of notice `id`, pressing "Show more" (ui/entity-list.ts) while it is not in the list yet. */
function findRow(root: FocusRoot, id: string): FocusRow | null {
  for (let round = 0; round <= MAX_MORE_ROUNDS; round += 1) {
    const row = root.querySelector(`[data-id="${id}"]`) as FocusRow | null;
    if (row) return row;
    const more = Array.from(root.querySelectorAll('.entity-list__more'));
    if (!more.length || round === MAX_MORE_ROUNDS) return null;
    for (const button of more) button.click();
  }
  return null;
}

/**
 * Marks the row of notice `id` inside `root` and brings it into view, opening the folded groups
 * around it and pressing "Show more" when it sits in a later batch. Null when the notice is not
 * on the page (it ended, or another day is picked).
 */
export function focusNotice(root: FocusRoot, id: string): FocusRow | null {
  if (!ID_RE.test(id)) return null;
  const row = findRow(root, id);
  if (!row) return null;
  for (let fold = row.closest('details') as Foldable | null; fold; fold = (fold.parentElement?.closest('details') as Foldable | null) ?? null) {
    fold.open = true;
  }
  row.classList.add('is-focus');
  row.setAttribute('aria-current', 'true');
  row.scrollIntoView({ block: 'center' });
  // "Show more" moves the keyboard focus to its next row; it belongs on this one.
  row.focus({ preventScroll: true });
  return row;
}
