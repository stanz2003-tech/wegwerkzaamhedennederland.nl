/**
 * A page per closed street (/straat/<straat>-<plaats>/), since 2026-12-04.
 *
 * Search Console, 28 days to 3 December 2026: gemeente and woonplaats pages bring 88% of the
 * clicks, and the searches behind them name a street ("nedereindseweg nieuwegein afgesloten",
 * "rijksweg voorthuizen afgesloten", "henri dunantlaan deventer afgesloten"). They landed on a
 * page with up to 80 meldingen, at position 5.3 on average. A page that is about that one street
 * answers the question in its title, its heading and its first screen
 * (docs/groei-onderzoek-2026-12.md).
 *
 * Which streets: those with works or a closure that shuts the street for cars for 30 days or
 * longer (web/src/data/street.ts, the same rules the page script filters with). The street is the
 * geocoded one of the melding (`ItemDetail.street`), so the pages only exist in a build with the
 * live entity files; without `DATA_BASE` there are none. A page disappears with its closure:
 * nothing to show means no page, never an empty one. Since 2026-12-19 its URL then redirects to
 * the page of its place for 90 days instead of returning 404 (street-redirects.mjs).
 */

import { provinceHref, provinceLabel } from './province-pages.mjs';
import { escapeHtml } from './render.mjs';
import { FRESHNESS, NO_CLOSURES, fitText, fitTitle, mapHref } from './text.mjs';

/** Close enough to see the street and its side streets. */
export const STREET_ZOOM = 15;
/** Other closed streets of the same woonplaats, at the foot of a street page. */
const MAX_SIBLING_STREETS = 12;
/** A slug becomes a folder name; the longest real one on 2026-12-04 has 51 characters. */
const MAX_SLUG_LENGTH = 120;

const byName = (a, b) => a.street.localeCompare(b.street, 'nl') || a.woonplaats.localeCompare(b.woonplaats, 'nl');

/**
 * The streets that get a page, from the gemeente entity files of this build.
 * @param {object} p
 * @param {Awaited<ReturnType<import('./snapshot.mjs').loadSnapshotModules>>} p.mods
 * @param {{ gemeenten: Map<string, any[] | null | undefined> } | null} p.files   loadEntityFiles() result
 * @param {{ gemeenten: any[], woonplaatsen: any[] }} p.lists
 * @param {number} p.now   epoch ms
 * @returns {Array<{ street: string, named: string, slug: string, woonplaats: string, placeSlug: string, gemeente: string, gemeenteSlug: string, prov: string, provCode: string, lon: number, lat: number }>}
 */
export function collectStreets({ mods, files, lists, now }) {
  if (!files?.gemeenten) return [];
  const { streetOf, onStreet, earnsStreetPage, streetKey, streetSlug, streetWithArticle } = mods.street;
  const normalize = mods.filter.normalizeText;
  // Woonplaatsen per gemeente, by normalized name: the melding names its woonplaats, the URL needs its slug.
  const placesOf = new Map();
  for (const w of lists.woonplaatsen) {
    const key = w.gemeenteCode ?? w.gemeente;
    if (!placesOf.has(key)) placesOf.set(key, new Map());
    placesOf.get(key).set(normalize(w.naam), w);
  }
  const bySlug = new Map();
  for (const g of lists.gemeenten) {
    const raw = files.gemeenten.get(g.slug);
    if (!Array.isArray(raw)) continue;
    const places = placesOf.get(g.code) ?? placesOf.get(g.naam) ?? new Map();
    const seen = new Set();
    for (const it of mods.entityFile.sanitizeEntityItems({ items: raw })) {
      const street = streetOf(it);
      const p = it.f.properties;
      const w = typeof p.woonplaats === 'string' ? places.get(normalize(p.woonplaats)) : undefined;
      if (street === null || !w || !earnsStreetPage(p, now) || !onStreet(street, w.naam)(it)) continue;
      const key = `${streetKey(street)}|${w.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const slug = streetSlug(street, w.slug);
      // A name without a letter or digit leaves only the place; two spellings of one slug: the first wins.
      if (slug === w.slug || slug.startsWith('-') || slug.length > MAX_SLUG_LENGTH || bySlug.has(slug)) continue;
      const mid = mods.entityFile.indexItemFromFeature(it.f, now);
      // Without a midpoint the map and its link would open on 0,0.
      if (!mid.lon || !mid.lat) continue;
      bySlug.set(slug, {
        street, named: streetWithArticle(street), slug,
        woonplaats: w.naam, placeSlug: w.slug, gemeente: g.naam, gemeenteSlug: g.slug,
        prov: g.prov ?? w.prov ?? '', provCode: g.provCode ?? w.provCode ?? '',
        lon: mid.lon, lat: mid.lat,
      });
    }
  }
  return [...bySlug.values()].sort(byName);
}

/** The routes of the street pages: in the sitemap, never thin (a page only exists with a closure). */
export function streetRoutes(streets) {
  return streets.map((s) => ({ type: 'street', path: `/straat/${s.slug}/`, entity: s, sitemap: true, priority: 0.5, changefreq: 'daily' }));
}

/** The streets per woonplaats slug, for "Ook afgesloten in De Meern" at the foot of a street page. */
export function streetsByPlace(streets) {
  const byPlace = new Map();
  for (const s of streets) byPlace.set(s.placeSlug, [...(byPlace.get(s.placeSlug) ?? []), s]);
  return byPlace;
}

/**
 * "Nedereindseweg Utrecht afgesloten? Tot wanneer en omleiding", as far as it fits 60 characters.
 * The detour is only promised when the melding has one.
 */
export function streetTitle(street, { hasDetour = false } = {}) {
  const base = `${street.street} ${street.woonplaats} afgesloten?`;
  const tails = hasDetour
    ? ['Tot wanneer en omleiding', 'Tot wanneer, omleiding', 'Tot wanneer']
    : ['Tot wanneer is de weg dicht', 'Tot wanneer dicht', 'Tot wanneer'];
  return fitTitle([...tails.map((t) => `${base} ${t}`), base]);
}

/**
 * Until when, as long as that still holds a week from now (src/data/lasting.ts); else what the page
 * offers. The detour is only promised when the melding has one, as in the title.
 */
export function streetDescription(street, { closures = NO_CLOSURES, hasDetour = false } = {}) {
  const question = `Is ${street.named} in ${street.woonplaats} afgesloten?`;
  const [closure] = closures.named;
  const detour = hasDetour ? ' en hoe je omrijdt' : '';
  if (!closure) return fitText([`${question} Bekijk tot wanneer de straat dicht is${detour}. ${FRESHNESS}`, question]);
  const answers = [...(closure.tail ? [`${closure.when}, ${closure.tail}`] : []), closure.when].map((when) => `${question} Dicht ${when}.`);
  return fitText(answers.flatMap((answer) => [`${answer} Bekijk welk deel dicht is${detour}. ${FRESHNESS}`, `${answer} ${FRESHNESS}`, answer]));
}

/** "/plaats/de-meern/", or the gemeente page for a woonplaats that only repeats its gemeente. */
function placeHrefOf(model, street) {
  const w = model.index.woonplaatsBySlug.get(street.placeSlug);
  const owner = w ? model.index.merged.get(w) : null;
  return owner || !w ? `/gemeente/${street.gemeenteSlug}/` : `/plaats/${w.slug}/`;
}

/**
 * Template variables of a street page. `base` is pages.mjs baseContext, `snapshotVarsOf` its
 * mapping of a snapshot to template fields.
 */
export function streetContext(model, page, { base, snapshotVarsOf }) {
  const s = page.entity;
  const href = mapHref(s.lon, s.lat, STREET_ZOOM);
  const snap = model.snapshotFor ? model.snapshotFor(page, { mapHref: href }) : null;
  const snapVars = snapshotVarsOf(snap);
  const hasDetour = snap?.hasDetour === true;
  const placeHref = placeHrefOf(model, s);
  const gemeenteHref = `/gemeente/${s.gemeenteSlug}/`;
  const provHref = model.byPath.has(provinceHref(s.prov)) ? provinceHref(s.prov) : '';
  const crumbs = [
    { name: 'Kaart', href: '/' },
    ...(provHref ? [{ name: provinceLabel({ name: s.prov }, model.lists.gemeenten), href: provHref }] : []),
    { name: `Gemeente ${s.gemeente}`, href: gemeenteHref },
    ...(placeHref !== gemeenteHref ? [{ name: s.woonplaats, href: placeHref }] : []),
  ];
  const where = `${s.named} in ${s.woonplaats}`;
  const siblings = (model.index.streetsByPlace.get(s.placeSlug) ?? [])
    .filter((o) => o.slug !== s.slug && o.gemeenteSlug === s.gemeenteSlug)
    .slice(0, MAX_SIBLING_STREETS)
    .map((o) => ({ name: o.street, href: `/straat/${o.slug}/` }));
  return {
    ...snapVars,
    emptyHtml: `<p><strong>Geen afsluiting meer gemeld.</strong> Voor ${escapeHtml(where)} is bij NDW op dit moment geen afsluiting of werk bekend. Kijk op de pagina van <a href="${escapeHtml(placeHref)}">${escapeHtml(s.woonplaats)}</a> wat er nu speelt.</p>`,
    ...base(model, page, {
      title: streetTitle(s, { hasDetour }),
      description: streetDescription(s, { closures: snap?.closures, hasDetour }),
      crumbs,
      current: s.street,
      ogType: 'article',
    }),
    // The closure ended between two builds: no advertisement next to "Niets gemeld".
    adsOff: snapVars.snapshotCount === 0,
    street: s.street,
    named: s.named,
    namedCap: s.named.charAt(0).toUpperCase() + s.named.slice(1),
    where,
    name: s.woonplaats,
    gemeente: s.gemeente,
    gemeenteSlug: s.gemeenteSlug,
    gemeenteHref,
    placeHref,
    prov: s.prov,
    lon: s.lon,
    lat: s.lat,
    heading: `${s.street} in ${s.woonplaats} afgesloten?`,
    kicker: ['Straat', s.woonplaats !== s.gemeente ? s.woonplaats : '', `gemeente ${s.gemeente}`, s.prov].filter(Boolean).join(' · '),
    siblings,
    hasSiblings: siblings.length > 0,
    siblingsTitle: `Ook afgesloten in ${s.woonplaats}`,
    mapHref: href,
  };
}
