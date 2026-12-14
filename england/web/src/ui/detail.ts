/**
 * Detail view of one item, verdict-first and answered for the moment the reader chose:
 *   1. the banner ("For drivers · Wed 21 Oct 12:00", "Closed in one direction · towards Guildford
 *      · until Sat 3 Oct 10:00"),
 *   2. title, then "When" (status at the chosen moment, the nights of a National Highways closure,
 *      "Working hours are not published." for a council or utility permit),
 *   3. the diversion and the route buttons ("Diversion in Google Maps", "Directions to here"),
 *   4. what the notice says (works, organisation, highway authority, traffic management), the
 *      timeline, the description, links and the source with the permit reference.
 * The order follows what a driver looking ahead needs first: when, and how to go around, before
 * the background. The time parts live in ui/detail-when.ts.
 */
import type { EntityPages } from '../data/entity-pages';
import { closedBothWays, itemVerdict, type ForecastItem } from '../data/forecast';
import { roadSlug } from '../data/road-number';
import { toMs } from '../data/time';
import { OPEN_END_PHRASE, phraseAt, phraseIn } from '../data/time-phrase';
import { parseTimeline, segmentAt } from '../data/timeline';
import type { Category, ItemDetail, ItemGeometry, ItemProperties } from '../data/types';
import { DEFAULT_URL_STATE, type PlaceRef } from '../data/url-state';
import { isLondonMidnight } from '../data/words';
import { PERIOD_HINT, othersNoun, verdictMeaning, type Verdict, type VehicleMode } from '../data/verdict';
import { roadBadge } from './badge';
import { CATEGORY_META } from './categories';
import {
  delayLabel,
  directionLabel,
  esc,
  fmtDay,
  fmtDayTime,
  fmtDayTimeYear,
  kindLabel,
  lanesLabel,
  probabilityLabel,
  queueLabel,
  relatedIds,
  relatedNote,
  reportedMeasureLabel,
  sourceLabel,
  speedLimitLabel,
  subLabel,
  vehiclesLabel,
} from './format';
import { NO_DESCRIPTION } from './copy';
import { isNow, periodsBlock, phasesBlock, timelineBar, whenBlock } from './detail-when';
import { ICONS } from './icons';
import { roadPageHref, type MapQuestion } from './map-link';
import { placePageHref, placeSubject } from './place-mode';
import { renderVerdictBanner } from './verdict-pill';

export interface DetailState {
  props: ItemProperties;
  /** Representative point for the route link. */
  center: [number, number] | null;
  /** The item's line or point. */
  geometry?: ItemGeometry;
  detail: ItemDetail | null;
  loading: boolean;
  error: boolean;
  /** Vehicle mode the verdict banner is computed for ('car': the site answers for drivers). */
  mode: VehicleMode;
  /** The moment the verdict is asked for (the "When?" choice); defaults to now. */
  at?: number;
  /** A picked date (`?day=`): the heaviest phase inside it, as the list pill and the card use. */
  window?: { from: number; to: number };
  /** How the panel names the picked date ("Tue 6 Oct, morning"), for the banner's kicker. */
  whenLabel?: string;
  /** The road the app is already showing on its own (`?road=`); "Only show the M25" is then moot. */
  roadMode?: string | null;
  /**
   * Which /road/, /roadworks/ and /area/ pages exist (data/entity-pages.ts). Null until the
   * manifest has arrived: the page links are then left out, never guessed.
   */
  pages?: EntityPages | null;
  /** The map's vehicle and moment or day, carried into the page links. Default: now, `mode`. */
  question?: MapQuestion;
}

export interface DetailCallbacks {
  onBack(): void;
  onShare(): void;
  onRetry(): void;
  /** "Only show the M25" clicked: enter road mode. */
  onRoad?(road: string): void;
}

interface Row {
  icon: string;
  label: string;
  value: string;
}

/** Street Manager work categories: how far ahead the works were planned. */
const WORK_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  major: 'Major works (planned months ahead)',
  standard: 'Standard works',
  minor: 'Minor works',
  immediate_emergency: 'Emergency works',
  immediate_urgent: 'Urgent works',
  hs2_highway: 'HS2 works',
};

/** What happens to the pavement (`fw`). */
const FOOTWAY_LABELS: Readonly<Record<string, string>> = {
  walkway: 'Closed, with a temporary walkway',
  route: 'Closed, pedestrians diverted',
};

/** Where in the street the works are (`loc`). */
const LOCATION_LABELS: Readonly<Record<string, string>> = {
  carriageway: 'road',
  footway: 'pavement',
  footpath: 'footpath',
  verge: 'verge',
  cycleway: 'cycle lane',
  'parking place': 'parking space',
  'bus stop or stand': 'bus stop',
};

/** "Road, pavement": where the works are, in plain words; null when not given. */
export function locationLabel(loc: readonly string[] | undefined): string | null {
  const words = Array.from(new Set((loc ?? []).map((l) => LOCATION_LABELS[l] ?? l.replace(/_/g, ' '))));
  if (words.length === 0) return null;
  const text = words.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Urgent works"; an unknown code reads as words, never as the raw code. */
export function workCategoryLabel(wc: string | undefined): string | null {
  if (!wc) return null;
  return WORK_CATEGORY_LABELS[wc] ?? null;
}

/** The works themselves, unless the code is one the site does not know ("roadMaintenance"). */
function worksText(works: string | undefined): string | null {
  if (!works) return null;
  return subLabel(works) ?? (!/^[a-z]+([A-Z][a-z]+)*$/.test(works) ? works : null);
}

/** Rows from the detail shard: what the notice itself says. */
function detailRows(p: ItemProperties, d: ItemDetail, push: (icon: string, label: string, value: string | null) => void): void {
  push(ICONS.construction, 'Works', worksText(d.works));
  // A permit names the company doing the works; National Highways and TfL are their own source.
  push(ICONS.construction, 'Works by', p.id.startsWith('SM-') && d.src ? sourceLabel(d.src) : null);
  push(ICONS.flag, 'Highway authority', d.ha ?? null);
  push(ICONS.calendarClock, 'Work category', workCategoryLabel(d.wc));
  push(ICONS.mapPin, 'Where in the street', locationLabel(d.loc));
  push(ICONS.trafficCone, 'Pavement', d.fw ? (FOOTWAY_LABELS[d.fw] ?? 'Closed') : null);
  push(ICONS.milestone, 'Lanes', lanesLabel(d.lanes));
  push(ICONS.gauge, 'Speed limit', speedLimitLabel(d.speed));
  push(ICONS.timer, 'Delay', delayLabel(d.delay, d.delaySec));
  push(ICONS.carFront, 'Queue', queueLabel(d.queueM));
  push(ICONS.route, 'Where', directionLabel(d.dir, d.from, d.to));
  push(ICONS.truck, 'Applies to', vehiclesLabel(d.vehicles ?? p.veh));
  push(ICONS.info, 'Busy street', d.ts ? 'Traffic-sensitive: works are limited at busy times' : null);
  push(ICONS.info, 'Legal order', d.ttro ? 'A temporary traffic order applies' : null);
}

function impactRows(p: ItemProperties, d: ItemDetail | null): Row[] {
  const rows: Row[] = [];
  const push = (icon: string, label: string, value: string | null): void => {
    if (value) rows.push({ icon, label, value });
  };
  // The measures exactly as filled in: what the verdict above was read from.
  for (const m of d?.ms ?? []) push(ICONS.construction, 'Measure', reportedMeasureLabel(m));
  // TfL's own advice to drivers, unless it already is the title.
  if (d?.gevolg && !p.title.toLowerCase().startsWith(d.gevolg.toLowerCase())) push(ICONS.info, 'Advice', d.gevolg);
  if (d) detailRows(p, d, push);
  else {
    push(ICONS.gauge, 'Speed limit', speedLimitLabel(p.spd));
    push(ICONS.milestone, 'Lanes', typeof p.lc === 'number' ? `${p.lc} ${p.lc === 1 ? 'lane' : 'lanes'} closed` : null);
    push(ICONS.truck, 'Applies to', vehiclesLabel(p.veh));
  }
  // No "Status: planned" row: the status line already says "Active now" or "Starts …". Only an
  // uncertain notice says so, and never "Start not confirmed yet" on an overrunning permit.
  const prob = p.prob && p.prob !== 'certain' ? probabilityLabel(p.prob, d ?? {}) : null;
  push(ICONS.info, 'Certainty', prob);
  return rows;
}

function routeUrl(center: [number, number] | null): string | null {
  if (!center) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${center[1].toFixed(5)},${center[0].toFixed(5)}&travelmode=driving`;
}

/** Up to `count` evenly spaced interior indices of a polyline with `n` points (never the ends). */
export function waypointIndices(n: number, count = 3): number[] {
  if (n <= 2 || count <= 0) return [];
  const interior = n - 2;
  const k = Math.min(count, interior);
  const out: number[] = [];
  for (let i = 1; i <= k; i++) {
    const idx = Math.round((i * (n - 1)) / (k + 1));
    if (idx > 0 && idx < n - 1 && !out.includes(idx)) out.push(idx);
  }
  return out;
}

/**
 * Google Maps directions along the signed diversion: origin/destination = first/last point, at
 * most three evenly spaced waypoints in between (`|` encoded as %7C). Google Maps knows nothing
 * about the diversion itself; we only send the route along its points.
 */
export function detourMapsUrl(coords: readonly [number, number][]): string | null {
  if (coords.length < 2) return null;
  const fmt = (c: [number, number]): string => `${c[1].toFixed(5)},${c[0].toFixed(5)}`;
  const first = coords[0] as [number, number];
  const last = coords[coords.length - 1] as [number, number];
  const via = waypointIndices(coords.length)
    .map((i) => coords[i])
    .filter((c): c is [number, number] => c !== undefined)
    .map(fmt);
  const waypoints = via.length ? `&waypoints=${via.join('%7C')}` : '';
  return `https://www.google.com/maps/dir/?api=1&origin=${fmt(first)}&destination=${fmt(last)}${waypoints}&travelmode=driving`;
}

const MODE_FOR: Record<VehicleMode, string> = { car: 'For drivers', lorry: 'For lorries', bicycle: 'For cyclists' };

/**
 * The kind line over the title. When the measure does not concern the reader, it says who it is
 * for ("Closure for pedestrians"), not the effect: "Road closure" under "Footpath closed" would
 * contradict the banner.
 */
function kindLine(p: ItemProperties, d: ItemDetail | null, verdict: Verdict, at: number): string {
  if (verdict.level !== 'nvt') return kindLabel(p.cat, p.sub, { spd: p.spd ?? null });
  const veh = segmentAt(parseTimeline(d?.tl), at)?.veh ?? p.veh ?? null;
  return `${p.cat === 'afsluiting' ? 'Closure' : 'Measure'} for ${othersNoun(veh)}`;
}

/** Inside the detail "times in the details" points at itself; the times follow right below. */
function bannerVerdict(v: Verdict): Verdict {
  if (!v.detail?.includes(PERIOD_HINT)) return v;
  const detail = v.detail.split(' · ').filter((part) => part !== PERIOD_HINT).join(' · ');
  return { level: v.level, label: v.label, ...(detail ? { detail } : {}) };
}

export interface PageLink {
  kind: 'road' | 'place';
  href: string;
  label: string;
}

export interface DetailPageLinks {
  /** The block under the title: road page, place (else area) page. */
  top: PageLink[];
  /** The area of a place that has its own link above: a smaller link further down. */
  gemeente: PageLink | null;
}

const NO_PAGE_LINKS: DetailPageLinks = { top: [], gemeente: null };

/**
 * Where a notice on the map links on to: "Everything on the M25, day by day →", "Everything in
 * Shrewsbury, day by day →" (the area when the place has no page). Only pages the manifest knows;
 * each carries the map's moment or day, as the answer cards do.
 */
export function detailPageLinks(
  p: Pick<ItemProperties, 'road' | 'woonplaats' | 'gemeente'>,
  pages: EntityPages | null,
  q: MapQuestion,
): DetailPageLinks {
  if (!pages) return NO_PAGE_LINKS;
  const top: PageLink[] = [];
  if (p.road && pages.hasRoadPage(roadSlug(p.road))) {
    top.push({ kind: 'road', href: roadPageHref(p.road, q), label: `Everything on the ${p.road}, day by day →` });
  }
  // The place itself before its area.
  const village = p.woonplaats ? pages.findWoonplaats(p.woonplaats, p.gemeente) : null;
  const area = p.gemeente ? pages.findGemeente(p.gemeente) : null;
  const place: PlaceRef | null = village
    ? { kind: 'woonplaats', slug: village.slug, name: village.name }
    : area
      ? { kind: 'gemeente', slug: area.slug, name: area.name }
      : null;
  if (place) top.push({ kind: 'place', href: placePageHref(place, q), label: `Everything in ${placeSubject(place)}, day by day →` });
  const areaLink: PageLink | null =
    village && area ? { kind: 'place', href: placePageHref({ kind: 'gemeente', slug: area.slug }, q), label: `All of ${area.name}` } : null;
  return { top, gemeente: areaLink };
}

const PAGE_ICON: Record<PageLink['kind'], string> = { road: ICONS.milestone, place: ICONS.mapPin };

/** The main button's words: what this notice is, so an incident never reads as roadworks. */
const MORE_LABEL: Record<Category, string> = {
  werk: 'More about these roadworks',
  afsluiting: 'More about this closure',
  file: 'More about this queue',
  incident: 'More about this incident',
  brug: 'More about this notice',
  evenement: 'More about this event',
  overig: 'More about this notice',
};

/** The fragment a page reads to open on one notice (ui/notice-focus.ts). */
export const NOTICE_HASH = '#notice=';

/**
 * The page links, the first as the main button "More about this closure". It opens that page on
 * this notice (`#notice=<id>`, ui/notice-focus.ts); its small line still says where it goes.
 */
function pagesNav(links: readonly PageLink[], noticeId: string, cat: Category): string {
  const [main, ...rest] = links;
  if (!main) return '';
  const where = main.label.replace(/^Everything /, '').replace(/\s*→$/, '');
  const first = `<a class="btn btn--primary detail__page detail__page--main" href="${esc(`${main.href}${NOTICE_HASH}${encodeURIComponent(noticeId)}`)}"><span class="detail__page-text"><strong>${MORE_LABEL[cat]}</strong><span>Everything ${esc(where)}</span></span>${ICONS.chevronRight}</a>`;
  const items = rest.map((l) => `<a class="btn btn--secondary detail__page" href="${esc(l.href)}">${PAGE_ICON[l.kind]}<span>${esc(l.label)}</span></a>`);
  return `<nav class="detail__pages" aria-label="More about this place">${first}${items.join('')}</nav>`;
}

/**
 * The element inside the detail view that must never leave the page: the ad slot index.html puts
 * there (`data-detail-break`, ui/panel-ad.ts). A repaint (the loaded shard, another moment) would
 * otherwise throw the ad away and ask for a new one.
 */
function detailBreak(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(':scope > [data-detail-break]');
}

/**
 * Writes the detail: in one `<article>`, or, around a break, the answer above it and the
 * background below, so the ad stands under the answer and not under everything.
 */
function setDetailContent(root: HTMLElement, attrs: string, head: string, rest: string): void {
  const keep = detailBreak(root);
  if (!keep) {
    root.innerHTML = `<article class="detail" ${attrs} aria-labelledby="detail-title">${head}${rest}</article>`;
    return;
  }
  for (const child of Array.from(root.childNodes)) if (child !== keep) child.remove();
  keep.insertAdjacentHTML('beforebegin', `<article class="detail" ${attrs} aria-labelledby="detail-title">${head}</article>`);
  keep.insertAdjacentHTML('afterend', `<div class="detail detail--rest" ${attrs}>${rest}</div>`);
}

export const GMAPS_DETOUR_NOTE =
  "Google Maps doesn't know the diversion itself; we send the route along the diversion signs. Follow the signs on the way.";

/** The diversion as the source words it, or as a line on the map. */
function detourBlock(text: string | undefined, hasLine: boolean): string {
  if (text) return `<div class="detail__detour">${ICONS.signpost}<div><strong>Diversion</strong><p>${esc(text)}</p></div></div>`;
  if (!hasLine) return '';
  return `<div class="detail__detour">${ICONS.signpost}<div><strong>Diversion</strong><p>The highway authority has published a diversion route; it shows <span class="swatch--detour" aria-hidden="true"></span> as a dotted blue line on the map.</p></div></div>`;
}

function actionsBlock(detourUrl: string | null, route: string | null): string {
  if (!detourUrl && !route) return '';
  return `<div class="detail__actions">
        ${detourUrl ? `<a class="btn btn--primary" href="${esc(detourUrl)}" target="_blank" rel="noopener noreferrer" data-gmaps-detour>${ICONS.signpost}<span>Diversion in Google Maps</span></a>` : ''}
        ${route ? `<a class="btn ${detourUrl ? 'btn--secondary' : 'btn--primary'}" href="${esc(route)}" target="_blank" rel="noopener noreferrer" data-gmaps-route>${ICONS.navigation}<span>Directions to here</span></a>` : ''}
      </div>${detourUrl ? `<p class="detail__gmaps-note">${esc(GMAPS_DETOUR_NOTE)}</p>` : ''}`;
}

function loadStateBlock(state: DetailState): string {
  const loading = state.loading
    ? `<div class="skeleton skeleton--detail" aria-hidden="true"><span></span><span></span><span></span></div><p class="sr-only">Loading details</p>`
    : '';
  const error = state.error
    ? `<div class="banner banner--warn" role="status">${ICONS.circleAlert}<div><p class="banner__title">The details could not be loaded.</p></div><button type="button" class="btn btn--secondary" data-retry>${ICONS.refreshCw}<span>Try again</span></button></div>`
    : '';
  return loading + error;
}

/** "Only show the M25": a visible, focusable button; the small badge inside is decoration. */
function onlyRoadButton(p: ItemProperties, state: DetailState, cb: DetailCallbacks): string {
  if (!p.road || !cb.onRoad || p.road.toUpperCase() === (state.roadMode ?? '').toUpperCase()) return '';
  return `<button type="button" class="btn btn--secondary detail__road" data-road="${esc(p.road)}"><span class="detail__road-badge" aria-hidden="true">${roadBadge(p.road, p.roadType, { size: 'sm' })}</span><span>Only show the ${esc(p.road)}</span></button>`;
}

function reportedBlock(rows: readonly Row[]): string {
  if (rows.length === 0) return '';
  return `<section class="detail__section" aria-labelledby="detail-reported"><h3 class="detail__h" id="detail-reported">What the notice says</h3><dl class="impact">${rows.map((r) => `<div class="impact__row">${r.icon}<dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('')}</dl><p class="detail__reported-note">The answer at the top is read from these details. Where it differs from the signs on site, follow the signs.</p></section>`;
}

/** "Permit reference KT123…": the thing to quote to the council, small. */
function referenceLine(p: ItemProperties, d: ItemDetail | null): string {
  if (!d?.ref) return '';
  const permit = p.id.startsWith('SM-');
  const to = permit ? ` (quote it to ${esc(d.ha ?? 'the highway authority')})` : '';
  return `<p class="detail__ref">${permit ? 'Permit reference' : 'Reference'} <span class="detail__ref-code">${esc(d.ref)}</span>${to}</p>`;
}

/** Where the notice comes from: Street Manager for a permit (its promoter is named above), else the publisher. */
function sourceName(p: ItemProperties, d: ItemDetail | null): string {
  return p.id.startsWith('SM-') ? 'Street Manager' : sourceLabel(d?.src ?? p.src);
}

/** When the notice was updated: a day for a date without a time (London midnight), never "00:00". */
function updatedWords(ms: number, now: number): string {
  return isLondonMidnight(ms) ? fmtDay(ms) : fmtDayTimeYear(ms, now);
}

function sourceFooter(p: ItemProperties, d: ItemDetail | null, now: number): string {
  const merged = relatedNote(d?.related);
  const mergedIds = relatedIds(d?.related);
  const updated = d?.upd ? ` · updated <time datetime="${esc(d.upd)}">${esc(updatedWords(toMs(d.upd), now))}</time>` : '';
  return `<footer class="detail__source">
        <p>Source: <strong>${esc(sourceName(p, d))}</strong>${updated}</p>
        ${referenceLine(p, d)}
        <p class="detail__id">Notice ${esc(p.id)}${mergedIds.length ? ` (also ${esc(mergedIds.join(', '))})` : ''}</p>
        ${merged ? `<p class="detail__merged">${esc(merged)}</p>` : ''}
      </footer>`;
}

function wire(root: HTMLElement, cb: DetailCallbacks): void {
  root.querySelector('[data-back]')?.addEventListener('click', () => cb.onBack());
  root.querySelector('[data-share]')?.addEventListener('click', () => cb.onShare());
  root.querySelector('[data-retry]')?.addEventListener('click', () => cb.onRetry());
  root.querySelector<HTMLElement>('.detail__road[data-road]')?.addEventListener('click', (e) => {
    const road = (e.currentTarget as HTMLElement).dataset.road;
    if (road && cb.onRoad) cb.onRoad(road);
  });
}

export function renderDetail(root: HTMLElement, state: DetailState, now: number, cb: DetailCallbacks): void {
  const { props: p, detail: d } = state;
  const meta = CATEGORY_META[p.cat];
  const at = state.at ?? now;
  const item: ForecastItem = { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: p }, d };
  // A picked date is a window: the heaviest phase inside it, as the list pill and the card.
  const win = state.window;
  const verdict = itemVerdict(item, state.mode, win ? undefined : at, win);
  // The moment the time parts describe: the start of a picked day (from now on for today).
  const ref = win ? win.from : at;
  const kicker = win ? `${MODE_FOR[state.mode]} · ${state.whenLabel ?? fmtDayTime(win.from)}` : isNow(at, now) ? '' : `${MODE_FOR[state.mode]} · ${fmtDayTime(at)}`;
  const phrase = win ? phraseIn(item, state.mode, win.from, win.to) : phraseAt(item, state.mode, at);
  const meaning = verdictMeaning(verdict, p, { ...(d?.to ? { to: d.to } : {}), ...(closedBothWays(d, p.title) ? { both: true } : {}) }, p.road);
  const detourCoords = d?.detourGeom && d.detourGeom.length >= 2 ? d.detourGeom : null;
  const detourUrl = detourCoords ? detourMapsUrl(detourCoords) : null;
  const desc = d?.desc?.trim();
  // An "overig" notice without a sub type or a description: say that the source gave no
  // explanation instead of leaving the reader to guess.
  const noDescription = d !== null && !desc && p.cat === 'overig' && !subLabel(p.sub);
  // An open end is said once, in the "When" status line under the title; an overrun whose
  // verdict detail already names the due date does not say it twice.
  const bannerWhen = phrase && phrase !== OPEN_END_PHRASE && !(verdict.detail ?? '').includes(phrase) ? [phrase] : [];

  // The pages about this road and place, right under the title: the map is where people click,
  // the pages hold the day-by-day view and every other notice.
  const pages = state.pages ?? null;
  const question: MapQuestion = state.question ?? { mode: state.mode, time: DEFAULT_URL_STATE.time, moment: null, day: null, part: null };
  const pageLinks = detailPageLinks(p, pages, question);

  const links: string[] = [];
  if (d?.url) links.push(`<a class="btn btn--link" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${ICONS.externalLink}<span>More information at the source</span></a>`);
  if (pageLinks.gemeente) links.push(`<a class="btn btn--link" href="${esc(pageLinks.gemeente.href)}">${ICONS.mapPin}<span>${esc(pageLinks.gemeente.label)}</span></a>`);

  const badge = roadBadge(p.road, p.roadType, { size: 'xl', place: p.woonplaats ?? p.gemeente });

  // The answer first: verdict, when, diversion and the buttons.
  const head = `
      <div class="detail__top">
        <button type="button" class="btn btn--ghost detail__back" data-back>${ICONS.arrowLeft}<span>Back</span></button>
        <button type="button" class="btn btn--ghost detail__share" data-share aria-label="Share this notice">${ICONS.share2}<span>Share</span></button>
      </div>
      ${renderVerdictBanner(bannerVerdict(verdict), bannerWhen, kicker, meaning)}
      <header class="detail__head">
        ${badge}
        <div>
          <p class="detail__cat" style="--cat-color: var(${meta.color})">${meta.icon}<span>${esc(kindLine(p, d, verdict, ref))}</span></p>
          <h2 class="detail__title" id="detail-title">${esc(p.title)}</h2>
        </div>
      </header>
      ${pagesNav(pageLinks.top, p.id, p.cat)}
      ${whenBlock(p, d, now, ref)}
      ${d ? periodsBlock(d, now, ref) : ''}
      ${detourBlock(d?.detour?.trim(), detourCoords !== null)}
      ${actionsBlock(detourUrl, routeUrl(state.center))}
      ${onlyRoadButton(p, state, cb)}
      ${loadStateBlock(state)}
      `;
  // Then the background: what the notice says, phases, the description and the source.
  const rest = `
      ${reportedBlock(impactRows(p, d))}
      ${phasesBlock(item, state.mode, now, ref)}
      ${timelineBar(p, now, ref)}
      ${desc || noDescription ? `<section class="detail__section"><h3 class="detail__h">Description</h3><p class="detail__desc">${esc(desc || NO_DESCRIPTION)}</p></section>` : ''}
      ${links.length ? `<div class="detail__actions">${links.join('')}</div>` : ''}
      ${sourceFooter(p, d, now)}
    `;
  setDetailContent(root, `data-cat="${p.cat}" data-verdict="${verdict.level}"`, head, rest);
  wire(root, cb);
}
