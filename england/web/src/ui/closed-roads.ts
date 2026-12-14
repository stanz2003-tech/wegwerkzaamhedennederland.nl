/**
 * "Motorways closed now: [M1] [M25] …" — at national zoom the map panel names the motorways on
 * which something is closed, instead of a count sentence ("In view: 2,604 places closed, …").
 * Every badge links to that road's page; without a known page it is a button that opens road
 * mode with the answer for that road.
 *
 * Built from the answer the panel already computed for the view (same mode and moment), so a
 * road is named exactly when one of its relevant items there is "dicht" or "rijbaan". When no
 * motorway qualifies the block stays empty: silence here is no claim that the roads are open.
 */
import type { AnsweredItem } from '../data/forecast';
import { roadKey } from '../data/entity';
import { parseRoadNumber, roadTypeOf } from '../data/road-number';
import { VERDICT_META, type VerdictLevel } from '../data/verdict';
import { roadBadge } from './badge';
import { closedMotorwaysLead } from './copy';
import { esc } from './format';

/** At most this many badges; more would be a list, and the list is right under it. */
export const MAX_CLOSED_ROADS = 8;
/** Below this zoom level the view is a region or more of England: name the motorways. */
export const NATIONAL_ZOOM = 8;

export interface ClosedRoad {
  /** Normalised road number ("M25", "A1(M)"). */
  road: string;
  level: Extract<VerdictLevel, 'dicht' | 'rijbaan'>;
}

/** A motorway, A(M) stretches included: by road number first, then by the item's road type. */
function isMotorway(x: AnsweredItem): boolean {
  const p = x.item.f.properties;
  const number = parseRoadNumber(p.road);
  if (number) return roadTypeOf(number) === 'M';
  return p.roadType === 'M';
}

const roadNumber = (r: string): number => Number.parseInt(r.slice(1), 10) || 0;

/** Motorways with a closure among `items`, "Road closed" first, then by number. */
export function closedMotorways(items: readonly AnsweredItem[], max = MAX_CLOSED_ROADS): ClosedRoad[] {
  const worst = new Map<string, ClosedRoad['level']>();
  for (const x of items) {
    const level = x.verdict.level;
    if (level !== 'dicht' && level !== 'rijbaan') continue;
    if (!isMotorway(x)) continue;
    const road = roadKey(x.item.f.properties.road);
    if (!road) continue;
    if (worst.get(road) !== 'dicht') worst.set(road, level);
  }
  return [...worst.entries()]
    .map(([road, level]) => ({ road, level }))
    .sort((a, b) => (a.level === b.level ? roadNumber(a.road) - roadNumber(b.road) || a.road.localeCompare(b.road) : a.level === 'dicht' ? -1 : 1))
    .slice(0, max);
}

function badgeItem(r: ClosedRoad, href: string | null): string {
  const verdict = `${r.road}: ${VERDICT_META[r.level].label.toLowerCase()}.`;
  const badge = roadBadge(r.road, 'M', { size: 'md' });
  if (href) {
    const name = `${verdict} Go to the ${r.road} page`;
    return `<li><a class="closed-roads__btn" href="${esc(href)}" data-level="${r.level}" aria-label="${esc(name)}" title="${esc(name)}">${badge}</a></li>`;
  }
  const name = `${verdict} Show the answer for the ${r.road}`;
  return `<li><button type="button" class="closed-roads__btn" data-road="${esc(r.road)}" data-level="${r.level}" aria-label="${esc(name)}" title="${esc(name)}">${badge}</button></li>`;
}

/**
 * Fills `el` with the lead and the badges, or hides it. Returns the sentence a screen reader
 * hears after a user action ("Motorways closed now: M1, M25."), or null when hidden.
 * `hrefOf` gives a road's page (with the map's moment): the badge is then a link straight to it.
 * Without a page (or before the manifest has arrived) the badge stays the button that opens road
 * mode on the map (main.ts).
 */
export function renderClosedRoads(
  el: Pick<HTMLElement, 'hidden' | 'innerHTML'>,
  roads: readonly ClosedRoad[],
  whenLabel: string,
  more: boolean,
  hrefOf?: (road: string) => string | null,
): string | null {
  if (roads.length === 0) {
    el.hidden = true;
    el.innerHTML = '';
    return null;
  }
  const lead = closedMotorwaysLead(whenLabel);
  const buttons = roads.map((r) => badgeItem(r, hrefOf?.(r.road) ?? null)).join('');
  el.hidden = false;
  el.innerHTML = `<p class="closed-roads__lead" id="closed-roads-lead">${esc(lead)}</p><ul class="closed-roads__list" aria-labelledby="closed-roads-lead">${buttons}${more ? '<li class="closed-roads__more">and more</li>' : ''}</ul>`;
  return `${lead} ${roads.map((r) => r.road).join(', ')}${more ? ' and more' : ''}.`;
}
