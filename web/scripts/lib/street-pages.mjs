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
import { FRESHNESS, fitText, fitTitle, mapHref } from './text.mjs';

/** Close enough to see the street and its side streets. */
export const STREET_ZOOM = 15;
/** Street links on one gemeente page; the rest is reachable through its woonplaats pages. */
export const MAX_STREET_LINKS = 100;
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

/** The streets per gemeente slug and per woonplaats slug, for the links on those pages. */
export function streetIndex(streets) {
  const byGemeente = new Map();
  const byPlace = new Map();
  const push = (map, key, s) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(s);
  };
  for (const s of streets) {
    push(byGemeente, s.gemeenteSlug, s);
    push(byPlace, s.placeSlug, s);
  }
  return { byGemeente, byPlace };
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

/** The answer of this street, with the moment of its data; without data what the page offers. */
export function streetDescription(street, snap) {
  const question = `Is ${street.named} in ${street.woonplaats} afgesloten?`;
  const answer = String(snap?.howLong ?? '').trim();
  if (!answer) return fitText([`${question} Bekijk tot wanneer de straat dicht is en hoe je omrijdt. ${FRESHNESS}`, question]);
  const stamp = snap.asOf ? ` Stand ${snap.asOf}.` : '';
  // The answer names the street itself ("Nedereindseweg dicht: tot …"), so it can stand alone.
  return fitText([`${question} ${answer}${stamp}`, `${question} ${answer}`, `${answer}${stamp}`, answer]);
}

/** "/plaats/de-meern/", or the gemeente page for a woonplaats that only repeats its gemeente. */
function placeHrefOf(model, street) {
  const w = model.index.woonplaatsBySlug.get(street.placeSlug);
  const owner = w ? model.index.merged.get(w) : null;
  return owner || !w ? `/gemeente/${street.gemeenteSlug}/` : `/plaats/${w.slug}/`;
}

/**
 * The closed streets a gemeente or woonplaats page links to: `{ name, href }`, by name. On a
 * gemeente page a street in another woonplaats carries that name ("Meerndijk, De Meern").
 * @returns {{ links: { name: string, href: string }[], total: number }}
 */
export function streetLinks(model, page) {
  const isGemeente = page.kind === 'gemeente';
  const all = (isGemeente ? model.index.streetsByGemeente : model.index.streetsByPlace).get(page.entity.slug) ?? [];
  // A woonplaats page only lists its own gemeente's streets: two woonplaatsen never share a slug,
  // but the check costs nothing and a wrong link would be a wrong answer.
  const own = isGemeente ? all : all.filter((s) => !page.entity.gemeente || s.gemeente === page.entity.gemeente);
  const links = own.slice(0, MAX_STREET_LINKS).map((s) => ({
    name: isGemeente && s.woonplaats !== page.entity.naam ? `${s.street}, ${s.woonplaats}` : s.street,
    href: `/straat/${s.slug}/`,
  }));
  return { links, total: own.length };
}

/** Detour lines shown on a page: one per direction is the rule, a few more happen. */
const MAX_DETOUR_LINES = 4;

/**
 * The lines of the publisher's detour that describe a route ("Het verkeer wordt omgeleid via
 * Structuurbaan en Galecopperlaan."), each on its own line. Half of the detour texts are only the
 * name of a sign route ("Omleiding 1", "Volg route A", "B": 2,708 of 5,423 lines on 2026-12-04);
 * those say nothing without the signs, so they are left out and the title promises no detour.
 */
export function detourHtml(detour) {
  const lines = String(detour ?? '')
    .split(/\r?\n/)
    // "nn" is Melvin's name for a road without one: "via nn, Oosterhoutseweg" reads as a typo.
    .map((l) => l.replace(/\bnn, /g, '').replace(/(,| en) nn\b/g, '').trim())
    // A line with a phone number or an e-mail address is a contact line, not ours to publish.
    .filter((l) => /\bomgeleid via\b/i.test(l) && !/\d(?:[ -]?\d){7,}/.test(l) && !/\S@\S/.test(l));
  return [...new Set(lines)].slice(0, MAX_DETOUR_LINES).map(escapeHtml).join('<br>');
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
  const closure = snap?.closure ?? null;
  const detour = detourHtml(closure?.detour);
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
  const count = snapVars.snapshotCount;
  return {
    ...snapVars,
    emptyHtml: `<p><strong>Geen afsluiting meer gemeld.</strong> Voor ${escapeHtml(where)} is bij NDW op dit moment geen afsluiting of werk bekend. Kijk op de pagina van <a href="${escapeHtml(placeHref)}">${escapeHtml(s.woonplaats)}</a> wat er nu speelt.</p>`,
    ...base(model, page, {
      title: streetTitle(s, { hasDetour: detour !== '' }),
      description: streetDescription(s, snap),
      crumbs,
      current: s.street,
      ogType: 'article',
    }),
    // The closure ended between two builds: no advertisement next to "Niets gemeld".
    adsOff: snapVars.snapshotLasting === 0,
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
    hasClosure: Boolean(closure),
    closurePeriod: closure?.period ?? '',
    closureKind: closure?.kind ?? '',
    closureSrc: closure?.src ?? '',
    hasDetour: detour !== '',
    detourHtml: detour,
    /** More than one melding on the street: the facts are those of the closure, the list shows all. */
    severalMeldingen: Number.isFinite(count) && count > 1,
    meldingCount: count ?? 0,
    siblings,
    hasSiblings: siblings.length > 0,
    siblingsTitle: `Ook afgesloten in ${s.woonplaats}`,
    mapHref: href,
  };
}
