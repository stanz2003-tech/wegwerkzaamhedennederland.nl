/**
 * Road numbers in England: motorways (M25), A roads (A14, A1081), B roads (B1234) and the
 * motorway stretches of an A road, written A1(M). A1 and A1(M) are different roads with
 * different pages (slugs a1 and a1-m, pipeline/static/roads.json), so the "(M)" is never dropped.
 *
 * Shared by the search box, the URL state, the filters and the road pages, so that "a1 (m)",
 * "A1(M)" and the slug "a1-m" all mean the same road everywhere.
 */
import type { RoadType } from './types';

/** "M25", "m 25", "A1(M)", "a1 (m)", "A0014" → groups: letter, number, "(M)". */
const ROAD_TEXT = /^([mab])\s*0*([1-9]\d{0,3})\s*(\(\s*m\s*\))?$/i;
/** A road page slug: "m25", "a1-m", "b1234". */
const ROAD_SLUG = /^([mab])([1-9]\d{0,3})(-m)?$/;

/** The road number in canonical form ("A1(M)", "M25"), or null when `text` is not one. */
export function parseRoadNumber(text: string | null | undefined): string | null {
  if (typeof text !== 'string') return null;
  const m = ROAD_TEXT.exec(text.trim());
  if (!m) return null;
  const letter = (m[1] ?? '').toUpperCase();
  // "M25(M)" is not a road: only an A road has motorway stretches.
  if (m[3] && letter !== 'A') return null;
  return `${letter}${m[2]}${m[3] ? '(M)' : ''}`;
}

/** The page slug of a road number: "A1(M)" → "a1-m", "M25" → "m25" (the same as `slugify`). */
export function roadSlug(road: string): string {
  return road.toLowerCase().replace(/\(m\)$/, '-m');
}

/** The road number of a page slug: "a1-m" → "A1(M)"; null for anything else. */
export function roadFromSlug(slug: string | null | undefined): string | null {
  if (typeof slug !== 'string') return null;
  const m = ROAD_SLUG.exec(slug.trim().toLowerCase());
  if (!m) return null;
  const letter = (m[1] ?? '').toUpperCase();
  if (m[3] && letter !== 'A') return null;
  return `${letter}${m[2]}${m[3] ? '(M)' : ''}`;
}

/** The road type of a canonical road number: an A road with "(M)" is a motorway. */
export function roadTypeOf(road: string): RoadType {
  if (road.startsWith('M') || road.endsWith('(M)')) return 'M';
  if (road.startsWith('A')) return 'A';
  if (road.startsWith('B')) return 'B';
  return 'lokaal';
}
