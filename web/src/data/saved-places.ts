/**
 * "Bewaar deze plek" (2026-11-30, docs/groei-onderzoek-2026-11.md §2.5): a road, place, bridge or
 * tunnel page a reader saves, kept in their own browser (localStorage, like the theme) and shown
 * as "Jouw plekken" on every text page and on the map. No account and nothing sent to us.
 *
 * Pure: reading, writing and the row's order. What comes out of localStorage is not trusted: only
 * this site's own page addresses and a short name survive (ui/saved-places.ts writes them into the
 * page with textContent and a checked href). Unit-tested in web/test/saved-places.test.mjs.
 */

/** The localStorage key. The inline script in the head reads the same key (templates/partials/head-theme.html, index.html). */
export const SAVED_KEY = 'wegwerk:plekken';

/** Most places kept; saving one more drops the oldest. Six chips still fit two lines on a phone. */
export const MAX_SAVED = 6;

const MAX_NAME = 60;
const HREF_RE = /^\/(weg|gemeente|plaats|brug|tunnel)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const BADGES = new Set(['a', 'n', 's', 'e', 'lokaal']);

export interface SavedPlace {
  /** The page: "/weg/a28/", "/plaats/almkerk/", "/tunnel/coentunnel/". */
  href: string;
  /** What the chip says: "A28", "Almkerk". */
  name: string;
  /** Road sign class for a road ("a" → `badge badge--a`); absent for a place, bridge or tunnel. */
  badge?: string;
}

function clean(v: unknown): SavedPlace | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.href !== 'string' || !HREF_RE.test(o.href)) return null;
  const name = typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
  if (name === '') return null;
  return typeof o.badge === 'string' && BADGES.has(o.badge) ? { href: o.href, name, badge: o.badge } : { href: o.href, name };
}

/** The saved list from its stored text; [] for nothing, bad JSON or anything that is not ours. */
export function parseSaved(raw: string | null): SavedPlace[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: SavedPlace[] = [];
  for (const v of data) {
    const p = clean(v);
    if (p && !out.some((q) => q.href === p.href)) out.push(p);
    if (out.length === MAX_SAVED) break;
  }
  return out;
}

export function serializeSaved(list: readonly SavedPlace[]): string {
  return JSON.stringify(list);
}

export function isSaved(list: readonly SavedPlace[], href: string): boolean {
  return list.some((p) => p.href === href);
}

/** Saved → removed; not saved → first in a new list, the oldest dropped past MAX_SAVED. */
export function toggleSaved(list: readonly SavedPlace[], place: SavedPlace): SavedPlace[] {
  if (isSaved(list, place.href)) return list.filter((p) => p.href !== place.href);
  const p = clean(place);
  return p ? [p, ...list].slice(0, MAX_SAVED) : [...list];
}

/** The row on a page: every saved place except the page itself. */
export function otherSaved(list: readonly SavedPlace[], currentPath: string): SavedPlace[] {
  return list.filter((p) => p.href !== currentPath);
}

/** The chip's class: a road looks like its sign, the rest like the place chips of the quick-links row. */
export function chipClass(p: SavedPlace): string {
  return p.badge ? `badge badge--${p.badge}` : 'chip chip--gemeente';
}
