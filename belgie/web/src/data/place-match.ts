/**
 * Finding a gemeente or deelgemeente in the site's own list (the entity-page manifest), without
 * a request: by the start of its name, by a word in it, or, for a typing error, by the name
 * that is one or two letters away. Pure, so it is unit-tested in Node.
 */
import { normalizeText } from './filter';
import type { PlaceHit } from './place-hit';

export interface PlaceEntry {
  type: 'gemeente' | 'woonplaats';
  slug: string;
  name: string;
  /** The gemeente a deelgemeente lies in; null for a gemeente. */
  gemeente: string | null;
  lon?: number;
  lat?: number;
}

/** What `placeEntries` needs of the manifest (data/entity-pages.ts). */
export interface PlaceLists {
  gemeenten: readonly { slug: string; name: string; lon?: number; lat?: number }[];
  woonplaatsen: readonly { slug: string; name: string; gemeente: string | null; lon?: number; lat?: number }[];
}

/**
 * A name as people type it: no accents, no hyphens or apostrophes, "st" for "sint".
 * "Sint-Niklaas", "sint niklaas" and "St. Niklaas" are one key.
 */
export function placeKey(name: string): string {
  return normalizeText(name)
    .replace(/[-'’.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\bst\b/g, 'sint');
}

const coords = (e: { lon?: number; lat?: number }): { lon?: number; lat?: number } =>
  typeof e.lon === 'number' && typeof e.lat === 'number' ? { lon: e.lon, lat: e.lat } : {};

/** Gemeenten first, then deelgemeenten: a tie in a search goes to the gemeente. */
export function placeEntries(lists: PlaceLists): PlaceEntry[] {
  return [
    ...lists.gemeenten.map((g): PlaceEntry => ({ type: 'gemeente', slug: g.slug, name: g.name, gemeente: null, ...coords(g) })),
    ...lists.woonplaatsen.map((w): PlaceEntry => ({ type: 'woonplaats', slug: w.slug, name: w.name, gemeente: w.gemeente, ...coords(w) })),
  ];
}

/** A list entry as a hit; it carries its position only when the manifest has one. */
export function placeHitFromEntry(e: PlaceEntry): PlaceHit {
  const hit: PlaceHit = {
    kind: 'place',
    id: `local:${e.type}:${e.slug}`,
    name: e.name,
    type: e.type,
    label: e.name,
    gemeente: e.type === 'gemeente' ? e.name : e.gemeente,
  };
  if (e.lon === undefined || e.lat === undefined) return hit;
  return { ...hit, loc: { name: e.name, type: e.type, center: [e.lon, e.lat], bbox: null } };
}

/** Exact 100, at the start 60, at the start of a later word 40, anywhere 20 (from four letters). */
function nameScore(key: string, q: string): number {
  if (key === q) return 100;
  if (key.startsWith(q)) return 60;
  if (key.includes(` ${q}`)) return 40;
  return q.length >= 4 && key.includes(q) ? 20 : 0;
}

interface Scored {
  score: number;
  entry: PlaceEntry;
}

const byRank = (a: Scored, b: Scored): number =>
  b.score - a.score || Number(a.entry.type !== 'gemeente') - Number(b.entry.type !== 'gemeente') || a.entry.name.localeCompare(b.entry.name, 'nl');

/** The entries whose name matches the text, the best first. */
export function matchPlaces(entries: readonly PlaceEntry[], query: string, limit = 5): PlaceHit[] {
  const q = placeKey(query);
  if (q.length < 2) return [];
  const scored: Scored[] = [];
  for (const entry of entries) {
    const score = nameScore(placeKey(entry.name), q);
    if (score > 0) scored.push({ score, entry });
  }
  return scored
    .sort(byRank)
    .slice(0, limit)
    .map((s) => placeHitFromEntry(s.entry));
}

/**
 * How many single edits (a letter added, left out, replaced, or two swapped) turn `a` into `b`;
 * gives up and answers `max + 1` once it is more than `max`.
 */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, (before[j - 2] ?? 0) + 1);
      row.push(d);
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length] ?? max + 1;
}

/** One slip in a short name, two from six letters on. */
const TYPO_SHORT = 1;
const TYPO_LONG = 2;
const TYPO_LONG_FROM = 6;
const TYPO_MIN_CHARS = 4;

/**
 * The entries a mistyped name most likely means ("Mechlen" → Mechelen, "Antwerpn" → Antwerpen),
 * the closest first. Nothing for a text shorter than four letters: every short name is one
 * letter away from another one.
 */
export function guessPlaces(entries: readonly PlaceEntry[], query: string, limit = 4): PlaceHit[] {
  const q = placeKey(query);
  if (q.length < TYPO_MIN_CHARS) return [];
  const max = q.length >= TYPO_LONG_FROM ? TYPO_LONG : TYPO_SHORT;
  const scored: Scored[] = [];
  for (const entry of entries) {
    const d = editDistance(q, placeKey(entry.name), max);
    if (d > 0 && d <= max) scored.push({ score: -d, entry });
  }
  return scored
    .sort(byRank)
    .slice(0, limit)
    .map((s) => placeHitFromEntry(s.entry));
}
