/**
 * A page per closed street: /street/<place>/<street>/ answers "Is London Road in Sheffield
 * closed?" (docs/spec.md, page types). On the Dutch sister site, searches naming a street landed on
 * a place page with dozens of notices, far down the results; a street page answers them directly.
 *
 * Which notice earns a street its page is src/data/street.ts (shared with the page script): works
 * or a closure, closed to cars, for at least 14 days, not over yet, on a street the notice itself
 * names. The street must lie in a place of the registry, so the URL has a permanent place slug.
 * A street whose closure has ended is simply not built again; its URL then answers 404.
 */
import { escapeHtml } from './render.mjs';
import { fitText, mapHref, streetDescription, streetHeading, streetTitle } from './text.mjs';

export const STREET_ZOOM = 16;
/** Closed streets linked from one place or area page. */
export const MAX_STREET_LINKS = 100;
const MAX_SIBLING_STREETS = 12;
/** A longer slug is a description, not a street name ("Footway outside 12 to 48 …"). */
const MAX_SLUG_LENGTH = 80;
const MAX_DETOUR_LINES = 4;

const byName = (a, b) => a.street.localeCompare(b.street, 'en-GB') || a.place.localeCompare(b.place, 'en-GB');

/**
 * The streets that earn a page, from the area files (`gemeenten/<area>.json`).
 * @param {object} p
 * @param {Awaited<ReturnType<import('./snapshot.mjs').loadSnapshotModules>>} p.mods
 * @param {{ gemeente: Map<string, any[] | null | undefined> } | null} p.files   snapshot.mjs loadDataFiles()
 * @param {{ areas: object[], places: object[] }} p.registries
 * @param {number} p.now
 */
export function collectStreets({ mods, files, registries, now }) {
  if (!files) return [];
  const placeIndex = new Map(registries.places.map((p) => [`${p.area}|${mods.filter.normalizeText(p.name)}`, p]));
  const found = new Map();
  for (const area of registries.areas) {
    const raw = files.gemeente?.get(area.slug);
    if (!Array.isArray(raw)) continue;
    for (const it of mods.entityFile.sanitizeEntityItems({ items: raw })) {
      const street = mods.street.streetOf(it);
      const p = it.f.properties;
      if (!street || typeof p.woonplaats !== 'string' || !mods.street.earnsStreetPage(p, now)) continue;
      const place = placeIndex.get(`${area.slug}|${mods.filter.normalizeText(p.woonplaats)}`);
      if (!place || !mods.street.onStreet(street, place.name)(it)) continue;
      const slug = mods.street.streetSlug(street);
      if (slug === '' || slug.length > MAX_SLUG_LENGTH) continue;
      const path = `/street/${place.slug}/${slug}/`;
      if (found.has(path)) continue;
      const point = mods.entityFile.indexItemFromFeature(it.f, now);
      found.set(path, {
        path,
        street,
        slug,
        named: mods.street.streetWithArticle(street),
        place: place.name,
        placeSlug: place.slug,
        areaName: area.name,
        areaSlug: area.slug,
        region: area.region,
        lon: point.lon,
        lat: point.lat,
      });
    }
  }
  return [...found.values()].sort(byName);
}

/** Page records for buildModel. */
export function streetRoutes(streets) {
  return streets.map((s) => ({ type: 'street', path: s.path, slug: `${s.placeSlug}/${s.slug}`, entity: s }));
}

/** Streets by place slug and by area slug, for the links on place and area pages. */
export function streetIndex(streets) {
  const byPlace = new Map();
  const byArea = new Map();
  const add = (map, key, s) => {
    const list = map.get(key);
    if (list) list.push(s);
    else map.set(key, [s]);
  };
  for (const s of streets) {
    add(byPlace, s.placeSlug, s);
    add(byArea, s.areaSlug, s);
  }
  return { byPlace, byArea };
}

/** Closed-street links of a place page (its own streets) or an area page (all its streets). */
export function streetLinks(model, page) {
  const list = page.kind === 'gemeente' ? model.streets.byArea.get(page.entity.slug) : model.streets.byPlace.get(page.entity.slug);
  const showPlace = page.kind === 'gemeente';
  return (list ?? []).slice(0, MAX_STREET_LINKS).map((s) => ({ name: showPlace && s.place !== page.entity.name ? `${s.street}, ${s.place}` : s.street, href: s.path }));
}

/**
 * The lines of a published diversion that describe a route. Notices often carry only the name of
 * a network ("National Highways Network", 1 Dec 2026), which says nothing on a page; a line with a
 * phone number or an e-mail address is a contact line, not ours to publish.
 */
export function detourHtml(detour) {
  const lines = String(detour ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /\b(via|divert\w*|diversion)\b/i.test(l) && !/\d(?:[ -]?\d){7,}/.test(l) && !/\S@\S/.test(l));
  return [...new Set(lines)].slice(0, MAX_DETOUR_LINES).map(escapeHtml).join('<br>');
}

/**
 * Template variables of a street page. `base` is pages.mjs baseContext, `snapshotVarsOf` its
 * mapping of a snapshot to template fields.
 */
export function streetContext(model, page, { base, snapshotVarsOf }) {
  const s = page.entity;
  const href = mapHref({ lon: s.lon, lat: s.lat, zoom: STREET_ZOOM });
  const snap = model.snapshotFor ? model.snapshotFor(page, { mapHref: href }) : null;
  const snapVars = snapshotVarsOf(snap);
  const closure = snap?.closure ?? null;
  const detour = detourHtml(closure?.detour);
  const areaHref = `/area/${s.areaSlug}/`;
  const placeHref = model.byPath.has(`/roadworks/${s.placeSlug}/`) ? `/roadworks/${s.placeSlug}/` : areaHref;
  const regionHref = model.regionHrefOf(s.region);
  const crumbs = [
    { name: 'Map', href: '/' },
    ...(regionHref ? [{ name: s.region, href: regionHref }] : []),
    { name: s.areaName, href: areaHref },
    ...(placeHref !== areaHref ? [{ name: s.place, href: placeHref }] : []),
  ];
  const where = `${s.named} in ${s.place}`;
  const siblings = (model.streets.byPlace.get(s.placeSlug) ?? [])
    .filter((o) => o.path !== s.path)
    .slice(0, MAX_SIBLING_STREETS)
    .map((o) => ({ name: o.street, href: o.path }));
  const count = snapVars.snapshotCount ?? 0;
  return {
    ...snapVars,
    emptyHtml: `<p><strong>No closure listed any more.</strong> No closure or roadworks is listed for ${escapeHtml(where)} at the moment. See the <a href="${escapeHtml(placeHref)}">${escapeHtml(placeHref === areaHref ? s.areaName : s.place)} page</a> for what is on now.</p>`,
    ...base(model, page, {
      title: streetTitle({ street: s.street, place: s.place, until: closure?.until ?? '' }),
      description: fitText(streetDescription({ street: s.street, place: s.place, snap })),
      crumbs,
      current: s.street,
      ogType: 'article',
    }),
    // The closure ended between two builds: no advertisement next to "nothing listed".
    adsOff: snapVars.snapshotLasting === 0,
    street: s.street,
    named: s.named,
    where,
    name: s.place,
    area: s.areaName,
    areaSlug: s.areaSlug,
    areaHref,
    placeHref,
    region: s.region ?? '',
    lon: s.lon,
    lat: s.lat,
    heading: streetHeading(s.named, s.place),
    kicker: ['Street', s.place !== s.areaName ? s.place : '', s.areaName].filter(Boolean).join(' · '),
    hasClosure: Boolean(closure),
    closurePeriod: closure?.period ?? '',
    closureKind: closure?.kind ?? '',
    closureSrc: closure?.src ?? '',
    hasDetour: detour !== '',
    detourHtml: detour,
    severalNotices: count > 1,
    noticeCount: count,
    siblings,
    hasSiblings: siblings.length > 0,
    siblingsTitle: `Also closed in ${s.place}`,
    mapHref: href,
  };
}
