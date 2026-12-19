/**
 * What a road, area, place or street page shows before its script has run: the answer card for
 * "now", the count and the first rows of the list, computed at build time from the same data file
 * the page loads (roads/<slug>.json, gemeenten/<area>.json) with the same functions the page uses.
 *
 * Search engines and AI crawlers read the HTML as served; without this it would hold no roadworks
 * at all, only template text. Every snapshot names the moment of its data, so it never passes for
 * the live state. Pure, no DOM; the page script replaces it with the live answer and list.
 */
import { answerFor, type AnswerSubject } from '../data/answer';
import { splitForEntity } from '../data/entity';
import { indexItemFromFeature } from '../data/entity-file';
import type { ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import type { ItemDetail, RoadType } from '../data/types';
import { DEFAULT_VEHICLE_MODE } from '../data/verdict';
import { cardHeadline, renderAnswerCard } from './answer-card';
import { renderSectionsHtml, type EntityListOptions } from './entity-list';
import { entitySections } from './entity-sections';
import { esc, plural } from './format';
import { mapContextQuery } from './map-link';

/** Rows in the HTML: enough to name the streets, few enough to keep the page light. */
export const SNAPSHOT_ROWS = 20;

/** The days ahead every page lists, as its stamp says. */
const LOOKAHEAD_DAYS = 30;

export interface SnapshotInput {
  items: readonly ForecastItem[];
  subject: AnswerSubject;
  roadType?: RoadType | null;
  now: number;
  /** `Meta.horizon.until` in ms, when known. */
  horizonMs?: number;
  /** The moment of the data, as people read it: "Mon 20 Oct 06:41". */
  asOf: string;
  /**
   * How the stamp names the subject when the bare name is not enough: a street page passes its
   * street with its place ("Wyle Cop in Shrewsbury"), and the stamp counts the notices "on" it.
   * The card keeps the bare name, as the page script's card does. Omit for roads, areas and places.
   */
  subjectLabel?: string;
  /** Where "view them on the map" points. */
  mapHref: string;
  limit?: number;
}

export interface EntitySnapshot {
  /** The answer card, as the page renders it for "now". */
  answerHtml: string;
  /** Stamp + sections + "And N more notices" line, for `#entity-list`. */
  listHtml: string;
  /** Notices active now plus planned in the next 30 days (all traffic). */
  count: number;
  /**
   * The part of `count` that stays for a while: works, closures, events and other measures. An
   * incident is gone within the hour, and a page that holds nothing else has no content of its own
   * to put an advertisement next to (the same rule as scripts/lib/activity.mjs).
   */
  lasting: number;
  /** The card's headline: "Closed clockwise between Jct 2 and Jct 3", "No disruption". */
  headline: string;
  /**
   * Who published the notices counted in `count` (`src`, as published), most first. The pages
   * answer "Who reported the work?" with it instead of a sentence that read the same everywhere.
   */
  authorities: readonly Authority[];
}

export interface Authority {
  name: string;
  count: number;
}

/** Categories that stay for a while; incidents come and go. */
const LASTING_CATEGORIES: ReadonlySet<string> = new Set(['werk', 'afsluiting', 'evenement', 'overig']);

/** Publishers of the given notices with their number, most first, then by name. */
export function authoritiesOf(items: readonly ForecastItem[], ids: ReadonlySet<string>): Authority[] {
  const tally = new Map<string, number>();
  for (const it of items) {
    if (!ids.has(it.f.properties.id)) continue;
    const name = (it.f.properties.src ?? '').trim();
    if (name) tally.set(name, (tally.get(name) ?? 0) + 1);
  }
  return [...tally].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en-GB'));
}

/** "on the M25", "on Wyle Cop in Shrewsbury", "in Kent", "in Shrewsbury". */
export function snapshotWhere(subject: AnswerSubject, subjectLabel?: string): string {
  if (subject.kind === 'road') return `on the ${subject.name}`;
  if (subject.kind === 'street') return `on ${subjectLabel ?? subject.name}`;
  return `in ${subjectLabel ?? subject.name}`;
}

/** The dated line above the list, so the HTML never passes for the live state. */
function stampText(count: number, where: string, asOf: string): string {
  return count === 0
    ? `As of ${asOf}: no roadworks or closures were listed ${where} for now or the next ${LOOKAHEAD_DAYS} days.`
    : `As of ${asOf}: ${plural(count, 'notice')} ${where}, now and in the next ${LOOKAHEAD_DAYS} days.`;
}

/** "And 12 more notices: view them on the map." under a list cut at the row limit. */
export function moreLineHtml(more: number, mapHref: string): string {
  if (more <= 0) return '';
  return `<p class="entity-snapshot__more">And ${plural(more, 'more notice', 'more notices')}: <a href="${esc(mapHref)}">view them on the map</a>.</p>`;
}

function detailsOf(items: readonly ForecastItem[]): Map<string, ItemDetail> {
  const details = new Map<string, ItemDetail>();
  for (const it of items) if (it.d) details.set(it.f.properties.id, it.d);
  return details;
}

function answerCardHtml(input: SnapshotInput): { html: string; headline: string } {
  const { items, subject, now } = input;
  const answer = answerFor(items, DEFAULT_VEHICLE_MODE, { kind: 'moment', at: now }, subject, now, input.horizonMs);
  const html = renderAnswerCard({
    road: subject.kind === 'road' ? subject.name : null,
    roadType: input.roadType ?? null,
    subject: subject.name,
    whenLabel: 'now',
    questionWhen: 'now',
    mode: DEFAULT_VEHICLE_MODE,
    answer,
    total: items.length,
    exit: false,
    dataAsOf: input.asOf,
  });
  return { html, headline: cardHeadline({ answer, total: items.length }) };
}

export function entitySnapshot(input: SnapshotInput): EntitySnapshot {
  const { items, subject, now } = input;
  const rows = items.map((it) => indexItemFromFeature(it.f, now));
  const { active, upcoming } = splitForEntity(rows, now);
  const listOpts: EntityListOptions = {
    mode: DEFAULT_VEHICLE_MODE,
    at: now,
    details: detailsOf(items),
    revealClosures: true,
    mapQuery: mapContextQuery(DEFAULT_VEHICLE_MODE, { kind: 'all' }),
  };
  const card = answerCardHtml(input);

  const listed: IndexItem[] = [...active, ...upcoming];
  const sections = entitySections({ subjectKind: subject.kind, mode: DEFAULT_VEHICLE_MODE, active, upcoming, now, listOpts });
  const { html, more } = renderSectionsHtml(sections, now, listOpts, input.limit ?? SNAPSHOT_ROWS);
  const stamp = stampText(listed.length, snapshotWhere(subject, input.subjectLabel), input.asOf);
  return {
    answerHtml: card.html,
    listHtml: `<p class="entity-snapshot__stamp">${esc(stamp)}</p>${html}${moreLineHtml(more, input.mapHref)}`,
    count: listed.length,
    lasting: listed.filter((r) => LASTING_CATEGORIES.has(r.cat)).length,
    headline: card.headline,
    authorities: authoritiesOf(items, new Set(listed.map((r) => r.id))),
  };
}
