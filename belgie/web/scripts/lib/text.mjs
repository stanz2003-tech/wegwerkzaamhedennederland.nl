/**
 * Copy for the generated pages, in Dutch as written in Flanders: labels, intros, FAQs, titles and
 * descriptions. Every sentence is built from facts of the page itself (road names, the places a
 * road passes, the province, the deelgemeenten, the roads through a place) so two pages share as
 * little text as possible. No live counts except where the moment of the data is named, and no
 * promise the sources cannot keep.
 *
 * Word list: "wegenwerken" (never the Dutch "wegwerkzaamheden", which is only the brand name),
 * autosnelweg, ring, gewestweg, deelgemeente, omleiding, hinder, vrachtwagen.
 */

import { escapeHtml } from './render.mjs';
import { MAIN_ROAD_TYPES } from './lists.mjs';

export const PLANNING_REFRESH_MINUTES = 15;

/** The country of the publisher when site.config `owner.country` does not say. */
const DEFAULT_PUBLISHER_COUNTRY = 'Nederland';

export const ROAD_KIND = {
  E: { label: 'Autosnelweg · E-weg', badge: 'e', groupTitle: 'Autosnelwegen met een E-nummer' },
  A: { label: 'Autosnelweg', badge: 'a', groupTitle: 'Autosnelwegen met een A-nummer' },
  R: { label: 'Ring', badge: 'r', groupTitle: 'Ringwegen (R-wegen)' },
  N: { label: 'Gewestweg · N-weg', badge: 'n', groupTitle: 'Gewestwegen (N-wegen)' },
  overig: { label: 'Weg', badge: 'lokaal', groupTitle: 'Andere wegen' },
};

/**
 * Publisher lines for colofon, contact, privacy and over, from site.config `owner`. All fields are
 * optional; with an empty `owner.name` the pages call the site a private initiative. The publisher
 * lives in the Netherlands, so the place is given with its country: a reader in Flanders does not
 * know where Almkerk lies. Plain text: the values go into Markdown, which escapes them.
 */
export function publisherVars(owner) {
  const field = (key) => String(owner?.[key] ?? '').trim();
  const [name, address, city, kvk, btw] = ['name', 'address', 'city', 'kvk', 'btw'].map(field);
  const country = field('country') || DEFAULT_PUBLISHER_COUNTRY;
  const inCity = city ? ` (${city}, ${country})` : '';
  // The address belongs in colofon and contact; "Over" names the maker, not the street.
  const who = name ? `${name}${address ? `, ${address}, ${country}` : inCity}` : '';
  const maker = name ? `${name}${inCity}` : '';
  return {
    sentence: who ? `Wegwerk België wordt uitgegeven door ${who}.` : 'Wegwerk België is een privé-initiatief.',
    byline: maker
      ? `Wegwerk België wordt gemaakt en onderhouden door ${maker}, los van de wegbeheerders.`
      : 'Wegwerk België wordt onafhankelijk gemaakt en onderhouden, los van de wegbeheerders.',
    // The privacy statement names the controller (AVG art. 13: identity and contact details).
    controller: who ? `${who}, de uitgever van Wegwerk België` : 'de uitgever van Wegwerk België, een privé-initiatief',
    registration: kvk ? `Ingeschreven in ${country} onder KvK-nummer ${kvk}${btw ? `, btw-nummer ${btw}` : ''}.` : '',
  };
}

export function roadKind(type) {
  return ROAD_KIND[type] ?? ROAD_KIND.overig;
}

/** "a, b en c" */
export function joinDutch(items) {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} en ${list[list.length - 1]}`;
}

/** "A, B, C en nog 4 andere gemeenten", or "A, B en C" when nothing is left out. */
function joinWithRest(names, shown, one, many) {
  const list = names.slice(0, shown);
  const rest = names.length - list.length;
  return rest > 0 ? `${list.join(', ')} en nog ${rest} andere ${rest === 1 ? one : many}` : joinDutch(list);
}

/** Most publishers one answer names; the others become "nog N andere". */
const AUTHORITIES_SHOWN = 5;

/**
 * Who filed the meldingen of a page, from its snapshot (`authorities`, entity-snapshot.ts), as one
 * HTML sentence: "Op ma 7 dec 14:12 kwamen de 9 meldingen op de N70 van Stad Sint-Niklaas (7) en
 * Fluvius (2)." Null without publishers, so the caller falls back to its general text. The answer
 * is the page's own data, stamped with its moment because the page script does not refresh it.
 * @param {readonly { name: string, count: number }[] | null | undefined} authorities
 * @param {string} where   "op de N70", "in Ledeberg" (plain text)
 * @param {string} asOf    "ma 7 dec 14:12"
 * @param {number | null} [count]  the page's own count; meldingen without a publisher then still
 *   add up to it ("en 1 zonder opgegeven bron")
 */
export function authoritySentence(authorities, where, asOf, count = null) {
  const list = Array.isArray(authorities) ? authorities.filter((a) => a && typeof a.name === 'string' && a.name.trim() && a.count > 0) : [];
  if (list.length === 0) return null;
  const at = asOf ? `Op ${escapeHtml(asOf)} ` : '';
  const here = escapeHtml(where);
  const reported = list.reduce((sum, a) => sum + a.count, 0);
  const unnamed = Number.isFinite(count) && count > reported ? count - reported : 0;
  const total = reported + unnamed;
  if (total === 1) return `${at ? `${at}was er` : 'Er was'} één melding ${here}, ingegeven door ${escapeHtml(list[0].name)}.`;
  const named = list.slice(0, AUTHORITIES_SHOWN).map((a) => `${escapeHtml(a.name)} (${a.count})`);
  const rest = list.length - named.length;
  if (rest > 0) named.push(`nog ${rest} andere`);
  if (unnamed > 0) named.push(`${unnamed} zonder opgegeven bron`);
  const from = list.length === 1 && unnamed === 0 ? escapeHtml(list[0].name) : joinDutch(named);
  return at ? `${at}kwamen de ${total} meldingen ${here} van ${from}.` : `De ${total} meldingen ${here} kwamen van ${from}.`;
}

/** Meta descriptions: Google shows ~155–160 characters. */
export const DESCRIPTION_MAX = 158;

/**
 * Pick the first variant that fits within `max` characters, so a meta description degrades
 * gracefully (drop the optional details) instead of being cut off mid-sentence. The last
 * variant is clamped as a final resort.
 */
export function fitText(variants, max = DESCRIPTION_MAX) {
  const list = variants.filter((v) => typeof v === 'string' && v.trim() !== '');
  for (const v of list) {
    const s = v.replace(/\s+/g, ' ').trim();
    if (s.length <= max) return s;
  }
  return clampText(list[list.length - 1] ?? '', max);
}

/** Titles: Google shows about 60 characters before it cuts the title off or rewrites it. */
export const TITLE_MAX = 60;

/**
 * First title variant that fits `TITLE_MAX`. A title is never cut off with "…": when nothing fits,
 * the last (shortest) variant is used whole, because it carries the part that keeps it unique.
 */
export function fitTitle(variants) {
  const list = variants.filter((v) => typeof v === 'string' && v.trim() !== '').map((v) => v.replace(/\s+/g, ' ').trim());
  return list.find((v) => v.length <= TITLE_MAX) ?? list[list.length - 1] ?? '';
}

/** Trim a description to ~`max` chars at a word boundary. */
export function clampText(text, max = DESCRIPTION_MAX) {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).replace(/[,;:–-]$/, '')}…`;
}

const LOCALE = 'nl-BE';
const TIME_ZONE = 'Europe/Brussels';
const BE_DATE = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric' });
const BE_DATETIME = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : BE_DATE.format(d);
}

export function fmtDateTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : BE_DATETIME.format(d).replace(' om ', ', ');
}

const BE_DAY_PARTS = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' });
const MS_DAY = 24 * 60 * 60 * 1000;

function dayParts(ms) {
  const parts = Object.fromEntries(BE_DAY_PARTS.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const bare = (v) => String(v ?? '').replace(/\.$/, '');
  return { weekday: bare(parts.weekday), day: parts.day, month: bare(parts.month) };
}

/** "di 20 okt": the Brussels day of `iso`, for the title of /vandaag/. '' for a bad date. */
export function todayLabel(iso) {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const { weekday, day, month } = dayParts(ms);
  return `${weekday} ${day} ${month}`;
}

/**
 * "23–26 okt" or "30 okt – 2 nov": Friday to Monday of the weekend /dit-weekend/ shows, for its
 * title. The page is rebuilt once a day, so the label must hold for the whole day after the build:
 * on Saturday and Sunday it is the weekend in progress, from Monday on the coming one. Noon keeps
 * the day arithmetic clear of daylight-saving changes. '' for a bad date.
 */
export function weekendLabel(iso) {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const [y, m, d] = new Date(ms).toLocaleDateString('en-CA', { timeZone: TIME_ZONE }).split('-').map(Number);
  const noon = Date.UTC(y, m - 1, d, 12);
  const offset = [-2, 4, 3, 2, 1, 0, -1][new Date(noon).getUTCDay()]; // Sunday … Saturday → Friday
  const friday = dayParts(noon + offset * MS_DAY);
  const monday = dayParts(noon + (offset + 3) * MS_DAY);
  return friday.month === monday.month
    ? `${friday.day}–${monday.day} ${monday.month}`
    : `${friday.day} ${friday.month} – ${monday.day} ${monday.month}`;
}

/**
 * Title of /dit-weekend/ with the main roads of the build: the search term and the weekend first,
 * then up to three roads of the block above the list, in its order (closed roads first):
 * "Wegenwerken dit weekend (4–7 dec): E40, R0 en E17". The weekend in the title dates the roads, so
 * an old copy at Google reads as last weekend's, not as wrong. '' without roads or without a
 * usable date: the page keeps its own title.
 * @param {readonly { road: string }[]} lines   ListView.motorways
 * @param {string} label                       weekendLabel() of the build
 */
export function weekendListTitle(lines, label) {
  const roads = (lines ?? []).map((l) => l.road).filter(Boolean);
  if (!label || roads.length === 0) return '';
  const head = `Wegenwerken dit weekend (${label})`;
  const variants = [3, 2, 1].filter((n) => n <= roads.length).map((n) => `${head}: ${joinDutch(roads.slice(0, n))}`);
  return fitTitle([...variants, `${head}: wat is afgesloten?`]);
}

/**
 * Description of /dit-weekend/ with the main roads: where the first ones are closed, how many
 * more, and the moment of the data ("Stand ma 30 nov 17:04.", never left out: Google shows a
 * description for days). '' without roads or without that moment: the page keeps its own text.
 * @param {readonly { road: string, place?: string }[]} lines   ListView.motorways
 * @param {string} label   weekendLabel() of the build
 * @param {string} asOf    the snapshot's moment ("ma 30 nov 17:04")
 */
export function weekendListDescription(lines, label, asOf) {
  const list = (lines ?? []).filter((l) => l?.road);
  if (!label || !asOf || list.length === 0) return '';
  const head = `Dit weekend (${label}) afgesloten op`;
  const tail = 'Alle afsluitingen van vrijdagavond tot maandagochtend.';
  const stamp = `Stand ${asOf}.`;
  const named = (n, withPlace) => {
    const shown = list.slice(0, n).map((l) => `de ${l.road}${withPlace && l.place ? ` ${l.place}` : ''}`);
    const rest = list.length - shown.length;
    return joinDutch(rest > 0 ? [...shown, `${rest} ${rest === 1 ? 'andere grote weg' : 'andere grote wegen'}`] : shown);
  };
  const variants = [];
  for (const n of [3, 2, 1]) variants.push(`${head} ${named(n, true)}. ${tail} ${stamp}`, `${head} ${named(n, true)}. ${stamp}`);
  for (const n of [3, 2, 1]) variants.push(`${head} ${named(n, false)}. ${stamp}`);
  const fits = variants.map((v) => v.replace(/\s+/g, ' ').trim()).find((v) => v.length <= DESCRIPTION_MAX);
  return fits ?? '';
}

/* ------------------------------------------------------------------------------------------ */
/* Roads                                                                                      */
/* ------------------------------------------------------------------------------------------ */

const ROAD_CODE_RE = /^[EARN]\d+[a-z]?$/i;
const RING_RE = /\bring\b/i;

/** A road number used as the end of a route needs an article: "naar de A12". */
function withArticle(place) {
  return ROAD_CODE_RE.test(place) ? `de ${place}` : place;
}

const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/**
 * Split the `names` of a road (wegen.json) into what they are: routes ("Antwerpen → Gent →
 * Kortrijk" becomes the stops in order), the name of a ring ("Ring rond Brussel") and local names
 * ("Boomsesteenweg").
 * @returns {{ routes: string[][], ring: string, local: string[] }}
 */
export function analyseRoadNames(names = []) {
  const routes = [];
  const local = [];
  let ring = '';
  for (const raw of names ?? []) {
    const name = String(raw ?? '').trim();
    if (!name) continue;
    const stops = name.split(/\s*(?:→|->|—>|=>)\s*/).filter(Boolean);
    if (stops.length >= 2) routes.push(stops);
    else if (RING_RE.test(name) && !ring) ring = name;
    else if (!ROAD_CODE_RE.test(name) && !local.includes(name)) local.push(name);
  }
  return { routes, ring, local };
}

/** "Ring Brussel" from "Ring rond Brussel", "Grote ring Antwerpen" from "Grote ring rond Antwerpen". */
function ringShort(ring) {
  return ring.replace(/\s+(rond|om|van)\s+/i, ' ');
}

const routePhrase = (stops) => {
  const from = withArticle(stops[0]);
  const to = withArticle(stops[stops.length - 1]);
  const via = stops.slice(1, -1);
  return via.length ? `van ${from} via ${joinDutch(via)} naar ${to}` : `van ${from} naar ${to}`;
};

/** "De E17 loopt van Antwerpen via Gent naar Kortrijk." or "De R0 is de ring rond Brussel." */
function courseSentence(road, { routes, ring }) {
  if (routes.length) return `De ${road} loopt ${joinDutch(routes.map(routePhrase))}.`;
  if (ring) return `De ${road} is de ${lowerFirst(ring)}.`;
  return '';
}

/** What kind of road it is, with its other numbers: one short sentence per page. */
function kindSentence(entry, hasCourse) {
  const { road, type } = entry;
  const aliases = (entry.aliases ?? []).filter(Boolean);
  const also = aliases.length ? ` en draagt ook ${aliases.length === 1 ? 'het nummer' : 'de nummers'} ${joinDutch(aliases)}` : '';
  switch (type) {
    case 'E':
      return `${hasCourse ? 'De weg' : `De ${road}`} is een autosnelweg${also}.`;
    case 'A':
      return `${hasCourse ? 'De weg' : `De ${road}`} is een autosnelweg zonder E-nummer${also}.`;
    case 'R':
      return hasCourse ? '' : `De ${road} is een ringweg.`;
    case 'N':
      return hasCourse ? '' : `De ${road} is een gewestweg.`;
    default:
      return '';
  }
}

/**
 * Where the road lies, from the places its line passes (road-places.mjs):
 * "In Vlaanderen ligt de N70 in Oost-Vlaanderen en Antwerpen. De weg loopt door of langs Lochristi,
 * Lokeren, Sint-Niklaas en nog 3 andere gemeenten."
 * @param {{ gemeenten?: readonly string[], provinces?: readonly string[] }} facts
 */
function whereSentences(road, facts) {
  const out = [];
  const provinces = [...(facts?.provinces ?? [])];
  const gemeenten = [...(facts?.gemeenten ?? [])];
  if (provinces.length === 1) out.push(`De ${road} ligt in de provincie ${provinces[0]}.`);
  else if (provinces.length > 1) out.push(`De ${road} ligt in de provincies ${joinDutch(provinces)}.`);
  if (gemeenten.length === 1) out.push(`De weg loopt door of langs ${gemeenten[0]}.`);
  else if (gemeenten.length > 1) out.push(`De weg loopt door of langs ${joinWithRest(gemeenten, 6, 'gemeente', 'gemeenten')}.`);
  return out;
}

/**
 * Pre-rendered intro (HTML) of a road page: its course, its kind and other numbers, the provinces
 * and places it passes. How fresh the data is stands in the stamp above the list.
 * @param {{ road: string, type?: string, names?: string[], aliases?: string[] }} entry
 * @param {{ gemeenten?: readonly string[], provinces?: readonly string[] }} [facts]
 * @param {string} [summary]  the page's own numbers (melding-facts.mjs summaryHtml), in place of
 *   the general "Hieronder staan …" sentence every road page had (2026-12-21)
 */
export function roadIntro(entry, facts = {}, summary = '') {
  const { road, type } = entry;
  const names = analyseRoadNames(entry.names);
  const parts = [];
  const course = courseSentence(road, names);
  if (course) parts.push(course);
  const kind = kindSentence(entry, Boolean(course));
  if (kind) parts.push(kind);
  parts.push(...whereSentences(road, facts));
  if (names.local.length === 1) parts.push(`Een deel van de weg heet ook ${names.local[0]}.`);
  else if (names.local.length > 1) parts.push(`Delen van de weg heten ook ${joinDutch(names.local.slice(0, 6))}.`);
  const first = `<p>${escapeHtml(parts.join(' '))}</p>`;
  if (summary) return first + summary;
  const traffic = MAIN_ROAD_TYPES.has(type) ? ', met de files en ongevallen van dit moment' : '';
  const second = `<p>Hieronder staan de werken, afsluitingen en omleidingen op de ${escapeHtml(road)} die nu gelden of binnen 30 dagen beginnen${traffic}.</p>`;
  return first + second;
}

/** " (Antwerpen – Kortrijk)" or " (ring rond Brussel)"; '' for a road with several routes or none. */
export function roadRouteShort(entry) {
  const { routes, ring } = analyseRoadNames(entry.names);
  if (routes.length === 1) return ` (${routes[0][0]} – ${routes[0][routes[0].length - 1]})`;
  if (routes.length === 0 && ring) return ` (${lowerFirst(ring)})`;
  return '';
}

/**
 * Entity-page titles and descriptions: the search term first, at most `TITLE_MAX` characters, and
 * no " | Wegwerk België" (Google adds the site name itself). Descriptions end with how fresh the
 * data is.
 */
export const FRESHNESS = 'Elk kwartier bijgewerkt.';

/**
 * "E40: werken, afsluitingen en files vandaag"; a ring carries its name, which is what people type
 * ("R0 Ring Brussel: …"). An N-road has no traffic-jam data to speak of and says "omleidingen".
 * @param {{ road: string, type?: string, names?: string[] }} entry
 */
export function roadTitle(entry) {
  const { road, type } = entry;
  if (!MAIN_ROAD_TYPES.has(type)) return fitTitle([`${road}: wegenwerken, afsluitingen en omleidingen vandaag`, `${road}: wegenwerken en afsluitingen`]);
  const plain = `${road}: werken, afsluitingen en files vandaag`;
  const { ring, routes } = analyseRoadNames(entry.names);
  if (type !== 'R' || !ring || routes.length) return fitTitle([plain]);
  const named = `${road} ${ringShort(ring)}`;
  return fitTitle([`${named}: werken, afsluitingen en files vandaag`, `${named}: werken en afsluitingen vandaag`, plain]);
}

/** "Wegenwerken E40", "Wegenwerken R0 (ring rond Brussel)". */
export function roadHeading(entry) {
  const { ring, routes } = analyseRoadNames(entry.names);
  return entry.type === 'R' && ring && !routes.length ? `Wegenwerken ${entry.road} (${lowerFirst(ring)})` : `Wegenwerken ${entry.road}`;
}

/**
 * With the build's answer for today (snapshot.mjs, the question block's first answer) the
 * description of a motorway or ring gives the answer itself, the number of meldingen and the
 * moment of the data. Google shows it for days, so the stamp is never left out; when the answer is
 * too long to fit with it, the fixed text. Other roads name the places they pass.
 * @param {{ road: string, type?: string, names?: string[], aliases?: string[] }} entry
 * @param {{ todayAnswer?: string, count?: number | null, asOf?: string } | null} [live]
 * @param {{ gemeenten?: readonly string[] }} [facts]
 */
export function roadDescription(entry, live = null, facts = {}) {
  const { road, type } = entry;
  const main = MAIN_ROAD_TYPES.has(type);
  const route = roadRouteShort(entry);
  const aliases = (entry.aliases ?? []).filter(Boolean);
  const alias = aliases.length ? `, ook ${joinDutch(aliases)}` : '';
  const along = (facts?.gemeenten ?? []).slice(0, 3);
  const alongText = along.length ? ` langs ${joinDutch(along)}` : '';
  const fixed = main
    ? [
        `Werken op de ${road}${route}${alias}: wat is vandaag afgesloten, waar staat file en wat begint binnen 30 dagen? ${FRESHNESS}`,
        `Werken op de ${road}${route}: wat is vandaag afgesloten, waar staat file en wat begint binnen 30 dagen? ${FRESHNESS}`,
        `Werken op de ${road}: wat is vandaag afgesloten, waar staat file en wat begint binnen 30 dagen? ${FRESHNESS}`,
      ]
    : [
        `Wegenwerken op de ${road}${alongText}: afgesloten stukken, omleidingen en hinder, vandaag en de komende 30 dagen. ${FRESHNESS}`,
        `Wegenwerken op de ${road}: afgesloten stukken, omleidingen en hinder, vandaag en de komende 30 dagen. ${FRESHNESS}`,
      ];
  const answer = String(live?.todayAnswer ?? '').trim();
  const asOf = String(live?.asOf ?? '').trim();
  if (!main || !answer || !asOf) return fitText(fixed);
  const n = live.count;
  const meldingen = Number.isFinite(n) && n > 0 ? (n === 1 ? '1 melding' : `${n.toLocaleString(LOCALE)} meldingen`) : '';
  const stamp = ` Stand ${asOf}.`;
  const today = `Is de ${road} vandaag afgesloten? ${answer}`;
  const variants = meldingen
    ? [`${today} ${meldingen} nu en de komende 30 dagen.${stamp}`, `${today} ${meldingen} in 30 dagen.${stamp}`, `${today}${stamp}`]
    : [`${today}${stamp}`];
  const withData = variants.map((v) => v.replace(/\s+/g, ' ').trim()).find((v) => v.length <= DESCRIPTION_MAX);
  return withData ?? fitText(fixed);
}

/**
 * The questions the data above them does not answer. With a snapshot that names publishers, "who"
 * is answered from the data (authoritySentence); without one, the general text per road type.
 * @param {{ road: string, type: string }} entry
 * @param {{ authorities?: readonly { name: string, count: number }[], asOf?: string, count?: number | null } | null} [data]
 */
export function roadFaq(entry, data = null) {
  const { road, type } = entry;
  const r = escapeHtml(road);
  const fromData = authoritySentence(data?.authorities, `op de ${road}`, data?.asOf ?? '', data?.count ?? null);
  const manager = MAIN_ROAD_TYPES.has(type)
    ? `In Vlaanderen beheert het Agentschap Wegen en Verkeer (AWV) de autosnelwegen en de grote ringen. De files en ongevallen op de ${r} komen van het Vlaams Verkeerscentrum.`
    : `N-wegen zijn in Vlaanderen meestal gewestwegen, in beheer van het Agentschap Wegen en Verkeer (AWV). Binnen een gemeente kan een stuk van de ${r} van de gemeente zelf zijn.`;
  return [
    {
      q: `Hoe ver vooruit staan werken op de ${road} hier?`,
      a: `We tonen wat nu geldt en wat binnen 30 dagen begint. Een werf op de ${r} staat hier zodra ze in een van onze bronnen is ingegeven; hoe vroeg dat gebeurt, verschilt per werf. Wat er dit weekend in heel Vlaanderen afgesloten is, staat bij <a href="/dit-weekend/">dit weekend</a>.`,
    },
    fromData
      ? { q: `Wie heeft de werken op de ${road} gemeld?`, a: `${fromData} Bij elke melding in de lijst staat de bron.` }
      : { q: `Wie beheert de ${road}?`, a: `${manager} Bij elke melding in de lijst staat wie ze heeft ingegeven.` },
  ];
}

/* ------------------------------------------------------------------------------------------ */
/* Places                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/**
 * Whether a gemeente has a deelgemeente of its own name (Gent, Aalst). A fusion gemeente like
 * Tielt-Winge has none.
 */
export function hasSameNameKern(gemeente, woonplaatsen) {
  return woonplaatsen.some((w) => w.naam === gemeente.naam);
}

/**
 * How a title names the place. A deelgemeente keeps its gemeente: 26 names occur twice in the
 * register. A deelgemeente named like its gemeente has no page (pages.mjs mergedWoonplaatsen);
 * should one be rendered anyway, it says "(deelgemeente)" and does not repeat the gemeente title.
 */
function placeWho(place, kind) {
  if (kind === 'gemeente') return place.naam;
  return place.naam === place.gemeente || !place.gemeente ? `${place.naam} (deelgemeente)` : `${place.naam} (${place.gemeente})`;
}

/**
 * " (Oost-Vlaanderen)" after a place name. Antwerpen and Limburg are also the name of a city or
 * a region, so next to the same word the province says what it is: "Antwerpen (provincie Antwerpen)".
 */
function provinceNote(place) {
  if (!place.prov) return '';
  const repeats = place.prov === place.naam || place.prov === place.gemeente;
  return repeats ? ` (provincie ${place.prov})` : ` (${place.prov})`;
}

/** "Wegenwerken Gent: afsluitingen en omleidingen vandaag", shorter for a long name. */
export function placeTitle(place, kind) {
  const who = placeWho(place, kind);
  return fitTitle([
    `Wegenwerken ${who}: afsluitingen en omleidingen vandaag`,
    `Wegenwerken ${who}: afsluitingen en omleidingen`,
    `Wegenwerken ${who}: afsluitingen vandaag`,
    `Wegenwerken ${who}`,
  ]);
}

/**
 * The description names what makes the page its own: the province and, for a gemeente, its first
 * deelgemeenten ("Ook voor Drongen, Gentbrugge en Ledeberg.").
 * @param {{ places?: readonly string[] }} [facts]  names of the deelgemeenten of a gemeente
 */
export function placeDescription(place, kind, facts = {}) {
  const what = 'afgesloten straten, omleidingen en hinder, vandaag en de komende 30 dagen.';
  const prov = provinceNote(place);
  if (kind === 'gemeente') {
    const others = (facts?.places ?? []).filter((n) => n !== place.naam).slice(0, 3);
    const also = others.length ? ` Ook voor ${joinDutch(others)}.` : '';
    return fitText([
      `Wegenwerken in ${place.naam}${prov}: ${what}${also} ${FRESHNESS}`,
      `Wegenwerken in ${place.naam}${prov}: ${what}${also}`,
      `Wegenwerken in ${place.naam}${prov}: ${what} ${FRESHNESS}`,
      `Wegenwerken in ${place.naam}: ${what}`,
    ]);
  }
  const where = place.naam === place.gemeente || !place.gemeente
    ? `de deelgemeente ${place.naam}${prov}`
    : `${place.naam}, deelgemeente van ${place.gemeente}${prov}`;
  // The gemeente stays in every variant: it tells apart the names that occur twice.
  return fitText([`Wegenwerken in ${where}: ${what} ${FRESHNESS}`, `Wegenwerken in ${where}: ${what}`]);
}

export function placeHeading(place, kind) {
  return `Wegenwerken ${placeWho(place, kind)}`;
}

/**
 * A pre-rendered link to the map at a point. The state goes after `#` (web/src/ui/map-link.ts
 * `mapHashHref`): to a crawler the link is `/`, not one of thousands of `/?c=` URLs robots.txt blocks.
 */
export function mapHref(lon, lat, zoom) {
  return `/#c=${lon.toFixed(4)},${lat.toFixed(4)}&z=${zoom}`;
}

/** "Door of langs Gent lopen de E17, de E40 en de R4." */
function roadsSentence(naam, roads) {
  const list = (roads ?? []).slice(0, 6);
  if (list.length === 0) return '';
  return `Door of langs ${naam} ${list.length === 1 ? 'loopt' : 'lopen'} ${joinDutch(list.map((r) => `de ${r}`))}.`;
}

/**
 * Pre-rendered intro of a place page: where it lies, its deelgemeenten, the numbered roads that
 * pass it and the gemeenten around it. How the meldingen get here is told once, in
 * /uitleg/waar-komt-de-data-vandaan/.
 * @param {object} place
 * @param {'gemeente' | 'woonplaats'} kind
 * @param {readonly { naam: string }[]} woonplaatsen  the other places of the gemeente
 * @param {{ roads?: readonly string[], neighbours?: readonly string[] }} [facts]
 * @param {string} [summary]  the page's own numbers (melding-facts.mjs summaryHtml), in place of
 *   the general "Hieronder staan …" sentence every place page had (2026-12-21)
 */
export function placeIntro(place, kind, woonplaatsen, facts = {}, summary = '') {
  const naam = place.naam;
  const prov = place.prov ?? '';
  const parts = [];
  if (kind === 'gemeente') {
    const names = woonplaatsen.map((w) => w.naam).filter((n) => n !== naam);
    parts.push(prov ? `${naam} ligt in de provincie ${prov}.` : '');
    if (names.length === 1) parts.push(`Bij ${naam} hoort ook de deelgemeente ${names[0]}; die heeft hieronder een eigen pagina.`);
    else if (names.length > 1) parts.push(`Bij ${naam} horen de deelgemeenten ${joinWithRest(names, 8, 'deelgemeente', 'deelgemeenten')}; elke deelgemeente heeft hieronder een eigen pagina.`);
    parts.push(roadsSentence(naam, facts?.roads));
    const near = (facts?.neighbours ?? []).slice(0, 4);
    if (near.length) parts.push(`In de buurt ${near.length === 1 ? 'ligt' : 'liggen'} ${joinDutch(near)}.`);
  } else {
    const own = naam === place.gemeente || !place.gemeente;
    parts.push(
      own
        ? `Deze pagina gaat over ${naam} zelf, zonder de andere deelgemeenten${prov ? ` (provincie ${prov})` : ''}.`
        : `${naam} is een deelgemeente van ${place.gemeente}${prov ? `, in de provincie ${prov}` : ''}.`,
    );
    parts.push(roadsSentence(naam, facts?.roads));
  }
  const first = `<p>${escapeHtml(parts.filter(Boolean).join(' '))}</p>`;
  if (summary) return first + summary;
  const second = `<p>Hieronder staan de wegenwerken, afgesloten straten en omleidingen in ${escapeHtml(naam)} die nu gelden of binnen 30 dagen beginnen.</p>`;
  return first + second;
}

/**
 * Questions about a place that the data above them does not answer. With a snapshot that names
 * publishers, "who" is answered from the data (authoritySentence); without one, the general text.
 * @param {{ authorities?: readonly { name: string, count: number }[], asOf?: string, count?: number | null } | null} [data]
 */
export function placeFaq(place, kind, data = null) {
  const gemeente = escapeHtml(kind === 'gemeente' ? place.naam : place.gemeente || place.naam);
  // Plain text: the template escapes `q` itself (`{{q}}`), `a` is HTML (`{{{a}}}`).
  const here = `in ${place.naam}`;
  const fromData = authoritySentence(data?.authorities, here, data?.asOf ?? '', data?.count ?? null);
  const contact = `Met een vraag over bereikbaarheid of hinder kan je bij de gemeente ${gemeente} terecht.`;
  if (fromData) return [{ q: `Wie heeft de werken ${here} gemeld?`, a: `${fromData} ${contact}` }];
  return [
    {
      q: `Bij wie kan je terecht met een vraag over een werf ${here}?`,
      a: `${contact} Bij elke melding staat wie ze heeft ingegeven.`,
    },
  ];
}
