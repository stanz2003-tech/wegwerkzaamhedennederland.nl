/**
 * Detail view of one item, verdict-first and answered for the moment the reader chose:
 *   1. the banner ("Voor auto's · wo 21 okt 12:00", "Rijbaan dicht · richting Utrecht · tot za
 *      3 okt 10:00") for the chosen vehicle mode,
 *   2. title, then "Wanneer" (status at the chosen moment, the working-time pattern),
 *   3. the detour and the route buttons ("Omleiding in Google Maps", "Route hiernaartoe"),
 *   4. impact rows from the detail shard, "Wanneer wat" (v4 timeline), the start–end bar,
 *      the description, links and the source.
 * The order follows what a driver looking ahead needs first (overzicht-10): when, and how to go
 * around, before the background. The time parts live in ui/detail-when.ts.
 */
import { bridgeWithArticle } from '../data/bridge-select';
import { crossingHref } from '../data/crossing';
import { detourRoute } from '../data/detour';
import type { BridgePage, EntityPages } from '../data/entity-pages';
import { aheadWindow, closedBothWays, itemVerdict, type ForecastItem } from '../data/forecast';
import { withoutContact } from '../data/safe-text';
import { toMs } from '../data/time';
import { OPEN_END_PHRASE, closesLaterPhrase, factAt, factPhrase, phraseAt, phraseIn } from '../data/time-phrase';
import { parseTimeline, segmentAt } from '../data/timeline';
import type { Category, ItemDetail, ItemGeometry, ItemProperties } from '../data/types';
import { slugify } from '../data/types';
import { DEFAULT_URL_STATE, type PlaceRef } from '../data/url-state';
import { PERIOD_HINT, othersNoun, verdictMeaning, type Verdict, type VehicleMode } from '../data/verdict';
import { roadBadge } from './badge';
import { CATEGORY_META } from './categories';
import {
  delayLabel,
  directionLabel,
  esc,
  fmtDayTime,
  fmtDayTimeYear,
  hindLabel,
  kindLabel,
  lanesLabel,
  probabilityLabel,
  queueLabel,
  relatedIds,
  relatedNote,
  reportedMeasureLabel,
  sourceLabel,
  subLabel,
  vehiclesLabel,
} from './format';
import { checkNotes } from './check-notes';
import { NO_DESCRIPTION } from './copy';
import { isNow, periodsBlock, phasesBlock, timelineBar, whenBlock } from './detail-when';
import { ICONS } from './icons';
import { roadPageHref, type MapQuestion } from './map-link';
import { entityPageHref, placePageHref, placeSubject } from './place-mode';
import { renderVerdictBanner } from './verdict-pill';

export { detourMapsUrl, waypointIndices } from '../data/detour';

export interface DetailState {
  props: ItemProperties;
  /** Representative point for the route link. */
  center: [number, number] | null;
  /** The item's line or point: which road bridge it touches ("Alles over de Merwedebrug"). */
  geometry?: ItemGeometry;
  detail: ItemDetail | null;
  loading: boolean;
  error: boolean;
  /** Vehicle mode the verdict banner is computed for. */
  mode: VehicleMode;
  /** The moment the verdict is asked for (the "Wanneer?" choice); defaults to now. */
  at?: number;
  /** A picked date (`?dag=`): the heaviest phase inside it, as the list pill and the card use. */
  window?: { from: number; to: number };
  /** How the panel names the picked date ("di 6 okt, ochtend"), for the banner's kicker. */
  whenLabel?: string;
  /** The road the app is already showing on its own (`?weg=`); "Alleen de A27 bekijken" is then moot. */
  roadMode?: string | null;
  /**
   * Which /weg/, /plaats/, /gemeente/ and /brug/ pages exist (data/entity-pages.ts). Null until
   * the manifest has arrived: the page links are then left out, never guessed.
   */
  pages?: EntityPages | null;
  /** The map's vehicle and moment or day, carried into the page links. Default: now, `mode`. */
  question?: MapQuestion;
}

export interface DetailCallbacks {
  onBack(): void;
  onShare(): void;
  onRetry(): void;
  /** "Alleen de A27 bekijken" clicked: enter road mode. */
  onRoad?(road: string): void;
}

interface Row {
  icon: string;
  label: string;
  value: string;
}

function impactRows(p: ItemProperties, d: ItemDetail | null): Row[] {
  const rows: Row[] = [];
  const push = (icon: string, label: string, value: string | null): void => {
    if (value) rows.push({ icon, label, value });
  };
  // The measures exactly as filled in: what our verdict above was read from.
  for (const m of d?.ms ?? []) push(ICONS.construction, 'Maatregel', reportedMeasureLabel(m));
  // Melvin's own "gevolg voor het verkeer", unless it already is the title.
  if (d?.gevolg && !p.title.toLowerCase().startsWith(d.gevolg.toLowerCase())) push(ICONS.info, 'Volgens wegbeheerder', d.gevolg);
  if (d) {
    push(ICONS.milestone, 'Rijstroken', lanesLabel(d.lanes));
    push(ICONS.gauge, 'Maximumsnelheid', typeof d.speed === 'number' ? `${d.speed} km/u` : null);
    push(ICONS.timer, 'Vertraging', delayLabel(d.delay, d.delaySec));
    push(ICONS.carFront, 'Filelengte', queueLabel(d.queueM));
    push(ICONS.route, 'Traject', directionLabel(d.dir, d.from, d.to));
    // As filed, also after our own correction. Only beside a verdict for some vehicles: without `veh` it is the
    // list of a cycle path next to a closure that holds for everyone.
    push(ICONS.truck, 'Geldt voor', p.veh ? vehiclesLabel(d.vehicles) : null);
    push(ICONS.construction, 'Soort werk', subLabel(d.works) ?? (d.works && !/^[a-z]+([A-Z][a-z]+)*$/.test(d.works) ? d.works : null));
  } else {
    push(ICONS.gauge, 'Maximumsnelheid', typeof p.spd === 'number' ? `${p.spd} km/u` : null);
    push(ICONS.milestone, 'Rijstroken', typeof p.lc === 'number' ? `${p.lc} ${p.lc === 1 ? 'rijstrook' : 'rijstroken'} dicht` : null);
    push(ICONS.truck, 'Geldt voor', vehiclesLabel(p.veh));
  }
  // "Nauwelijks hinder" under "Weg dicht" read as a contradiction of our own making: the class is
  // the publisher's estimate for the whole project, the closure is the measure.
  const closed = p.imp === 'dicht' || p.imp === 'rijbaan';
  if (!(closed && (p.hind === 'D' || p.hind === 'E'))) push(ICONS.triangleAlert, 'Hinder', hindLabel(p.hind));
  // No "Status: planning" row: the status line already says "Nu actief" or "Start …", and the
  // publisher's planning status contradicted it for works that run right now (taal-6). Only an
  // uncertain melding says so.
  const prob = p.prob && p.prob !== 'certain' ? probabilityLabel(p.prob) : null;
  push(ICONS.info, 'Zekerheid', prob);
  return rows;
}

/** "Bron: Gemeente Utrecht · bijgewerkt do 24 dec 08:00"; a source that is only a code names nobody. */
function sourceLine(p: ItemProperties, d: ItemDetail | null, now: number): string {
  const source = sourceLabel(d?.src ?? p.src);
  const updated = d?.upd ? `<time datetime="${esc(d.upd)}">${esc(fmtDayTimeYear(toMs(d.upd), now))}</time>` : '';
  if (!source) return updated ? `<p>Bijgewerkt ${updated}</p>` : '';
  return `<p>Bron: <strong>${esc(source)}</strong>${updated ? ` · bijgewerkt ${updated}` : ''}</p>`;
}

function routeUrl(center: [number, number] | null): string | null {
  if (!center) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${center[1].toFixed(5)},${center[0].toFixed(5)}&travelmode=driving`;
}

const MODE_FOR: Record<VehicleMode, string> = { auto: "Voor auto's", vracht: 'Voor vrachtverkeer', fiets: 'Voor fietsers' };

/**
 * The kind line over the title. When the measure does not concern the mode, it says who it is
 * for ("Afsluiting voor fietsers"), not the DATEX effect: "Afsluiting · weg afgesloten" under
 * "Geldt niet voor auto's" contradicted the banner (taal-2).
 */
function kindLine(p: ItemProperties, d: ItemDetail | null, verdict: Verdict, at: number): string {
  if (verdict.level !== 'nvt') return kindLabel(p.cat, p.sub, { spd: p.spd ?? null });
  const veh = segmentAt(parseTimeline(d?.tl), at)?.veh ?? p.veh ?? null;
  return `${p.cat === 'afsluiting' ? 'Afsluiting' : 'Maatregel'} voor ${othersNoun(veh)}`;
}

/** Inside the detail "tijden in het detail" points at itself; the times follow right below. */
function bannerVerdict(v: Verdict): Verdict {
  if (!v.detail?.includes(PERIOD_HINT)) return v;
  const detail = v.detail.split(' · ').filter((part) => part !== PERIOD_HINT).join(' · ');
  return { level: v.level, label: v.label, ...(detail ? { detail } : {}) };
}

export interface PageLink {
  kind: 'road' | 'place' | 'bridge';
  href: string;
  label: string;
}

export interface DetailPageLinks {
  /** The block under the route buttons: road page, village (else gemeente) page, road bridges. */
  top: PageLink[];
  /** The gemeente of a village that has its own link above: a smaller link further down. */
  gemeente: PageLink | null;
}

const NO_PAGE_LINKS: DetailPageLinks = { top: [], gemeente: null };

/**
 * Where a melding on the map links on to: "Alles op de A27, per dag →", "Alles in Almkerk, per
 * dag →" (the gemeente when the village has no page) and its road bridges. Only pages the
 * manifest knows; each carries the map's vehicle and moment or day, as the answer cards do.
 */
export function detailPageLinks(
  p: Pick<ItemProperties, 'road' | 'woonplaats' | 'gemeente'>,
  pages: EntityPages | null,
  q: MapQuestion,
  bridges: readonly BridgePage[],
): DetailPageLinks {
  if (!pages) return NO_PAGE_LINKS;
  const top: PageLink[] = [];
  if (p.road && pages.hasRoadPage(slugify(p.road))) {
    top.push({ kind: 'road', href: roadPageHref(p.road, q), label: `Alles op de ${p.road}, per dag →` });
  }
  // The village itself before its gemeente (21 villages in Altena).
  const village = p.woonplaats ? pages.findWoonplaats(p.woonplaats, p.gemeente) : null;
  const gemeente = p.gemeente ? pages.findGemeente(p.gemeente) : null;
  const place: PlaceRef | null = village
    ? { kind: 'woonplaats', slug: village.slug, name: village.name }
    : gemeente
      ? { kind: 'gemeente', slug: gemeente.slug, name: gemeente.name }
      : null;
  if (place) top.push({ kind: 'place', href: placePageHref(place, q), label: `Alles in ${placeSubject(place)}, per dag →` });
  // Road bridge pages read the vehicle and day as the road and place pages do (pages/bridge-road.ts).
  for (const b of bridges) top.push({ kind: 'bridge', href: entityPageHref(crossingHref(b), q), label: `Alles over ${bridgeWithArticle(b.name)} →` });
  const gemeenteLink: PageLink | null =
    village && gemeente ? { kind: 'place', href: placePageHref({ kind: 'gemeente', slug: gemeente.slug }, q), label: `Gemeente ${gemeente.name}` } : null;
  return { top, gemeente: gemeenteLink };
}

const PAGE_ICON: Record<PageLink['kind'], string> = { road: ICONS.milestone, place: ICONS.mapPin, bridge: ICONS.ship };

/** The main button's words: what this melding is, so a jam never reads as roadwork. */
const MORE_LABEL: Record<Category, string> = {
  werk: 'Meer over deze werkzaamheden',
  afsluiting: 'Meer over deze afsluiting',
  file: 'Meer over deze file',
  incident: 'Meer over dit incident',
  brug: 'Meer over deze brugopening',
  evenement: 'Meer over dit evenement',
  overig: 'Meer over deze melding',
};

/**
 * The page links, the first as the main button "Meer over deze werkzaamheden" (Stan, 2026-12-02:
 * two equal buttons read as "go somewhere else"). It opens that page on this melding
 * (`#melding=<id>`, ui/melding-focus.ts); its small line still says where it goes.
 */
function pagesNav(links: readonly PageLink[], meldingId: string, cat: Category): string {
  const [main, ...rest] = links;
  if (!main) return '';
  const where = main.label.replace(/^Alles /, '').replace(/\s*→$/, '');
  const first = `<a class="btn btn--primary detail__page detail__page--main" href="${esc(`${main.href}#melding=${encodeURIComponent(meldingId)}`)}"><span class="detail__page-text"><strong>${MORE_LABEL[cat]}</strong><span>Alles ${esc(where)}</span></span>${ICONS.chevronRight}</a>`;
  const items = rest.map((l) => `<a class="btn btn--secondary detail__page" href="${esc(l.href)}">${PAGE_ICON[l.kind]}<span>${esc(l.label)}</span></a>`);
  return `<nav class="detail__pages" aria-label="Meer over deze plek">${first}${items.join('')}</nav>`;
}

/**
 * The element inside the detail view that must never leave the page: the ad slot index.html puts
 * there (`data-detail-break`, ui/panel-ad.ts). A repaint (the loaded shard, another vehicle or
 * moment) would otherwise throw the ad away and ask for a new one.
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

/** Over the banner of a planned measure: the verdict under it is what it will be. */
const NOT_STARTED = 'Nog niet begonnen';

/** "begint ma 4 jan 07:00", with ", weg dicht vanaf ma 18 jan 07:00" when it shuts the road later. */
function startPhrase(item: ForecastItem, mode: VehicleMode, at: number, run: { from: number; to: number }): string {
  const fact = factAt(item, mode, at);
  const later = closesLaterPhrase(item, mode, run, fact?.kind === 'starts' ? fact.at : run.from);
  return [factPhrase(fact), later].filter((s) => s !== '').join(', ');
}

export const GMAPS_DETOUR_NOTE =
  'Google Maps kent de omleiding niet zelf; we sturen de route langs de omleidingsborden. Controleer onderweg de borden.';

export function renderDetail(root: HTMLElement, state: DetailState, now: number, cb: DetailCallbacks): void {
  const { props: p, detail: d } = state;
  const meta = CATEGORY_META[p.cat];
  const at = state.at ?? now;
  const item: ForecastItem = { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: p }, d };
  // A picked date (P6) is a window: the heaviest phase inside it, as the list pill and the card.
  const win = state.window;
  // One that has yet to start is judged over its own run, as its row in the lists is.
  const ahead = win ? null : aheadWindow(p, at, d?.tlTo);
  const judge = win ?? ahead ?? undefined;
  const verdict = itemVerdict(item, state.mode, judge ? undefined : at, judge);
  // The moment the time parts describe: the start of a picked day (from now on for today).
  const ref = win ? win.from : at;
  const asked = win ? `${MODE_FOR[state.mode]} · ${state.whenLabel ?? fmtDayTime(win.from)}` : isNow(at, now) ? '' : `${MODE_FOR[state.mode]} · ${fmtDayTime(at)}`;
  const kicker = [asked, ahead ? NOT_STARTED : ''].filter(Boolean).join(' · ');
  const phrase = win ? phraseIn(item, state.mode, win.from, win.to) : ahead ? startPhrase(item, state.mode, at, ahead) : phraseAt(item, state.mode, at);
  const meaning = verdictMeaning(verdict, p, { ...(d?.to ? { to: d.to } : {}), ...(closedBothWays(d) ? { both: true } : {}) }, p.road);
  const rows = impactRows(p, d);
  const notes = checkNotes(d?.chk, p.veh);
  const route = routeUrl(state.center);
  const detour = detourRoute(d);
  const detourText = d?.detour?.trim();
  const desc = d?.desc?.trim();
  // The pipeline folds the planning object and the actual measure of one roadwork into a single
  // item; say so, otherwise the reader cannot tell why one id covers two publications.
  const merged = relatedNote(d?.related);
  const mergedIds = relatedIds(d?.related);
  // An "overig" melding without a sub type or a description said only "OVERIG"; say that the
  // wegbeheerder gave no explanation instead of leaving the reader to guess (taal-7).
  const noDescription = d !== null && !desc && p.cat === 'overig' && !subLabel(p.sub);
  // An open end is said once, in the "Wanneer" status line under the title (taal-7); and this is the
  // detail that the hint of a row points at.
  const bannerWhen = phrase && phrase !== OPEN_END_PHRASE && phrase !== PERIOD_HINT ? [phrase] : [];

  // The pages about this road, place and road bridges, right under the title: the map is
  // where people click, the pages hold the day-by-day view and every other melding. The bridges
  // are the ones whose page counts this melding (data/bridge-select.ts): the same selection.
  const pages = state.pages ?? null;
  const question: MapQuestion = state.question ?? { mode: state.mode, time: DEFAULT_URL_STATE.time, moment: null, day: null, part: null };
  const located: ForecastItem = state.geometry ? { f: { ...item.f, geometry: state.geometry }, d } : item;
  const pageLinks = detailPageLinks(p, pages, question, pages?.bridgesForItem(located) ?? []);

  const links: string[] = [];
  if (d?.url) links.push(`<a class="btn btn--link" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${ICONS.externalLink}<span>Meer info bij wegbeheerder</span></a>`);
  if (pageLinks.gemeente) links.push(`<a class="btn btn--link" href="${esc(pageLinks.gemeente.href)}">${ICONS.mapPin}<span>${esc(pageLinks.gemeente.label)}</span></a>`);

  const badge = roadBadge(p.road, p.roadType, { size: 'xl', place: p.woonplaats ?? p.gemeente });
  // A visible, focusable button instead of a clickable badge with only a title: the badge route to
  // "alleen deze weg" worked for a mouse and for nobody else (toeg-13). The small badge inside is
  // decoration; the button's name is its text.
  const onlyRoad =
    p.road && cb.onRoad && p.road.toUpperCase() !== (state.roadMode ?? '').toUpperCase()
      ? `<button type="button" class="btn btn--secondary detail__road" data-road="${esc(p.road)}"><span class="detail__road-badge" aria-hidden="true">${roadBadge(p.road, p.roadType, { size: 'sm' })}</span><span>Alleen de ${esc(p.road)} bekijken</span></button>`
      : '';

  // The answer first: verdict, when, detour and the buttons.
  const head = `
      <div class="detail__top">
        <button type="button" class="btn btn--ghost detail__back" data-back>${ICONS.arrowLeft}<span>Terug</span></button>
        <button type="button" class="btn btn--ghost detail__share" data-share aria-label="Deel deze melding">${ICONS.share2}<span>Deel</span></button>
      </div>
      ${renderVerdictBanner(bannerVerdict(verdict), bannerWhen, kicker, meaning)}
      <header class="detail__head">
        ${badge}
        <div>
          <p class="detail__cat" style="--cat-color: var(${meta.color})">${meta.icon}<span>${esc(kindLine(p, d, verdict, ref))}</span></p>
          <h2 class="detail__title" id="detail-title">${esc(withoutContact(p.title))}</h2>
        </div>
      </header>
      ${pagesNav(pageLinks.top, p.id, p.cat)}
      ${notes
        .map(
          (n) =>
            `<div class="banner ${n.kind === 'conflict' ? 'banner--warn ' : ''}detail__check" role="note">${n.kind === 'conflict' ? ICONS.circleAlert : ICONS.info}<div><p class="banner__title">${esc(n.title)}</p><p class="banner__text">${esc(n.text)}</p></div></div>`,
        )
        .join('')}
      ${whenBlock(p, d, now, ref)}
      ${
        detourText
          ? `<div class="detail__detour">${ICONS.signpost}<div><strong>Omleiding</strong><p>${esc(detourText)}</p></div></div>`
          : detour
            ? `<div class="detail__detour">${ICONS.signpost}<div><strong>Omleiding</strong><p>De wegbeheerder heeft een omleidingsroute${detour.audience ? ` voor ${esc(detour.audience)}` : ''} uitgezet; hij staat <span class="swatch--detour" aria-hidden="true"></span> gestippeld blauw op de kaart.</p></div></div>`
            : ''
      }
      ${
        detour || route
          ? `<div class="detail__actions">
        ${detour ? `<a class="btn btn--primary" href="${esc(detour.href)}" target="_blank" rel="noopener noreferrer" data-gmaps-detour>${ICONS.signpost}<span>${esc(detour.label)}</span></a>` : ''}
        ${route ? `<a class="btn ${detour ? 'btn--secondary' : 'btn--primary'}" href="${esc(route)}" target="_blank" rel="noopener noreferrer" data-gmaps-route>${ICONS.navigation}<span>Route hiernaartoe</span></a>` : ''}
      </div>`
          : ''
      }
      ${detour ? `<p class="detail__gmaps-note">${esc(GMAPS_DETOUR_NOTE)}</p>` : ''}
      ${onlyRoad}
      ${
        state.loading
          ? `<div class="skeleton skeleton--detail" aria-hidden="true"><span></span><span></span><span></span></div><p class="sr-only">Details worden geladen</p>`
          : ''
      }
      ${
        state.error
          ? `<div class="banner banner--warn" role="status">${ICONS.circleAlert}<div><p class="banner__title">Details konden niet worden geladen.</p></div><button type="button" class="btn btn--secondary" data-retry>${ICONS.refreshCw}<span>Opnieuw</span></button></div>`
          : ''
      }
      `;
  // Then the background: what the wegbeheerder reported, phases, periods, the explanation and the source.
  const rest = `
      ${
        rows.length
          ? `<section class="detail__section" aria-labelledby="detail-reported"><h3 class="detail__h" id="detail-reported">Zo meldt de wegbeheerder het</h3><dl class="impact">${rows.map((r) => `<div class="impact__row">${r.icon}<dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('')}</dl><p class="detail__reported-note">Het oordeel bovenaan maakt Wegwerk uit deze gegevens. Wijkt het af van de borden ter plaatse, dan gelden de borden.</p></section>`
          : ''
      }
      ${phasesBlock(item, state.mode, now, ref)}
      ${d ? periodsBlock(d, now, ref) : ''}
      ${timelineBar(p, now, ref)}
      ${desc || noDescription ? `<section class="detail__section"><h3 class="detail__h">Toelichting</h3><p class="detail__desc">${esc(desc || NO_DESCRIPTION)}</p></section>` : ''}
      ${links.length ? `<div class="detail__actions">${links.join('')}</div>` : ''}
      <footer class="detail__source">
        ${sourceLine(p, d, now)}
        <p class="detail__id">Melding ${esc(p.id)}${mergedIds.length ? ` (ook ${esc(mergedIds.join(', '))})` : ''}</p>
        ${merged ? `<p class="detail__merged">${esc(merged)}</p>` : ''}
      </footer>
    `;
  setDetailContent(root, `data-cat="${p.cat}" data-verdict="${verdict.level}"`, head, rest);

  root.querySelector('[data-back]')?.addEventListener('click', () => cb.onBack());
  root.querySelector('[data-share]')?.addEventListener('click', () => cb.onShare());
  root.querySelector('[data-retry]')?.addEventListener('click', () => cb.onRetry());
  root.querySelector<HTMLElement>('.detail__road[data-road]')?.addEventListener('click', (e) => {
    const road = (e.currentTarget as HTMLElement).dataset.road;
    if (road && cb.onRoad) cb.onRoad(road);
  });
}
