/**
 * What a road or place page shows before its script has run: the answer card for "nu", the coming
 * days, the count and the list (the first rows of every section, then one line per other melding),
 * made at build time from the same data file the page loads (roads/<slug>.json,
 * gemeenten/<slug>.json) with the same functions the page uses.
 *
 * Search engines and AI crawlers read the HTML as served; until 2026-10 that held no roadwork at
 * all, only template text and a hidden "Geen meldingen voor …" (docs/groei-onderzoek-2026-10.md,
 * fase 2). Every snapshot names the moment of its data, so it never passes for the live state.
 * Pure, no DOM; the page script replaces it with the live answer and list.
 */
import { crossingAround } from '../data/crossing';
import { answerFor, type AnswerSubject } from '../data/answer';
import { splitForEntity } from '../data/entity';
import { indexItemFromFeature } from '../data/entity-file';
import type { ForecastItem } from '../data/forecast';
import { PASSING_CATEGORIES, type ItemDetail, type RoadType } from '../data/types';
import { agendaHtml } from './agenda-block';
import { renderAnswerCard } from './answer-card';
import { entityCard } from './entity-card';
import { renderSectionsHtml, type EntityListOptions } from './entity-list';
import { saidByPage } from './entity-row';
import { entitySections } from './entity-sections';
import { esc, plural } from './format';
import { mapContextQuery } from './map-link';

/** Rows a list page (/afsluitingen/, /vandaag/ …) writes into its HTML before "En nog N". */
export const SNAPSHOT_ROWS = 20;

export interface SnapshotInput {
  items: readonly ForecastItem[];
  subject: AnswerSubject;
  roadType?: RoadType | null;
  now: number;
  /** `Meta.horizon.until` in ms, when known. */
  horizonMs?: number;
  /** The moment of the data, as people read it: "ma 20 okt 06:41". */
  asOf: string;
  /**
   * A bridge page: the bridge with its article ("de Merwedebrug bij Gorinchem"). The card then asks
   * about the bridge and the stamp counts the meldingen "op en rond" it. A street page passes its
   * street the same way ("de Nedereindseweg in Utrecht"); its stamp counts the meldingen "op" it.
   */
  bridge?: string;
  /** The place of a street page's street: its rows need not repeat it. */
  place?: string;
  /** Where "bekijk ze op de kaart" points. */
  mapHref: string;
  /** The street pages of this build, for the rows that lie on one ("/straat/…/"). */
  streetHrefs?: ReadonlySet<string>;
}

export interface EntitySnapshot {
  /** The answer card, as the page renders it for "nu" and cars. */
  answerHtml: string;
  /** Today, tomorrow, the weekend and what follows, under the card; '' without meldingen and for a street. */
  agendaHtml: string;
  /** Stamp + sections + "en nog N" line, for `#entity-list`. */
  listHtml: string;
  /**
   * Meldingen now active plus planned in the coming 30 days (all traffic), without what is gone
   * within the hour: a page that holds only a queue or a broken-down vehicle has no content of its
   * own to put an advertisement next to (the same rule as scripts/lib/activity.mjs).
   */
  count: number;
}

export function entitySnapshot(input: SnapshotInput): EntitySnapshot {
  const { subject, now } = input;
  // The HTML stands for hours: the queue of 06:41 is no answer at noon. The page script brings the live ones.
  const items = input.items.filter((it) => !PASSING_CATEGORIES.has(it.f.properties.cat));
  const rows = items.map((it) => indexItemFromFeature(it.f, now));
  const { active, upcoming } = splitForEntity(rows, now);
  const details = new Map<string, ItemDetail>();
  for (const it of items) if (it.d) details.set(it.f.properties.id, it.d);
  const listOpts: EntityListOptions = {
    mode: 'auto',
    at: now,
    details,
    disclosure: true,
    coming: true,
    mapQuery: mapContextQuery('auto', { kind: 'all' }),
    ...(input.streetHrefs ? { streetHrefs: input.streetHrefs } : {}),
    ...saidByPage(subject, input),
  };

  const answer = answerFor(items, 'auto', { kind: 'moment', at: now }, subject, now, input.horizonMs);
  const answerHtml = renderAnswerCard(
    entityCard({ subject, roadType: input.roadType, bridge: input.bridge, mode: 'auto', answer, total: items.length, isNow: true, whenLabel: 'nu', questionWhen: 'nu', dataAsOf: input.asOf }),
  );
  const agenda = agendaHtml({ items, mode: 'auto', subject, now, horizonMs: input.horizonMs, crossing: input.bridge });

  const count = active.length + upcoming.length;
  const sections = entitySections({ subjectKind: subject.kind, mode: 'auto', active, upcoming, now, listOpts });
  const { html, more } = renderSectionsHtml(sections, now, listOpts);
  // A street page is about one closure: its row stands open, with until when and which detour.
  const rowsHtml = subject.kind === 'straat' ? html.replace('<details class="item-row"', '<details class="item-row" open') : html;
  const where = subject.kind === 'straat'
    ? `op ${input.bridge ?? subject.name}`
    : input.bridge
    ? crossingAround(input.bridge)
    : subject.kind === 'road'
      ? `op de ${subject.name}`
      : subject.kind === 'gemeente'
        ? `in de gemeente ${subject.name}`
        : `in ${subject.name}`;
  const leftOut = items.length < input.items.length ? ' (zonder files, ongevallen en brugopeningen)' : '';
  const stamp =
    count === 0
      ? `Stand van ${input.asOf}: bij NDW waren geen werkzaamheden of afsluitingen ${where} gemeld voor nu en de komende 30 dagen.`
      : `Stand van ${input.asOf}: ${plural(count, 'melding', 'meldingen')} ${where}, nu en de komende 30 dagen${leftOut}.`;
  const moreLine = more > 0 ? `<p class="entity-snapshot__more">En nog ${plural(more, 'melding', 'meldingen')}: <a href="${esc(input.mapHref)}">bekijk ze op de kaart</a>.</p>` : '';
  const listHtml = `<p class="entity-snapshot__stamp">${esc(stamp)}</p>${rowsHtml}${moreLine}`;
  return { answerHtml, agendaHtml: agenda, listHtml, count };
}

