/**
 * Shared boot for the generated SEO pages (road / place / bridge / list / static): topbar with
 * theme toggle and live pill, footer cookie link, ad slots, analytics, and the "bijgewerkt"
 * stamp. Everything is defensive: a page must keep working (pre-rendered) when data or a
 * single widget fails, so nothing here throws.
 */
import { mountSavedPlaces } from './saved-places';
import { loadMeta } from '../data/load';
import { toMs } from '../data/time';
import { slugify, type Meta } from '../data/types';
import { linkableDetails } from './open-rows';
import { holdAdsUntil, mountAds, wireCmpLinks } from './ads';
import { mountAnalytics } from './analytics';
import { mountEmbed } from './embed-bar';
import { fmtDayTime } from './format';
import { BLOCKS_OF_NOW, blocksToWarn, oldPageText, renderOldPage, renderStaleBanner } from './stale-banner';
import { showToast } from './toast';
import { hydrateLivePill, liveStatusFromMeta, mountTopbar, staleDataLabel, type LiveStatus, type Topbar } from './topbar';

const NO_CMP_TEXT = 'Op deze pagina staan geen advertenties, dus er zijn ook geen advertentiecookies om in te stellen.';

export interface PageBoot {
  /** Null when the header markup is missing (should not happen; the page still works). */
  topbar: Topbar | null;
  /** Resolves with meta.json, or null when it could not be loaded. Never rejects. */
  meta: Promise<Meta | null>;
  /**
   * The page's own start-up (data, answer, map): the AdSense script waits until it has settled
   * (ui/ad-loader.ts) so it never competes with the answer. Call it right away with `main()`;
   * a failure is logged here, as an unhandled rejection was before.
   */
  adsAfter(work: Promise<unknown>): void;
}

/** Mounts the shared chrome and starts loading meta.json. Safe to call once per page. */
export function bootPage(): PageBoot {
  const openedAt = Date.now();
  mountEmbed();
  let topbar: Topbar | null = null;
  try {
    topbar = mountTopbar();
  } catch (err) {
    console.warn('[wegwerk] topbar niet gemonteerd:', err instanceof Error ? err.message : String(err));
  }

  try {
    mountAds();
  } catch (err) {
    console.warn('[wegwerk] advertentieslots niet gevuld:', err instanceof Error ? err.message : String(err));
  }

  wireCmpLinks(() => showToast(NO_CMP_TEXT));
  mountAnalytics();
  wireDetailsDeepLinks();
  mountSavedPlaces();

  const meta: Promise<Meta | null> = topbar
    ? hydrateLivePill(topbar)
    : loadMeta().then(
        (m) => m,
        () => null,
      );

  void meta.then((m) => {
    showStaleBanner(m);
    watchPageAge(m, openedAt, topbar);
  });
  const adsAfter = (work: Promise<unknown>): void => {
    holdAdsUntil(
      work.catch((err: unknown) => {
        console.error('[wegwerk] pagina niet volledig opgebouwd:', err);
      }),
    );
  };
  return { topbar, meta, adsAfter };
}

/** "20:17" when the loaded data is stale (for the answer card's "nu"); undefined otherwise. */
export function dataAsOfLabel(meta: Meta | null): string | undefined {
  return meta ? staleDataLabel(liveStatusFromMeta(meta)) : undefined;
}

/**
 * The stale-data warning directly above what the page says of this moment, the same banner the map
 * shows. A page without it (an article) has nothing to qualify and keeps the pill.
 */
function showStaleBanner(meta: Meta | null): void {
  const status: LiveStatus = meta ? liveStatusFromMeta(meta) : { kind: 'error' };
  const host = staleHost(blocksToWarn(status.kind));
  if (host) renderStaleBanner(host, status);
}

/** The place directly above the answer or the list for what the reader must know about the data; null on a page without. */
function staleHost(blocks = BLOCKS_OF_NOW): HTMLElement | null {
  const block = document.querySelector<HTMLElement>(blocks);
  if (!block?.parentElement) return null;
  const known = document.querySelector<HTMLElement>('[data-stale]');
  if (known) return known;
  const host = document.createElement('div');
  host.className = 'entity-stale';
  host.dataset.stale = '';
  host.hidden = true;
  block.parentElement.insertBefore(host, block);
  return host;
}

/**
 * A page keeps the data it was opened with, unlike the map. Whoever comes back to it after half an hour
 * reads from when it is: /plaats/ijzendijke/ still said "nu" and green while the Markt was shut.
 */
function watchPageAge(meta: Meta | null, openedAt: number, topbar: Topbar | null): void {
  const check = (): void => {
    const text = oldPageText(meta?.generated, openedAt);
    if (text === null) return;
    if (meta) topbar?.setLive({ kind: 'stale', generated: meta.generated });
    const host = staleHost();
    if (host) renderOldPage(host, text, () => window.location.reload());
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  // Back from another page: the browser shows the page as it was left.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) check();
  });
}

/* ------------------------- deep links into the FAQ ------------------------- */

/** Gives every `<details>` a stable id derived from its summary, so it can be linked to. */
function ensureDetailsIds(): void {
  const used = new Set<string>();
  linkableDetails(document.querySelectorAll<HTMLDetailsElement>('main details')).forEach((d) => {
    if (d.id) {
      used.add(d.id);
      return;
    }
    const base = slugify(d.querySelector('summary')?.textContent ?? '').slice(0, 60);
    if (!base) return;
    let id = base;
    let n = 2;
    while (used.has(id) || document.getElementById(id)) id = `${base}-${n++}`;
    used.add(id);
    d.id = id;
  });
}

/** Opens the `<details>` the hash points at (or that contains the target) and scrolls to it. */
function openFromHash(): void {
  const raw = window.location.hash.slice(1);
  if (!raw) return;
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // A malformed escape sequence: use the hash as it is.
  }
  const target = document.getElementById(id);
  if (!target) return;
  const own = target.closest('details') ?? target.querySelector('details');
  if (own instanceof HTMLDetailsElement) own.open = true;
  for (let el = target.parentElement; el; el = el.parentElement) {
    if (el instanceof HTMLDetailsElement) el.open = true;
  }
  target.scrollIntoView({ block: 'start' });
}

/** Reflects an opened item in the URL so the reader can copy the link to it. */
function trackOpenState(): void {
  linkableDetails(document.querySelectorAll<HTMLDetailsElement>('main details[id]')).forEach((d) => {
    d.addEventListener('toggle', () => {
      if (!d.open) return;
      const next = `#${d.id}`;
      if (window.location.hash !== next) window.history.replaceState(null, '', next);
    });
  });
}

/**
 * Makes the FAQ blocks on every page type addressable: `/weg/a2/#is-de-a2-dit-weekend-dicht`
 * opens that question. Static content pages use plain headings and are unaffected.
 */
export function wireDetailsDeepLinks(): void {
  ensureDetailsIds();
  openFromHash();
  trackOpenState();
  window.addEventListener('hashchange', openFromHash);
}

/**
 * Fills the `<time>` elements that show when the data was last refreshed
 * (`#entity-updated` on entity pages, `#list-updated` on list pages).
 * Leaves the pre-rendered build date in place when meta is unavailable.
 */
export function stampUpdated(meta: Meta | null): void {
  if (!meta) return;
  const ms = toMs(meta.generated);
  if (!Number.isFinite(ms)) return;
  for (const id of ['entity-updated', 'list-updated']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.textContent = fmtDayTime(ms);
    el.setAttribute('datetime', meta.generated);
  }
}

/** A `data-*` attribute of `<body>`, trimmed; undefined when absent or empty. */
export function bodyAttr(name: string): string | undefined {
  const v = document.body.dataset[name];
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

/** Sets the text of an element by id when it exists. */
export function setText(id: string, text: string): void {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

/**
 * Shows or hides the empty state (`#entity-empty` / `#list-empty`). Its text waits in the
 * element's `data-empty` (written by the build) and only becomes page text when the live data is
 * empty: as hidden text in the HTML, crawlers that run no script read "Geen meldingen" as a fact.
 */
export function setEmptyVisible(id: string, visible: boolean): void {
  const el = document.getElementById(id);
  if (!el) return;
  if (visible && el.childElementCount === 0 && el.dataset.empty) el.innerHTML = el.dataset.empty;
  el.hidden = !visible;
}

/**
 * Starts the list of a road or place page: the skeleton, unless the build already wrote the
 * snapshot of the morning's data into it (`data-snapshot`); that stays until the live list
 * replaces it.
 */
export function startEntityList(listEl: HTMLElement | null, renderSkeleton: (el: HTMLElement) => void): void {
  if (listEl && !listEl.hasAttribute('data-snapshot')) renderSkeleton(listEl);
}

/**
 * The data could not be loaded: the notice replaces the skeleton, or stands above the snapshot,
 * which still says which moment it describes.
 */
export function showListNotice(listEl: HTMLElement | null, text: string, renderNotice: (el: HTMLElement, text: string) => void): void {
  if (!listEl) return;
  if (!listEl.hasAttribute('data-snapshot')) {
    renderNotice(listEl, text);
    return;
  }
  const holder = document.createElement('div');
  renderNotice(holder, text);
  listEl.prepend(...Array.from(holder.childNodes));
}
