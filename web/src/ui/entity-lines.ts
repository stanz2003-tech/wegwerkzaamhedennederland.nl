/**
 * The meldingen of a section that stand behind its button or its fold, one line each: the build
 * writes them into the HTML (ui/entity-list.ts), so a page names every closed street, also to
 * readers that run no script. The page script replaces them with full rows. Alphabetical, because
 * whoever opens a list of a hundred streets looks for one. Names only through data/safe-text.ts.
 * Pure, no DOM.
 */
import { featureFromIndexItem } from '../data/entity';
import { normalizeText } from '../data/filter';
import type { IndexItem } from '../data/index';
import { safeName } from '../data/safe-text';
import type { ItemDetail } from '../data/types';
import { groupExtra, rowOptions, streetLink, type EntityRowOptions } from './entity-row';
import { esc } from './format';
import { memberCount, type ListGroup } from './list-group';
import { listItemVerdict, modelFromIndexItem, rowWhenText } from './list-item';

/** Lines per section: enough for every closure of the busiest place, and light enough to load. */
export const MAX_LINES = 150;

export interface LinesHtml {
  html: string;
  /** Meldingen that did not fit. */
  more: number;
}

interface Line {
  /** What the line starts with, for the order. */
  name: string;
  html: string;
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function sameText(a: string, b: string | undefined): boolean {
  return b !== undefined && normalizeText(a) === normalizeText(b);
}

/** Whether the text begins with this road number: "A4 vanuit Amsterdam", not "A44 vanuit Leiden". */
function startsWithRoad(text: string, road: string): boolean {
  return text.toLowerCase().startsWith(road.toLowerCase()) && !/^[a-z0-9]/i.test(text.slice(road.length));
}

/** "A28 Zwolle-Zuid → Hattemerbroek" or "Palestrinalaan"; '' when nothing safe names it. */
function nameOf(it: IndexItem, d: ItemDetail | undefined, onRoad: string | undefined): string {
  const section = it.road && d?.from ? [d.from, d.to].filter(Boolean).join(' → ') : '';
  // The page of the road itself: its number is in the heading.
  if (it.road && sameText(it.road, onRoad)) return section;
  if (it.road && section) return startsWithRoad(section, it.road) ? section : `${it.road} ${section}`;
  // The geocoded street of a report on a numbered road is not where the report lies.
  return safeName({ f: featureFromIndexItem(it), d: it.road ? null : (d ?? null) });
}

/** The place of the melding, unless the page or the name already says it. */
function placeOf(it: IndexItem, name: string, opts: EntityRowOptions): string {
  const place = it.woonplaats ?? it.gemeente ?? '';
  if (sameText(place, opts.here) || (opts.onRoad && name !== '')) return '';
  return normalizeText(name).includes(normalizeText(place)) ? '' : place;
}

function lineOf(group: ListGroup<IndexItem>, now: number, opts: EntityRowOptions): Line {
  const it = group.lead;
  const d = opts.details?.get(it.id);
  const options = { ...rowOptions(it, now, opts), ...groupExtra(group) };
  const model = modelFromIndexItem(it);
  const section = nameOf(it, d, opts.onRoad);
  const place = placeOf(it, section, opts);
  const link = d ? streetLink(it, d, opts) : undefined;
  const linked = link ? `<a href="${esc(link.href)}">${esc(section)}</a>` : esc(section);
  const where = [linked, esc(place)].filter(Boolean).join(', ');
  const facts = [lowerFirst(listItemVerdict(model, now, options).label), rowWhenText(model, now, options), options.note ?? ''].filter(Boolean).join(', ');
  return { name: section || place, html: `<li>${where ? `${where}: ` : ''}${esc(facts)}</li>` };
}

export function linesHtml(groups: readonly ListGroup<IndexItem>[], now: number, opts: EntityRowOptions): LinesHtml {
  const lines = groups
    .slice(0, MAX_LINES)
    .map((g) => lineOf(g, now, opts))
    .sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  if (lines.length === 0) return { html: '', more: 0 };
  return { html: `<ul class="entity-lines">${lines.map((l) => l.html).join('')}</ul>`, more: memberCount(groups.slice(MAX_LINES)) };
}
