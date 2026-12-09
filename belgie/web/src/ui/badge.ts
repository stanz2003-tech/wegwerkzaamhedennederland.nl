/**
 * Road badge in the colours of Belgian signs: an E-number white on green, an A-number (motorway
 * without E-number) and an R-number (ring) white on motorway blue, an N-number white on the
 * lighter blue of the regional roads. Streets are neutral.
 *
 * Items without a road number (most of the data set — every street-level measure) get a neutral
 * glyph badge instead of a letter that means nothing on a sign.
 */
import { resolveRoadType } from '../data/road-type';
import type { RoadType } from '../data/types';
import { esc } from './format';
import { ICONS } from './icons';

export type BadgeKind = 'e' | 'a' | 'r' | 'n' | 'lokaal';

const KIND: Record<RoadType, BadgeKind> = { E: 'e', A: 'a', R: 'r', N: 'n', lokaal: 'lokaal' };

/** The data's road type decides; without one the road number does ("R1" → ring). */
export function badgeKind(road: string | null | undefined, roadType?: RoadType | null): BadgeKind {
  return KIND[resolveRoadType(road, roadType) ?? 'lokaal'];
}

/** Badge text: the road number as printed on signs, or "" when the item has no road number. */
export function badgeText(road: string | null | undefined): string {
  const r = (road ?? '').trim();
  return r.length > 6 ? r.slice(0, 6) : r;
}

/** Accessible name of the badge (it is the only content of the badge, so it needs one). */
export function badgeLabel(road: string | null | undefined, place?: string | null): string {
  const r = badgeText(road);
  if (r) return `Weg ${r}`;
  return place ? `Lokale weg in ${place}` : 'Lokale weg';
}

export interface BadgeOptions {
  size?: 'sm' | 'md' | 'xl';
  place?: string | null;
}

export function roadBadge(road: string | null | undefined, roadType: RoadType | null | undefined, opts: BadgeOptions = {}): string {
  const kind = badgeKind(road, roadType);
  const size = opts.size ?? 'md';
  const text = badgeText(road);
  const label = badgeLabel(road, opts.place);
  const classes = `badge badge--${kind} badge--${size}${text ? '' : ' badge--glyph'}`;
  return `<span class="${classes}" role="img" aria-label="${esc(label)}">${text ? esc(text) : ICONS.route}</span>`;
}
