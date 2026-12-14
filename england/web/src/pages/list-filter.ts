/**
 * A filter field on top of the pre-rendered /roads/, /places/ and /areas/ lists: /places/ is a
 * few hundred closed area groups, so Ludlow could only be found by knowing that it lies in
 * Shropshire. Typing hides the links that do not match, hides the groups left empty and opens the
 * group that holds a matching place. Without JavaScript the full list still works: the field is
 * only inserted by this script. Styles: styles/list-filter.css (imported by list.ts).
 *
 * The links carry `data-road`, `data-place` (a town) or `data-area` (an area), the groups
 * `data-area`, as scripts/lib/fragments.mjs writes them (test/list-filter.test.mjs).
 */
import { normalizeText } from '../data/filter';
import { esc } from '../ui/format';

const DEBOUNCE_MS = 100;
/** The attribute that marks a group this filter opened, so clearing the field closes it again. */
const OPENED = 'data-filter-opened';

/** Normalised text a link is matched on: road number without spaces, or the visible name. */
export function linkKey(a: Pick<HTMLElement, 'textContent' | 'dataset'>): string {
  const d = a.dataset;
  return normalizeText(d.road ?? d.place ?? d.area ?? a.textContent ?? '').replace(/\s+/g, d.road ? '' : ' ');
}

/** Normalised name of an area group on /places/ (`<details data-area>`). */
export function groupKey(group: Pick<HTMLElement, 'dataset'>): string {
  return normalizeText(group.dataset.area ?? '');
}

/** Whether a link matches: road numbers by prefix ("m2" → M2, M20, M25), names anywhere ("ludl"). */
export function linkMatches(key: string, query: string, isRoad: boolean): boolean {
  if (!query) return true;
  return isRoad ? key.startsWith(query.replace(/\s+/g, '')) : key.includes(query);
}

/** Hides or shows one element; returns whether it is visible. */
function show(el: HTMLElement, visible: boolean): boolean {
  el.hidden = !visible;
  return visible;
}

function filterLinks(container: ParentNode, q: string): number {
  let visible = 0;
  container.querySelectorAll<HTMLElement>('li').forEach((li) => {
    const a = li.querySelector<HTMLAnchorElement>('a');
    if (!a) return;
    if (show(li, linkMatches(linkKey(a), q, a.dataset.road !== undefined))) visible += 1;
  });
  return visible;
}

/** /places/: a matching area shows all its places; otherwise only the matching places, opened. */
function filterPlaceGroup(group: HTMLDetailsElement, q: string): boolean {
  const name = groupKey(group);
  const areaHit = !q || name.includes(q);
  const places = filterLinks(group, areaHit ? '' : q);
  const hit = areaHit || places > 0;
  if (q && !areaHit && places > 0 && !group.open) {
    group.open = true;
    group.setAttribute(OPENED, '');
  }
  if ((!q || areaHit) && group.hasAttribute(OPENED)) {
    group.open = false;
    group.removeAttribute(OPENED);
  }
  return show(group, hit);
}

/** One group section (letter, road type, region): hidden when nothing in it is left. */
function filterSection(section: HTMLElement, q: string): boolean {
  const groups = section.querySelectorAll<HTMLDetailsElement>('details.place-group');
  let visible = 0;
  if (groups.length > 0) {
    groups.forEach((g) => {
      if (filterPlaceGroup(g, q)) visible += 1;
    });
  } else {
    // Sub-headings (A100 – A199) go with the list that follows them.
    section.querySelectorAll<HTMLUListElement>('ul').forEach((ul) => {
      const n = filterLinks(ul, q);
      visible += n;
      show(ul, n > 0);
      const prev = ul.previousElementSibling;
      if (prev instanceof HTMLElement && prev.tagName === 'H3') show(prev, n > 0);
    });
  }
  return show(section, visible > 0);
}

/** The pre-rendered lists (`data-list` of list.html): every road, place and area page. */
export type PrerenderedList = 'roads' | 'places' | 'areas';

/** The field's label per list: what can be typed there. */
export const FILTER_LABELS: Readonly<Record<PrerenderedList, string>> = {
  roads: 'Filter by road number',
  places: 'Filter by town or area',
  areas: 'Filter by area',
};

/** The line under the field when nothing is left. */
export function nothingFoundHtml(raw: string): string {
  return `Nothing found for “${esc(raw)}”.`;
}

export function mountListFilter(groupsEl: HTMLElement, label = 'Filter by road number or name'): void {
  if (groupsEl.querySelector('#list-filter')) return;
  const wrap = document.createElement('div');
  wrap.className = 'list-filter';
  wrap.innerHTML = `<label class="list-filter__label" for="list-filter">${esc(label)}</label>
    <input id="list-filter" class="list-filter__input" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false">
    <p class="list-filter__empty" role="status" hidden></p>`;
  groupsEl.prepend(wrap);
  const input = wrap.querySelector<HTMLInputElement>('input');
  const empty = wrap.querySelector<HTMLElement>('.list-filter__empty');
  const nav = groupsEl.querySelector<HTMLElement>('.letter-nav');
  if (!input || !empty) return;

  let timer: ReturnType<typeof setTimeout> | null = null;
  const apply = (): void => {
    const raw = input.value.trim();
    const q = normalizeText(raw).replace(/\s+/g, ' ');
    let visible = 0;
    groupsEl.querySelectorAll<HTMLElement>(':scope > section.list-group').forEach((section) => {
      if (filterSection(section, q)) visible += 1;
    });
    // The letter jumps point at sections that may be hidden now.
    if (nav) nav.hidden = q !== '';
    empty.hidden = visible > 0 || q === '';
    empty.innerHTML = empty.hidden ? '' : nothingFoundHtml(raw);
  };
  input.addEventListener('input', () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(apply, DEBOUNCE_MS);
  });
}
