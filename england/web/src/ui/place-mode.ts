/**
 * Place mode on the map: a place (`woonplaats`) or an area (`gemeente`) picked in the search keeps
 * the map, but the map and the list show only that place's items, and the answer card asks "Can I
 * get through Ashford?" with a link "See Ashford day by day →" to the place page.
 *
 * Kept out of main.ts so main only wires it. The items are matched with the same predicates as
 * the place pages (data/index.ts) and judged like road mode: map features without their detail
 * shard (`d: null`), which is conservative — an overnight closure can read heavier than on the
 * place page, never lighter. No verdict is computed differently here.
 */
import { answerFor } from '../data/answer';
import type { EntityPages, GemeentePage, WoonplaatsPage } from '../data/entity-pages';
import { normalizeText } from '../data/filter';
import { horizonMs } from '../data/horizon';
import { matchesGemeente, matchesWoonplaats } from '../data/index';
import { areaPath, placePath } from '../data/routes';
import { applyAlias, didYouMeanHits, suggestPlaces, type PlaceHit } from '../data/search-index';
import { slugify, type ItemFeature, type ItemProperties } from '../data/types';
import { DEFAULT_URL_STATE, serializeUrlState, type PlaceRef } from '../data/url-state';
import { answerAnnouncement, renderAnswerCard, type AnswerCardModel } from './answer-card';
import { asForecast, isNotNow, questionWhenOf, whenLabelOf, whenOf, type PanelAnswerEls, type PanelQuestion } from './panel-answer';

/** "Ashford" / "Kent": the subject of "Can I get through …?". */
export function placeSubject(place: Pick<PlaceRef, 'kind' | 'name'>): string {
  return place.name;
}

/** "In Ashford" / "In Kent": the start of the sentence above the list. */
export function placePrefix(place: Pick<PlaceRef, 'kind' | 'name'>): string {
  return `In ${placeSubject(place)}`;
}

/** Whether a title names the place as a whole word: "A28 · Ashford" yes, "Ashford Road" too, "Ashfordby" no. */
export function titleNamesPlace(title: string | null | undefined, name: string): boolean {
  if (!title || !name) return false;
  const n = normalizeText(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${n}($|[^a-z0-9])`).test(normalizeText(title));
}

/**
 * Which items belong to the place: its place name, as on the place pages. A name that occurs in
 * more than one area (Ashford in Surrey, Kent and Devon) also needs the area; an item without an
 * area is kept. An item the pipeline gave no place but whose title names it ("A28 · Ashford", area
 * Kent) is counted in too: leaving such an item out made the Dutch site answer "nothing reported"
 * next to a closure in the village. Every rule here can only add items, so the answer can only get
 * heavier, never lighter.
 */
export function placeMatcher(place: PlaceRef, pages: EntityPages | null): (p: Pick<ItemProperties, 'woonplaats' | 'gemeente' | 'title'>) => boolean {
  if (place.kind === 'gemeente') return (p) => matchesGemeente(p.gemeente, place.name);
  const gemeente = place.gemeente && pages?.isAmbiguousWoonplaats(place.name) ? place.gemeente : null;
  const home = place.gemeente ?? null;
  return (p) => {
    if (!p.woonplaats) return titleNamesPlace(p.title, place.name) && (!home || !p.gemeente || matchesGemeente(p.gemeente, home));
    return matchesWoonplaats(p.woonplaats, place.name) && (!gemeente || !p.gemeente || matchesGemeente(p.gemeente, gemeente));
  };
}

/** An entity page path with the map's vehicle and moment or day: `/road/m25/?day=2026-12-10`. */
export function entityPageHref(path: string, q: Pick<PanelQuestion, 'mode' | 'time' | 'moment' | 'day' | 'part'>): string {
  const qs = serializeUrlState({ ...DEFAULT_URL_STATE, mode: q.mode, time: q.time, moment: q.moment, day: q.day, part: q.part });
  return `${path}${qs ? `?${qs}` : ''}`;
}

/** The place or area page with the same moment or day: `/roadworks/ashford-kent/`, `/area/kent/`. */
export function placePageHref(place: Pick<PlaceRef, 'kind' | 'slug'>, q: Pick<PanelQuestion, 'mode' | 'time' | 'moment' | 'day' | 'part'>): string {
  return entityPageHref(place.kind === 'gemeente' ? areaPath(place.slug) : placePath(place.slug), q);
}

/** "See Ashford day by day →". */
export function placePageLabel(place: Pick<PlaceRef, 'kind' | 'name'>): string {
  return `See ${placeSubject(place)} day by day →`;
}

/** True unless both areas are known and differ ("Kent" and "Devon"). */
function sameArea(a: string | null | undefined, b: string | null | undefined): boolean {
  return !a || !b || normalizeText(a) === normalizeText(b);
}

/** The place page of a hit; null when there is none, or when the only page of that name lies in another area. */
function placePageOf(hit: Pick<PlaceHit, 'label' | 'gemeente' | 'slug'>, pages: EntityPages | null): WoonplaatsPage | null {
  const bySlug = hit.slug ? (pages?.woonplaatsBySlug(hit.slug) ?? null) : null;
  if (bySlug) return bySlug;
  const page = pages?.findWoonplaats(hit.label, hit.gemeente) ?? null;
  return page && sameArea(page.gemeente, hit.gemeente) ? page : null;
}

function areaPageOf(hit: Pick<PlaceHit, 'label' | 'slug'>, pages: EntityPages | null): GemeentePage | null {
  return (hit.slug ? pages?.gemeenteBySlug(hit.slug) : null) ?? pages?.findGemeente(hit.label) ?? null;
}

/**
 * A picked place or area as a place reference: the slug of its page when the registry hit carries
 * it or the manifest knows the name (an ambiguous name is told apart by its area). Otherwise a slug
 * of name and area ("ashford-devon"): never the bare name, which may be the page of another place
 * with that name. Null for other types (a postcode stays zoom-only).
 */
export function placeFromHit(hit: Pick<PlaceHit, 'type' | 'label' | 'gemeente' | 'slug'>, pages: EntityPages | null): PlaceRef | null {
  if (hit.type === 'woonplaats') {
    const page = placePageOf(hit, pages);
    if (page) return { kind: 'woonplaats', slug: page.slug, name: page.name, gemeente: page.gemeente ?? hit.gemeente };
    return { kind: 'woonplaats', slug: slugify(hit.gemeente ? `${hit.label} ${hit.gemeente}` : hit.label), name: hit.label, gemeente: hit.gemeente };
  }
  if (hit.type === 'gemeente') {
    const page = areaPageOf(hit, pages);
    return { kind: 'gemeente', slug: page?.slug ?? slugify(hit.label), name: page?.name ?? hit.label };
  }
  return null;
}

/** Whether the reference's slug is the page of this very place (same name, same area). */
function isPageOf(ref: PlaceRef, pages: EntityPages): boolean {
  if (ref.kind === 'gemeente') {
    const g = pages.gemeenteBySlug(ref.slug);
    return g !== null && normalizeText(g.name) === normalizeText(ref.name);
  }
  const w = pages.woonplaatsBySlug(ref.slug);
  return w !== null && normalizeText(w.name) === normalizeText(ref.name) && sameArea(w.gemeente, ref.gemeente);
}

/**
 * `?place=<slug>` / `?area=<slug>` back to a named place; null when the manifest does not know the
 * slug. A place that already has a name (picked before the manifest arrived) keeps its slug when
 * that is the page of the same place, and gets the manifest's slug otherwise.
 */
export function resolvePlace(ref: PlaceRef, pages: EntityPages | null): PlaceRef | null {
  if (ref.name) {
    if (!pages) return ref;
    if (isPageOf(ref, pages)) return ref;
    return placeFromHit({ type: ref.kind, label: ref.name, gemeente: ref.gemeente ?? null }, pages) ?? ref;
  }
  if (!pages) return null;
  if (ref.kind === 'gemeente') {
    const g = pages.gemeenteBySlug(ref.slug);
    return g ? { kind: 'gemeente', slug: g.slug, name: g.name } : null;
  }
  const w = pages.woonplaatsBySlug(ref.slug);
  return w ? { kind: 'woonplaats', slug: w.slug, name: w.name, gemeente: w.gemeente } : null;
}

/** Whether the manifest has the page, so the card may link to it. */
export function hasPlacePage(place: PlaceRef, pages: EntityPages | null): boolean {
  if (!pages) return false;
  return place.kind === 'gemeente' ? pages.gemeenteBySlug(place.slug) !== null : pages.woonplaatsBySlug(place.slug) !== null;
}

export interface PlaceAnswerOptions {
  dataAsOf?: string;
  /** Only when the place page exists. */
  pageHref?: string | null;
  onExit(): void;
  /** "Back to now" in the card: the caller resets the question to now. */
  onNow?(): void;
}

/**
 * The answer card in place mode, with the place's items (all moments; the answer picks the
 * moment). Returns the spoken form of the card.
 */
export function renderPlaceAnswer(els: PanelAnswerEls, q: PanelQuestion, place: PlaceRef, items: readonly ItemFeature[], now: number, opts: PlaceAnswerOptions): string {
  const subject = { kind: place.kind, name: place.name } as const;
  const answer = answerFor(asForecast(items), q.mode, whenOf(q, now), subject, now, horizonMs());
  const model: AnswerCardModel = {
    subject: placeSubject(place),
    whenLabel: whenLabelOf(q),
    questionWhen: questionWhenOf(q, now),
    backToNow: opts.onNow !== undefined && isNotNow(q),
    mode: q.mode,
    answer,
    total: items.length,
    // The panel says how many items the relevance switch hides under the switch itself.
    hiddenNote: false,
    exitLabel: 'All places',
    exitAction: 'Show all places',
    ...(opts.pageHref ? { pageHref: opts.pageHref, pageLabel: placePageLabel(place) } : {}),
    ...(opts.dataAsOf ? { dataAsOf: opts.dataAsOf } : {}),
  };
  els.answer.hidden = false;
  els.panel.classList.remove('is-road');
  els.panel.classList.add('is-place');
  els.answer.innerHTML = renderAnswerCard(model);
  els.answer.querySelector('[data-answer-exit]')?.addEventListener('click', () => opts.onExit());
  els.answer.querySelector('[data-answer-now]')?.addEventListener('click', () => opts.onNow?.());
  return answerAnnouncement(model);
}

/** Clears the place-mode marker on the panel (the road card or the summary takes over). */
export function clearPlaceAnswer(els: PanelAnswerEls): void {
  els.panel.classList.remove('is-place');
}

/**
 * "Did you mean Shrewsbury?" for the empty state of a text filter (ui/list.ts): postcodes.io first
 * as typed, then the typo retry, once per query. Returns the hit when it is known, undefined while
 * it is being asked (`onReady` then fires), null when there is none.
 */
export function createDidYouMean(onReady: (query: string) => void): (query: string) => PlaceHit | null | undefined {
  const cache = new Map<string, PlaceHit | null>();
  return (query) => {
    const key = normalizeText(query);
    if (cache.has(key)) return cache.get(key);
    cache.set(key, null);
    const q = applyAlias(query);
    void suggestPlaces(q, undefined, 4, 'towns')
      .then((hits) => (hits.length > 0 ? hits : suggestPlaces(q, undefined, 4, 'towns', true)))
      .then((hits) => {
        const best = didYouMeanHits(hits)[0] ?? null;
        cache.set(key, best);
        if (best) onReady(query);
      })
      .catch(() => undefined);
    return undefined;
  };
}
