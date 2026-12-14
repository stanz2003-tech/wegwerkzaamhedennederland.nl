/**
 * Road badge as on English signs: motorway = blue with white text, A road = green with yellow
 * text (primary route colours), B road = white with black text and a black border, a street or
 * unclassified road = slate. The colours live in styles/components.css (`.badge--m|a|b|lokaal`).
 *
 * Items without a road number (most of the data set — every street-level permit) get a neutral
 * glyph badge. They never show the first letter of the place name ("S" next to "… · Shrewsbury"),
 * which looks like a rendering bug and means nothing on a sign.
 */
import { parseRoadNumber, roadTypeOf } from '../data/road-number';
import type { RoadType } from '../data/types';
import { esc } from './format';
import { ICONS } from './icons';

export type BadgeKind = 'm' | 'a' | 'b' | 'lokaal';

/** Longest road number on a sign: "A1081(M)". */
const MAX_BADGE_CHARS = 8;

const KIND_OF_TYPE: Readonly<Record<RoadType, BadgeKind>> = { M: 'm', A: 'a', B: 'b', lokaal: 'lokaal' };

/**
 * The badge colour: the road number decides when it is one ("A1(M)" is signed as a motorway
 * even if a feed calls it an A road), else the road type, else a local road.
 */
export function badgeKind(road: string | null | undefined, roadType?: RoadType | null): BadgeKind {
  const number = parseRoadNumber(road);
  if (number) return KIND_OF_TYPE[roadTypeOf(number)];
  if (roadType && roadType in KIND_OF_TYPE) return KIND_OF_TYPE[roadType];
  return 'lokaal';
}

/** Badge text: the road number as printed on signs, or "" when the item has no road number. */
export function badgeText(road: string | null | undefined): string {
  const r = (road ?? '').trim();
  return r.length > MAX_BADGE_CHARS ? r.slice(0, MAX_BADGE_CHARS) : r;
}

/** Accessible name of the badge (it is the only content of the badge, so it needs one). */
export function badgeLabel(road: string | null | undefined, place?: string | null): string {
  const r = badgeText(road);
  if (r) return `Road ${r}`;
  return place ? `Local road in ${place}` : 'Local road';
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
