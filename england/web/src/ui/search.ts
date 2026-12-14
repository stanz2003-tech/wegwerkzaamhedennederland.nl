/**
 * Search box with a combobox dropdown. It offers, in this order of asking:
 *   - local item matches (index rows, loaded lazily on focus);
 *   - the page registry (/entity-pages.json): every place and area that has a page of its own;
 *   - postcodes.io for towns, villages and postcodes (debounced 200 ms, aborted on new input).
 * Keyboard navigable.
 *
 * The order of the dropdown is data/search-index.ts `orderOptions`: road, the place itself,
 * "Roadworks and closures", "Places", "Postcodes", "Filter the list by …". Group headings and the
 * no-result note are `role="presentation"` rows outside the options, so arrow keys and
 * aria-activedescendant skip them. A status line tells screen readers what Enter does and how many
 * suggestions there are.
 */
import { loadEntityPages, type EntityPages } from '../data/entity-pages';
import type { IndexItem } from '../data/index';
import {
  applyAlias,
  lookupPlace,
  normalizeRoadQuery,
  orderOptions,
  noResultText,
  roadFromName,
  searchLocal,
  searchRegistry,
  suggestPlaces,
  zoomForPlaceType,
  type LocalHit,
  type PlaceHit,
  type PlaceLocation,
  type SearchOption,
  type SearchRow,
} from '../data/search-index';
import { DEFAULT_VEHICLE_MODE, type VehicleMode } from '../data/verdict';
import { plural } from '../data/words';
import { roadBadge } from './badge';
import { CATEGORY_META } from './categories';
import { esc, whenLabel } from './format';
import { ICONS } from './icons';
import { listItemVerdict, modelFromIndexItem } from './list-item';
import { renderVerdictPill } from './verdict-pill';

export { roadFromName };

const DEBOUNCE_MS = 200;
const MIN_CHARS = 2;
/** Smallest height of the suggestion list above an on-screen keyboard (about two options). */
const LIST_MIN_PX = 120;
const LIST_GAP_PX = 8;
/** postcodes.io rows per call: places and postcodes are asked separately. */
const PLACE_ROWS = 5;
const POSTCODE_ROWS = 4;
/** Registry pages per kind: places and areas are matched separately. */
const REGISTRY_ROWS = 4;
/** Typo guesses asked for when nothing else was found. */
const FUZZY_ROWS = 4;
/** Local hits asked for: more than the three shown, so folding look-alikes leaves enough. */
const LOCAL_ROWS = 12;
/** How long a press on an option may take before its click (see the focusout handler). */
const PRESS_MS = 800;

/** The question the list answers, so a suggested item shows the verdict its list row shows. */
export interface SearchContext {
  mode: VehicleMode;
  at: number;
  window?: { from: number; to: number };
}

export interface SearchCallbacks {
  /** Lazily provides the local index rows (cached by the caller). */
  localItems(): Promise<readonly IndexItem[]>;
  onPickItem(hit: LocalHit): void;
  /**
   * A place, area or postcode was chosen. `loc` is where it lies, null when that is not known (a
   * registry page carries no position; a failed lookup): a place or area then still enters place
   * mode, it only cannot frame the map.
   */
  onPickPlace(loc: PlaceLocation | null, zoom: number, hit: PlaceHit): void;
  /** A road number was chosen: enter road mode. */
  onPickRoad?(road: string): void;
  /** Enter without a highlighted option → filter the list on the text. */
  onQuery(query: string): void;
  onFocus?(): void;
  /** Vehicle and moment of the list (default: car, now). */
  context?(): SearchContext;
}

export interface SearchBox {
  root: HTMLElement;
  setQuery(q: string): void;
  focus(): void;
  /** Picks a place exactly as the dropdown does (the list's "Did you mean …?" button). */
  pickPlace(hit: PlaceHit): void;
}

/** How postcodes.io names a settlement type, as a reader says it. */
const SETTLEMENT_WORD: Readonly<Record<string, string>> = {
  city: 'city',
  town: 'town',
  village: 'village',
  hamlet: 'hamlet',
  'suburban area': 'suburb',
};

/** "town", "suburb"; "place" for a page without a settlement type. */
export function settlementWord(placeType: string | null): string {
  return SETTLEMENT_WORD[placeType ?? ''] ?? 'place';
}

/** "town · Kent", "area · South East", "postcode": the grey line under a place suggestion. */
export function placeSub(o: Pick<PlaceHit, 'type' | 'placeType' | 'gemeente' | 'region'>): string {
  if (o.type === 'woonplaats') {
    const kind = settlementWord(o.placeType);
    return o.gemeente ? `${kind} · ${o.gemeente}` : kind;
  }
  if (o.type === 'gemeente') return o.region ? `area · ${o.region}` : 'area';
  return 'postcode';
}

/** Verdict pill + when ("2 hr left" / "starts Mon 28 Sep 07:00") + the category in grey. */
function itemSub(o: LocalHit, ctx: SearchContext, now: number): string {
  const verdict = listItemVerdict(modelFromIndexItem(o.item), now, { mode: ctx.mode, at: ctx.at, ...(ctx.window ? { window: ctx.window } : {}) });
  const when = whenLabel({ start: o.item.start, end: o.item.end }, now);
  const place = o.woonplaats ?? o.gemeente;
  const extra = [CATEGORY_META[o.cat].label, ...(place && !o.title.includes(place) ? [place] : [])];
  // One text run for when + category, so a wrapped line never starts with a stray "·".
  return `${renderVerdictPill(verdict, { size: 'sm' })}<span class="search__when">${esc(when)} <span class="search__cat">· ${esc(extra.join(' · '))}</span></span>`;
}

/**
 * The local hits as suggestion rows. A search for a busy road listed the same title with the
 * same verdict three times (Dutch review 2026-10-16). So:
 *   - hits that would read exactly the same (road, title, verdict, when, category, place) are one
 *     row, the best-scored one standing for the others;
 *   - among equal scores every name comes once before its repeats, so the three rows shown name
 *     three places where there are three. A repeat that differs in when or verdict keeps its own
 *     row further down: its when-text tells it apart.
 */
export function distinctRows(hits: readonly LocalHit[], ctx: SearchContext, now: number): LocalHit[] {
  const seenRow = new Set<string>();
  const seenName = new Set<string>();
  const rows: { hit: LocalHit; repeat: boolean }[] = [];
  for (const o of hits) {
    const verdict = listItemVerdict(modelFromIndexItem(o.item), now, { mode: ctx.mode, at: ctx.at, ...(ctx.window ? { window: ctx.window } : {}) });
    const when = whenLabel({ start: o.item.start, end: o.item.end }, now);
    const name = `${o.road ?? ''}|${o.title}`;
    const key = [name, verdict.level, verdict.label, when, o.cat, o.woonplaats ?? o.gemeente ?? ''].join('|');
    if (seenRow.has(key)) continue;
    seenRow.add(key);
    rows.push({ hit: o, repeat: seenName.has(name) });
    seenName.add(name);
  }
  // Stable: the score order of searchLocal stays; only a repeat steps behind new names of its score.
  return rows.sort((a, b) => b.hit.score - a.hit.score || Number(a.repeat) - Number(b.repeat)).map((r) => r.hit);
}

function renderOption(o: SearchOption, i: number, active: boolean, ctx: SearchContext, now: number): string {
  const base = `role="option" id="search-opt-${i}" data-i="${i}" aria-selected="${active ? 'true' : 'false'}" class="search__opt${active ? ' is-active' : ''}"`;
  if (o.kind === 'query') {
    return `<li ${base} data-kind="query">${ICONS.search}<span class="search__opt-main">Filter the list by “${esc(o.query)}”</span></li>`;
  }
  if (o.kind === 'road') {
    return `<li ${base} data-kind="road">${roadBadge(o.road, null, { size: 'sm' })}<span class="search__opt-main">Only the ${esc(o.road)}: can I get through?</span><span class="search__opt-sub">road</span></li>`;
  }
  if (o.kind === 'item') {
    const place = o.woonplaats ?? o.gemeente;
    return `<li ${base} data-kind="item">${roadBadge(o.road, o.roadType, { size: 'sm', place })}<span class="search__opt-main">${esc(o.title)}</span><span class="search__opt-sub search__opt-sub--item">${itemSub(o, ctx, now)}</span></li>`;
  }
  const main = o.didYouMean ? `Did you mean ${o.label}?` : o.label;
  return `<li ${base} data-kind="place"${o.didYouMean ? ' data-did-you-mean' : ''}>${ICONS.mapPin}<span class="search__opt-main">${esc(main)}</span><span class="search__opt-sub">${esc(placeSub(o))}</span></li>`;
}

function renderRow(r: SearchRow, options: readonly SearchOption[], active: number, ctx: SearchContext, now: number): string {
  if (r.kind === 'heading') return `<li role="presentation" class="search__group">${esc(r.label)}</li>`;
  if (r.kind === 'note') return `<li role="presentation" class="search__note">${ICONS.info}<span>${esc(r.text)}</span></li>`;
  const o = options[r.index];
  return o ? renderOption(o, r.index, r.index === active, ctx, now) : '';
}

/** What a screen reader hears once the suggestions are there. */
export function statusText(options: readonly SearchOption[], active: number, query: string): string {
  const chosen = active >= 0 ? options[active] : undefined;
  if (options.length === 0) return noResultText(query);
  const others = options.length > 1 ? ' Press the down arrow for other suggestions.' : '';
  if (chosen?.kind === 'road') return `Enter: show only the ${chosen.road}.${others}`;
  if (chosen?.kind === 'place' && chosen.didYouMean) return `Did you mean ${chosen.label}? Press Enter to choose it.${others}`;
  if (chosen?.kind === 'place') return `Enter: show ${chosen.label}.${others}`;
  return `${plural(options.length, 'suggestion')}, press the down arrow to choose.`;
}

/** Places and areas with a page of their own whose name matches the query (no network). */
export function registryHits(pages: EntityPages | null, query: string): PlaceHit[] {
  if (!pages) return [];
  const places = pages.allPlaces().map((w) => ({ slug: w.slug, name: w.name, parent: w.gemeente }));
  const areas = pages.allAreas().map((g) => ({ slug: g.slug, name: g.name, parent: g.region }));
  return [...searchRegistry(places, query, 'woonplaats', REGISTRY_ROWS), ...searchRegistry(areas, query, 'gemeente', REGISTRY_ROWS)];
}

const SEARCH_MARKUP = `<form class="search__form" role="search" autocomplete="off">
      <label class="sr-only" for="search-input">Search for a road, place, postcode or notice</label>
      <span class="search__icon" aria-hidden="true">${ICONS.search}</span>
      <input id="search-input" class="search__input" type="search" name="q" placeholder="Search for a road or place" role="combobox" aria-expanded="false" aria-controls="search-listbox" aria-autocomplete="list" aria-haspopup="listbox" enterkeyhint="search" spellcheck="false">
      <button type="button" class="search__clear" aria-label="Clear search" hidden>${ICONS.x}</button>
      <ul id="search-listbox" class="search__list" role="listbox" aria-label="Suggestions" tabindex="-1" hidden></ul>
      <span class="sr-only" role="status" id="search-status"></span>
    </form>`;

export function mountSearch(root: HTMLElement, cb: SearchCallbacks): SearchBox {
  root.classList.add('search');
  root.innerHTML = SEARCH_MARKUP;
  const form = root.querySelector<HTMLFormElement>('form');
  const input = root.querySelector<HTMLInputElement>('input');
  const clear = root.querySelector<HTMLButtonElement>('.search__clear');
  const list = root.querySelector<HTMLUListElement>('ul');
  const status = root.querySelector<HTMLElement>('#search-status');
  if (!form || !input || !clear || !list || !status) throw new Error('search markup missing');

  let options: SearchOption[] = [];
  let rows: SearchRow[] = [];
  let active = -1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let controller: AbortController | null = null;
  let localPromise: Promise<readonly IndexItem[]> | null = null;
  let requestSeq = 0;
  /** The text the options on screen belong to. */
  let shownFor = '';

  const context = (): SearchContext => cb.context?.() ?? { mode: DEFAULT_VEHICLE_MODE, at: Date.now() };

  const getLocal = (): Promise<readonly IndexItem[]> => {
    if (!localPromise) {
      localPromise = cb.localItems().catch(() => {
        localPromise = null;
        return [] as readonly IndexItem[];
      });
    }
    return localPromise;
  };

  /**
   * On a phone the on-screen keyboard covers the lower part of the layout viewport, and the
   * suggestions under the input landed right under it. The visual viewport is what is really
   * left: cap the list to the room between the input and the keyboard.
   */
  const fitToKeyboard = (): void => {
    const vv = window.visualViewport;
    if (!vv || list.hidden) return;
    const room = vv.height + vv.offsetTop - input.getBoundingClientRect().bottom - LIST_GAP_PX;
    // Never taller than the stylesheet allows (components.css), only shorter.
    list.style.maxHeight = `min(60vh, 420px, ${Math.max(LIST_MIN_PX, Math.round(room))}px)`;
  };
  window.visualViewport?.addEventListener('resize', fitToKeyboard);
  window.visualViewport?.addEventListener('scroll', fitToKeyboard);

  const close = (): void => {
    requestSeq += 1; // a search still in flight must not reopen the list
    list.hidden = true;
    list.style.removeProperty('max-height');
    list.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    status.textContent = '';
    options = [];
    rows = [];
    active = -1;
    shownFor = '';
  };

  const render = (): void => {
    if (rows.length === 0) {
      close();
      return;
    }
    const ctx = context();
    const now = Date.now();
    list.innerHTML = rows.map((r) => renderRow(r, options, active, ctx, now)).join('');
    list.hidden = false;
    fitToKeyboard();
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `search-opt-${active}`);
    else input.removeAttribute('aria-activedescendant');
  };

  const pickPlace = (o: PlaceHit): void => {
    input.value = o.label;
    clear.hidden = false;
    close();
    controller?.abort();
    controller = new AbortController();
    const zoomOf = (loc: PlaceLocation | null): number => zoomForPlaceType(loc?.type ?? o.placeType ?? o.type);
    lookupPlace(o.id, controller.signal)
      .then((loc) => cb.onPickPlace(loc, zoomOf(loc), o))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        cb.onPickPlace(null, zoomOf(null), o);
      });
  };

  const pick = (o: SearchOption): void => {
    if (o.kind === 'query') {
      cb.onQuery(o.query);
      close();
      return;
    }
    if (o.kind === 'road') {
      input.value = o.road;
      close();
      cb.onPickRoad?.(o.road);
      return;
    }
    if (o.kind === 'item') {
      input.value = o.title;
      cb.onPickItem(o);
      close();
      return;
    }
    pickPlace(o);
  };

  const search = async (typed: string): Promise<void> => {
    const seq = ++requestSeq;
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    // "Hull" → "Kingston upon Hull" before anything is asked.
    const q = applyAlias(typed);
    const none = (): PlaceHit[] => [];
    // The page registry first (it knows the pages), postcodes.io after it for everything else.
    const [local, registry, places, postcodes] = await Promise.all([
      getLocal().then((items) => distinctRows(searchLocal(items, q, LOCAL_ROWS), context(), Date.now())),
      loadEntityPages().then((pages) => registryHits(pages, q)),
      suggestPlaces(q, signal, PLACE_ROWS, 'places').catch(none),
      suggestPlaces(q, signal, POSTCODE_ROWS, 'postcodes').catch(none),
    ]);
    if (seq !== requestSeq) return;
    const road = cb.onPickRoad ? normalizeRoadQuery(typed) : null;
    // Nothing at all: one retry for a typo, for "Shrewsbry" → "Did you mean Shrewsbury?".
    const empty = !road && local.length + registry.length + places.length + postcodes.length === 0;
    const fuzzy = empty ? await suggestPlaces(q, signal, FUZZY_ROWS, 'towns', true).catch(none) : [];
    if (seq !== requestSeq) return;
    // Tabbed away while postcodes.io answered: do not open a list over whatever has the focus now.
    if (document.activeElement !== input) return;
    const ordered = orderOptions({ query: q, road, places: [...registry, ...places], local, postcodes, fuzzy });
    options = ordered.options;
    rows = ordered.rows;
    active = ordered.active;
    render();
    shownFor = typed;
    status.textContent = statusText(options, active, typed);
  };

  input.addEventListener('input', () => {
    const q = input.value.trim();
    clear.hidden = q.length === 0;
    if (timer) clearTimeout(timer);
    if (q.length < MIN_CHARS) {
      close();
      if (q.length === 0) cb.onQuery('');
      return;
    }
    timer = setTimeout(() => void search(q), DEBOUNCE_MS);
  });

  input.addEventListener('focus', () => {
    void getLocal();
    cb.onFocus?.();
    if (input.value.trim().length >= MIN_CHARS && options.length === 0) void search(input.value.trim());
  });

  /** Enter: the highlighted option, or the text as a list filter. */
  const choose = (): void => {
    const chosen = active >= 0 ? options[active] : undefined;
    if (chosen) pick(chosen);
    else {
      cb.onQuery(applyAlias(input.value.trim()));
      close();
    }
  };

  const onArrow = (e: KeyboardEvent): void => {
    if (options.length === 0) return;
    e.preventDefault();
    const dir = e.key === 'ArrowDown' ? 1 : -1;
    active = (active + dir + options.length) % options.length;
    render();
    document.getElementById(`search-opt-${active}`)?.scrollIntoView({ block: 'nearest' });
  };

  const onEscape = (e: KeyboardEvent): void => {
    if (!list.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (input.value) {
      e.preventDefault();
      e.stopPropagation();
      input.value = '';
      clear.hidden = true;
      cb.onQuery('');
    }
  };

  const onEnter = (e: KeyboardEvent): void => {
    e.preventDefault();
    if (timer) clearTimeout(timer);
    const typed = input.value.trim();
    // Typed faster than the debounce: the options on screen belong to an earlier text ("M2"
    // while "M25" is in the box). Answer the text as it is now.
    if (typed.length >= MIN_CHARS && typed !== shownFor) {
      void search(typed).then(() => {
        if (shownFor === typed) choose();
      });
      return;
    }
    choose();
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') onArrow(e);
    else if (e.key === 'Escape') onEscape(e);
    else if (e.key === 'Enter') onEnter(e);
  });

  form.addEventListener('submit', (e) => e.preventDefault());

  list.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
  // Should a browser still move the focus on a tap, the focusout below must not empty the list
  // before the click arrives: options are not focusable, so relatedTarget is null then.
  let pressing = false;
  list.addEventListener('pointerdown', () => {
    pressing = true;
    window.setTimeout(() => (pressing = false), PRESS_MS);
  });
  list.addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    const o = li ? options[Number(li.dataset.i)] : undefined;
    if (o) pick(o);
  });

  clear.addEventListener('click', () => {
    input.value = '';
    clear.hidden = true;
    close();
    cb.onQuery('');
    input.focus();
  });

  // Tab out of the box closes the list, so it never covers the control that got the focus.
  // Also when the focus only moves to the clear button: the options are reached with the arrow
  // keys, so a Tab means "done here". The list itself has tabindex -1: Chrome makes a scrolling
  // box keyboard-focusable, which put the open list in the Tab order behind the clear button.
  root.addEventListener('focusout', (e) => {
    if (pressing) return;
    if (!(e.relatedTarget instanceof Node) || !list.contains(e.relatedTarget)) close();
  });

  document.addEventListener('click', (e) => {
    if (e.target instanceof Node && !root.contains(e.target)) close();
  });

  return {
    root,
    setQuery(q) {
      input.value = q;
      clear.hidden = q.length === 0;
    },
    focus() {
      input.focus();
    },
    pickPlace,
  };
}
