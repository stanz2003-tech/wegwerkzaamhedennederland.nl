/**
 * Dutch copy for the generated entity pages: labels, intros, titles and descriptions. Built from
 * the static facts we actually have (names, gemeente, provincie, road/water) and, in a description,
 * the closures that still hold a week from now — no live counts, no promises we cannot keep.
 */

import { escapeHtml } from './render.mjs';

export const PLANNING_REFRESH_MINUTES = 15;

export const ROAD_KIND = {
  A: { label: 'Autosnelweg · rijksweg', badge: 'a', groupTitle: 'Autosnelwegen (A-wegen)' },
  N: { label: 'N-weg · provinciale weg of rijksweg', badge: 'n', groupTitle: 'N-wegen' },
  S: { label: 'Stadsroute', badge: 's', groupTitle: 'Stadsroutes (s-wegen)' },
  E: { label: 'Europese route', badge: 'e', groupTitle: 'Europese routes (E-wegen)' },
  overig: { label: 'Weg', badge: 'lokaal', groupTitle: 'Overige wegen' },
};

/**
 * Publisher lines for colofon, contact and over, from site.config `owner`. All fields are
 * optional: since 2026-10-25 the site names its maker by first name only (for the AdSense
 * review); with an empty `owner.name` the pages call Wegwerk a private initiative. Without a KvK
 * number nothing is said about registration: a "once registered" promise reads as an unfinished
 * site. Dutch law (art. 3:15d BW) asks a site
 * that earns money for the publisher's name and geographic address (`owner.address`, e.g.
 * "Dorpsstraat 1, 1234 AB Utrecht"), and the KvK and btw numbers once registered; `owner.city`
 * alone is the lighter option. Plain text: the values go into Markdown, which escapes them.
 */
export function publisherVars(owner) {
  const field = (key) => String(owner?.[key] ?? '').trim();
  const [name, address, city, kvk, btw] = ['name', 'address', 'city', 'kvk', 'btw'].map(field);
  const inCity = city ? ` (${city})` : '';
  // The address belongs in colofon and contact; "Over" names the maker, not the street.
  const who = name ? `${name}${address ? `, ${address}` : inCity}` : '';
  const maker = name ? `${name}${inCity}` : '';
  return {
    sentence: who ? `Wegwerk wordt uitgegeven door ${who}.` : 'Wegwerk is een particulier initiatief.',
    byline: maker ? `Wegwerk wordt gemaakt en onderhouden door ${maker}, los van de wegbeheerders.` : 'Wegwerk wordt onafhankelijk gemaakt en onderhouden, los van de wegbeheerders.',
    // The privacy statement names the controller (AVG art. 13: identity and contact details).
    controller: who ? `${who}, de uitgever van Wegwerk` : 'de uitgever van Wegwerk, een particulier initiatief',
    registration: kvk
      ? `KvK-nummer ${kvk}${btw ? `, btw-identificatienummer ${btw}` : ''}.`
      : '',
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

/**
 * Titles: Google shows about 60 characters before it cuts the title off or rewrites it (on
 * 2026-10-20 the 76–89 character titles showed up as "Wegwerkzaamheden A12 - WEGWERK Nederland").
 */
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

const NL_DATE = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'long', year: 'numeric' });
const NL_DATETIME = new Intl.DateTimeFormat('nl-NL', {
  timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : NL_DATE.format(d);
}

export function fmtDateTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : NL_DATETIME.format(d).replace(' om ', ', ');
}

const NL_DAY_PARTS = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short' });
const MS_DAY = 24 * 60 * 60 * 1000;

function dayParts(ms) {
  const parts = Object.fromEntries(NL_DAY_PARTS.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday, day: parts.day, month: parts.month };
}

/** "di 20 okt": the Amsterdam day of `iso`, for the title of /vandaag/. '' for a bad date. */
export function todayLabel(iso) {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const { weekday, day, month } = dayParts(ms);
  return `${weekday} ${day} ${month}`;
}

/**
 * "23–26 okt" or "30 okt – 2 nov": Friday to Monday of the weekend /dit-weekend/ shows, for its
 * title. The page is rebuilt once a day (deploy.yml, 04:41 UTC), so the label must hold for the
 * whole day after the build: on Saturday and Sunday it is the weekend in progress, from Monday on
 * the coming one (the map's own window, web/src/data/time.ts, still looks back until Monday 06:00).
 * Noon keeps the day arithmetic clear of daylight-saving changes. '' for a bad date.
 */
export function weekendLabel(iso) {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const [y, m, d] = new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/Amsterdam' }).split('-').map(Number);
  const noon = Date.UTC(y, m - 1, d, 12);
  const offset = [-2, 4, 3, 2, 1, 0, -1][new Date(noon).getUTCDay()]; // Sunday … Saturday → Friday
  const friday = dayParts(noon + offset * MS_DAY);
  const monday = dayParts(noon + (offset + 3) * MS_DAY);
  return friday.month === monday.month
    ? `${friday.day}–${monday.day} ${monday.month}`
    : `${friday.day} ${friday.month} – ${monday.day} ${monday.month}`;
}

/**
 * Title of /dit-weekend/ with the motorways of the build (groei-onderzoek 2026-11 §2.3): the
 * search term and the weekend first, then up to three roads from the "Snelwegen dit weekend"
 * block, in its order ("weg dicht" first): "Wegafsluitingen dit weekend (4–7 dec): A2, A7 en A15".
 * The weekend in the title dates the roads, so an old copy at Google reads as last weekend's, not
 * as wrong. '' without motorways or without a usable date: the page keeps its own title.
 * @param {readonly { road: string }[]} lines   ListView.motorways
 * @param {string} label                       weekendLabel() of the build
 */
export function weekendListTitle(lines, label) {
  const roads = (lines ?? []).map((l) => l.road).filter(Boolean);
  if (!label || roads.length === 0) return '';
  const head = `Wegafsluitingen dit weekend (${label})`;
  const variants = [3, 2, 1].filter((n) => n <= roads.length).map((n) => `${head}: ${joinDutch(roads.slice(0, n))}`);
  return fitTitle([...variants, `${head}: wat is dicht?`]);
}

/**
 * Description of /dit-weekend/ with the motorways: where the first ones are closed, how many more,
 * and the moment of the data ("Stand ma 30 nov 17:04.", never left out: Google shows a description
 * for days). '' without motorways or without that moment: the page keeps its own description.
 * @param {readonly { road: string, place?: string }[]} lines   ListView.motorways
 * @param {string} label   weekendLabel() of the build
 * @param {string} asOf    the snapshot's moment ("ma 30 nov 17:04")
 */
export function weekendListDescription(lines, label, asOf) {
  const list = (lines ?? []).filter((l) => l?.road);
  if (!label || !asOf || list.length === 0) return '';
  const head = `Wegafsluitingen dit weekend (${label}) op`;
  const tail = 'Alle afsluitingen van vrijdagavond tot maandagochtend.';
  const stamp = `Stand ${asOf}.`;
  const named = (n, withPlace) => {
    const shown = list.slice(0, n).map((l) => `de ${l.road}${withPlace && l.place ? ` ${l.place}` : ''}`);
    const rest = list.length - shown.length;
    return joinDutch(rest > 0 ? [...shown, `${rest} ${rest === 1 ? 'andere snelweg' : 'andere snelwegen'}`] : shown);
  };
  const variants = [];
  for (const n of [3, 2, 1]) variants.push(`${head} ${named(n, true)}. ${tail} ${stamp}`, `${head} ${named(n, true)}. ${stamp}`);
  for (const n of [3, 2, 1]) variants.push(`${head} ${named(n, false)}. ${stamp}`);
  const fits = variants.map((v) => v.replace(/\s+/g, ' ').trim()).find((v) => v.length <= DESCRIPTION_MAX);
  return fits ?? '';
}

/**
 * Endpoint names that need an article in running text: borders/coasts ("de Duitse grens") and
 * road numbers, which VILD sometimes uses as a route endpoint ("de N842/s106").
 */
function withArticle(place) {
  if (/^[ANSEans]\d+[a-z]?(\/[ANSEans]\d+[a-z]?)*$/.test(place)) return `de ${place}`;
  return /(grens|kust)$/i.test(place) ? `de ${place}` : place;
}

/* ------------------------------------------------------------------------------------------ */
/* Roads                                                                                      */
/* ------------------------------------------------------------------------------------------ */

const ROAD_CODE_RE = /^[AENS]\d+[a-z]?(\/[AENS]\d+[a-z]?)*$/i;

/** Split `names` into route segments, E-codes and local road names. */
export function analyseRoadNames(names = []) {
  const segments = [];
  const eCodes = new Set();
  const local = [];
  for (const raw of names) {
    const name = String(raw ?? '').trim();
    if (!name) continue;
    const arrow = name.split(/\s*(?:→|->|—>|=>)\s*/);
    if (arrow.length === 2 && arrow[0] && arrow[1]) {
      segments.push({ from: arrow[0], to: arrow[1] });
      continue;
    }
    if (ROAD_CODE_RE.test(name)) {
      for (const code of name.split('/')) if (/^E\d+/i.test(code)) eCodes.add(code.toUpperCase());
      continue;
    }
    if (!local.includes(name)) local.push(name);
  }
  return { segments, eCodes: [...eCodes], local };
}

function routeSentence(road, segments) {
  if (!segments.length) return '';
  const chained = segments.every((s, i) => i === 0 || segments[i - 1].to === s.from);
  if (chained) {
    const via = [];
    for (let i = 1; i < segments.length; i++) if (!via.includes(segments[i].from)) via.push(segments[i].from);
    const from = withArticle(segments[0].from);
    const to = withArticle(segments[segments.length - 1].to);
    if (!via.length) return `De ${road} loopt van ${from} naar ${to}.`;
    const viaText = via.length > 5 ? `onder meer ${joinDutch(via.slice(0, 5))}` : joinDutch(via);
    return `De ${road} loopt van ${from} via ${viaText} naar ${to}.`;
  }
  const places = [];
  for (const s of segments) for (const p of [s.from, s.to]) if (!places.includes(p)) places.push(p);
  return `De ${road} verbindt onder meer ${joinDutch(places.slice(0, 6).map(withArticle))}.`;
}

function roadTypeSentence(road, type, hasRoute) {
  switch (type) {
    case 'A':
      return hasRoute
        ? `Als autosnelweg is de ${road} bijna overal in beheer bij Rijkswaterstaat; groot onderhoud wordt meestal 's nachts of in het weekend uitgevoerd en ruim vooraf aangemeld.`
        : `De ${road} is een autosnelweg (rijksweg), bijna overal in beheer bij Rijkswaterstaat; groot onderhoud wordt meestal 's nachts of in het weekend uitgevoerd en ruim vooraf aangemeld.`;
    case 'N':
      // With a route sentence this was the same sentence on all ~550 N-road pages ("De weg is een
      // N-weg: …"); who reported a melding stands in its own row.
      if (hasRoute) return '';
      return `De ${road} is een N-weg: meestal een provinciale weg, bij de lagere nummers vaak een rijksweg van Rijkswaterstaat.`;
    case 'S':
      return `${hasRoute ? 'De route is een stadsroute (s-weg)' : `De ${road} is een stadsroute (s-weg)`} in beheer bij de gemeente. Werkzaamheden worden door de gemeente en haar aannemers aangemeld in Melvin, het landelijke meldsysteem van de Nederlandse wegbeheerders.`;
    case 'E':
      return `De ${road} is een Europese route die over bestaande Nederlandse A- en N-wegen loopt; de meldingen komen van de wegbeheerders van die wegen.`;
    default:
      return `De meldingen voor de ${road} komen van de wegbeheerder die de weg onderhoudt.`;
  }
}

/**
 * "Over de A27" (HTML): where the road runs and whose it is. What the page shows and how fresh it
 * is stands above, with the data; said here it was the same sentence on ~600 road pages.
 */
export function roadIntro(entry) {
  const { road, type, names } = entry;
  const { segments, eCodes, local } = analyseRoadNames(names);
  const parts = [];
  const route = routeSentence(road, segments);
  if (route) parts.push(route);
  const typeSentence = roadTypeSentence(road, type, Boolean(route));
  if (typeSentence) parts.push(typeSentence);
  if (local.length === 1) parts.push(`Een deel van de weg staat ook bekend als ${local[0]}.`);
  else if (local.length > 1) parts.push(`Delen van de weg staan ook bekend als ${joinDutch(local.slice(0, 6))}.`);
  if (eCodes.length) parts.push(`De weg maakt deel uit van de Europese ${eCodes.length > 1 ? 'routes' : 'route'} ${joinDutch(eCodes)}.`);
  return `<p>${escapeHtml(parts.join(' '))}</p>`;
}

export function roadRouteShort(entry) {
  const { segments } = analyseRoadNames(entry.names);
  if (!segments.length) return '';
  return ` (${withArticle(segments[0].from)} – ${withArticle(segments[segments.length - 1].to)})`;
}

/**
 * Entity-page titles and descriptions (2026-10-20, docs/groei-onderzoek-2026-10.md): the search
 * term first, at most `TITLE_MAX` characters, a reason to click, and no " | Wegwerk" (Google adds
 * the site name itself). Descriptions open with the question people type and end with how fresh
 * the data is.
 */
export const FRESHNESS = 'Elk kwartier bijgewerkt.';

/**
 * What a page without data has to say about its closures (src/data/lasting.ts `LastingClosures`).
 * @type {{ named: readonly { name: string, when: string, tail?: string }[], others: number, through: string }}
 */
export const NO_CLOSURES = Object.freeze({ named: Object.freeze([]), others: 0, through: '' });

/**
 * A question answered with the closures that still hold a week from now (src/data/lasting.ts): "Is
 * de A27 dicht? Afgesloten: Merwedebrug–Nieuwendijk (vr 15 – ma 18 jan) en t/m 22 jan nog 8 plekken.
 * Elk kwartier bijgewerkt." Google shows it for days, so it holds dates and never "vandaag"; the
 * others are counted up to a day, because most have yet to start. '' without a closure to name, or
 * when not even one fits: the caller then has a text that is always true. "Verder in één richting"
 * (`tail`) goes before a second closure does, and the last sentence before either.
 * @param {string} question
 * @param {typeof NO_CLOSURES} closures
 * @param {[one: string, many: string]} noun   what the others are counted in: "plek", "plekken"
 */
export function closuresDescription(question, { named, others, through }, [one, many]) {
  const answer = (count, hasTails) => {
    const shown = named.slice(0, count).map((c) => `${c.name} (${hasTails && c.tail ? `${c.when}, ${c.tail}` : c.when})`);
    const rest = others + named.length - count;
    return `${question} Afgesloten: ${joinDutch(rest > 0 ? [...shown, `t/m ${through} nog ${rest} ${rest === 1 ? one : many}`] : shown)}.`;
  };
  const answers = named.map((_, i) => ({ whole: answer(i + 1, true), bare: answer(i + 1, false) })).reverse();
  const fresh = ({ whole, bare }) => [`${whole} ${FRESHNESS}`, ...(whole === bare ? [] : [whole, `${bare} ${FRESHNESS}`])];
  // Rather a closure without the last sentence than that sentence without a closure.
  return [...answers.flatMap(fresh), ...answers.map((a) => a.bare)].find((v) => v.length <= DESCRIPTION_MAX) ?? '';
}

/**
 * Motorway pages ask the question people type: "A28 afgesloten? Werkzaamheden vandaag en dit
 * weekend". People search motorways with a "now" question ("a28 afgesloten vandaag"), and the
 * 25 A-road pages got 74,600 impressions in 28 days at 1.5% CTR under one fixed title
 * (docs/groei-onderzoek-2026-11.md §2.2). From 23 to 30 November 2026 the title carried the
 * build day ("… vandaag (ma 23 nov)"); the CTR fell from 2.0% to 1.4% while the N-roads rose, and
 * Google kept showing yesterday's day, so the date is gone again. N- and S-roads keep the fixed
 * title, so the two groups can still be compared in Search Console.
 * @param {{ road: string, type?: string }} entry
 */
export function roadTitle(entry) {
  const fixed = [`${entry.road} afsluitingen & werkzaamheden: vandaag en dit weekend`, `${entry.road} afsluitingen & werkzaamheden`];
  if (entry.type === 'A') return fitTitle([`${entry.road} afgesloten? Werkzaamheden vandaag en dit weekend`, ...fixed]);
  return fitTitle(fixed);
}

/**
 * @param {{ road: string, names: string[] }} entry
 * @param {typeof NO_CLOSURES} [closures]   the lasting ones (closuresDescription)
 */
export function roadDescription(entry, closures = NO_CLOSURES) {
  const ask = `Is de ${entry.road} dicht?`;
  const what = `Afsluitingen en werkzaamheden op de ${entry.road}`;
  const route = roadRouteShort(entry);
  const fixed = [
    `${ask} ${what}${route}: vandaag, dit weekend en de komende 30 dagen, plus de files. ${FRESHNESS}`,
    `${ask} ${what}${route}: vandaag, dit weekend en de komende 30 dagen. ${FRESHNESS}`,
    `${ask} ${what}: vandaag, dit weekend en de komende 30 dagen, plus de files. ${FRESHNESS}`,
  ];
  return closuresDescription(ask, closures, ['plek', 'plekken']) || fitText(fixed);
}

/* ------------------------------------------------------------------------------------------ */
/* Places                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/**
 * The names people search for instead of the official one. "Den Bosch" stood nowhere on the
 * site, while /gemeente/s-hertogenbosch/ is the page with the most clicks.
 */
export const PLACE_ALIASES = new Map([
  ["'s-Hertogenbosch", 'Den Bosch'],
  ["'s-Gravenhage", 'Den Haag'],
]);

export function placeAlias(naam) {
  return PLACE_ALIASES.get(naam) ?? '';
}

/** "Den Bosch ('s-Hertogenbosch)", or just the name when it has no alias. */
function placeLabel(naam) {
  const alias = placeAlias(naam);
  return alias ? `${alias} (${naam})` : naam;
}

/**
 * Whether a gemeente has a woonplaats of its own name (Eindhoven, Utrecht: 227 of 342). People
 * then search for the place, not the gemeente, so its title and description drop "gemeente";
 * Haarlemmermeer or Altena keep it.
 */
export function hasSameNameKern(gemeente, woonplaatsen) {
  return woonplaatsen.some((w) => w.naam === gemeente.naam);
}

/**
 * `sameNameKern` (gemeente pages, see hasSameNameKern). A woonplaats keeps its gemeente in the
 * title: 70 woonplaats names occur twice. A woonplaats named like its gemeente has no page since
 * 2026-12-19 (pages.mjs mergedWoonplaatsen); given one anyway, it says "(woonplaats)" instead of
 * "Eindhoven (Eindhoven)".
 */
export function placeTitle(place, kind, { sameNameKern = false } = {}) {
  const name = placeAlias(place.naam) || place.naam;
  let who;
  if (kind === 'gemeente') who = sameNameKern ? name : `gemeente ${name}`;
  else who = place.naam === place.gemeente ? `${name} (woonplaats)` : `${name} (${place.gemeente})`;
  return fitTitle([`Wegwerkzaamheden ${who}: wat is nu dicht?`, `Wegwerkzaamheden ${who}: wat is dicht?`, `Wegwerkzaamheden ${who}`]);
}

/** "Welke wegen zijn nu dicht in <where>?" with the longest details that still fit. */
function placeQuestionDescription(wheres) {
  const what = 'Alle wegwerkzaamheden en afsluitingen, vandaag en de komende 30 dagen.';
  const shorter = 'Werkzaamheden en afsluitingen, vandaag en de komende 30 dagen.';
  return fitText([
    ...wheres.map((w) => `Welke wegen zijn nu dicht in ${w}? ${what} ${FRESHNESS}`),
    ...wheres.map((w) => `Welke wegen zijn nu dicht in ${w}? ${shorter} ${FRESHNESS}`),
    `Welke wegen zijn nu dicht in ${wheres[wheres.length - 1]}? ${shorter}`,
  ]);
}

/** The place as the description names it, the fullest form first. */
function placeWheres(place, kind, sameNameKern) {
  const label = placeLabel(place.naam);
  const inProv = (where) => (place.prov ? [`${where} (${place.prov})`, where] : [where]);
  if (kind === 'gemeente') return inProv(sameNameKern ? label : `de gemeente ${label}`);
  if (place.naam === place.gemeente) return inProv(`de woonplaats ${label}`);
  // The gemeente stays in every variant: it tells apart the 70 woonplaats names that occur twice.
  const gem = `gemeente ${place.gemeente}`;
  return place.prov ? [`${label} (${gem}, ${place.prov})`, `${label} (${gem})`] : [`${label} (${gem})`];
}

/** `closures`: the lasting ones of the page (closuresDescription). */
export function placeDescription(place, kind, { sameNameKern = false, closures = NO_CLOSURES } = {}) {
  const wheres = placeWheres(place, kind, sameNameKern);
  // Without "nu": some of them have yet to start.
  return closuresDescription(`Welke wegen zijn dicht in ${wheres[wheres.length - 1]}?`, closures, ['weg', 'wegen']) || placeQuestionDescription(wheres);
}

export function placeHeading(place, kind) {
  const alias = placeAlias(place.naam);
  if (kind === 'gemeente') return alias ? `Wegwerkzaamheden ${alias} (gemeente ${place.naam})` : `Wegwerkzaamheden gemeente ${place.naam}`;
  return `Wegwerkzaamheden in ${placeLabel(place.naam)}`;
}

/**
 * A pre-rendered link to the map at a point. The state goes after `#` (web/src/ui/map-link.ts
 * `mapHashHref`): to a crawler the link is `/`, not one of thousands of `/?c=` copies of the homepage.
 */
export function mapHref(lon, lat, zoom) {
  return `/#c=${lon.toFixed(4)},${lat.toFixed(4)}&z=${zoom}`;
}

/**
 * "Over de gemeente Zwolle" (HTML): where it lies and, for a gemeente, its places. How the
 * meldingen get here (Melvin, NDW) is told once, in /uitleg/waar-komt-de-data-vandaan/; on every
 * place page it was ~60 identical words.
 */
export function placeIntro(place, kind, woonplaatsen) {
  const naam = escapeHtml(place.naam);
  const prov = escapeHtml(place.prov ?? '');
  const alias = placeAlias(place.naam);
  const aka = alias ? `, beter bekend als ${escapeHtml(alias)},` : '';
  const parts = [];
  if (kind === 'gemeente') {
    const allNames = woonplaatsen.map((w) => w.naam);
    const hasOwnName = allNames.includes(place.naam);
    const names = allNames.filter((n) => n !== place.naam);
    parts.push(`De gemeente ${naam}${aka} ligt in de provincie ${prov}.`);
    if (names.length > 0) {
      const shown = names.slice(0, 8);
      const rest = names.length - shown.length;
      // "A, B en C" — but with a rest clause the last shown name keeps its comma:
      // "A, B, C en nog 81 andere plaatsen".
      const list = rest > 0
        ? `${shown.join(', ')} en nog ${rest} andere ${rest === 1 ? 'plaats' : 'plaatsen'}`
        : joinDutch(shown);
      parts.push(
        hasOwnName
          ? `Naast ${naam} zelf ${names.length === 1 ? 'hoort' : 'horen'} ${escapeHtml(list)} bij de gemeente; elke plaats heeft hieronder een eigen pagina.`
          : `Tot de gemeente ${names.length === 1 ? 'hoort' : 'horen'} ${escapeHtml(list)}; elke plaats heeft hieronder een eigen pagina.`,
      );
    } else if (hasOwnName) {
      parts.push(`De gemeente telt één woonplaats: ${naam} zelf.`);
    }
  } else {
    const sameName = place.naam === place.gemeente;
    parts.push(
      sameName
        ? `${naam}${aka} is een woonplaats in de gelijknamige gemeente, in de provincie ${prov}.`
        : `${naam}${aka} is een woonplaats in de gemeente ${escapeHtml(place.gemeente)}, in de provincie ${prov}.`,
    );
  }
  return `<p>${parts.join(' ')}</p>`;
}

/* ------------------------------------------------------------------------------------------ */
/* Bridges                                                                                    */
/* ------------------------------------------------------------------------------------------ */

const WATER_NEUTER_RE = /(kanaal|diep|meer|water|gat|ij|spui|wiel|zwin|spaarne|scheur|wad|gouw|dok|ei|nauw|volkerak|haringvliet)$/i;
/** "Ringvaart Haarlemmermeer": the noun comes first, the lake is a name. */
const WATER_COMMON_RE = /(vaart|haven|gracht|singel|maas|rijn)$/i;

/**
 * Rough Dutch article for water names. The gender follows the noun for a water: the first word that
 * is one. "het Kanaal door Walcheren", "de Ringvaart Haarlemmermeer", "het Prinses Margrietkanaal",
 * "de Oude Rijn".
 */
export function waterWithArticle(water) {
  let w = String(water).trim().replace(/^brug\s+(over|in)\s+(de\s+|het\s+)?/i, '');
  if (/^(de|het)\s/i.test(w)) return w;
  const noun = w.split(/[\s,]+/).find((x) => WATER_NEUTER_RE.test(x) || WATER_COMMON_RE.test(x)) ?? '';
  return WATER_NEUTER_RE.test(noun) ? `het ${w}` : `de ${w}`;
}

/**
 * Two bridges can carry the same fallback name ("Brug in de Buitenhaven bij Terneuzen").
 * Give every member of such a group a short, factual distinguishing label so titles,
 * descriptions and headings stay unique. Returns `Map<id, label>` (only for collisions).
 */
export function bridgeVariants(bridges) {
  const byName = new Map();
  for (const b of bridges) {
    if (!byName.has(b.name)) byName.set(b.name, []);
    byName.get(b.name).push(b);
  }
  const variants = new Map();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    if (group.length === 2) {
      const [p, q] = group;
      const dLatKm = Math.abs(p.lat - q.lat) * 110.57;
      const dLonKm = Math.abs(p.lon - q.lon) * 68.5;
      const [first, second] =
        dLatKm >= dLonKm
          ? [...group].sort((a, b) => b.lat - a.lat)
          : [...group].sort((a, b) => a.lon - b.lon);
      const labels = dLatKm >= dLonKm ? ['noordelijke brug', 'zuidelijke brug'] : ['westelijke brug', 'oostelijke brug'];
      variants.set(first.id, labels[0]);
      variants.set(second.id, labels[1]);
      continue;
    }
    const sorted = [...group].sort((a, b) => b.lat - a.lat || a.slug.localeCompare(b.slug, 'nl'));
    sorted.forEach((b, i) => variants.set(b.id, `brug ${i + 1} van ${sorted.length}, van noord naar zuid`));
  }
  return variants;
}

/** Same as bridgeWithArticle in web/src/data/bridge-select.ts: "de Merwedebrug bij Gorinchem", "De Mark". */
export function bridgeWithArticle(name) {
  if (/^(de|het)\s/i.test(name)) return name;
  if (/^sluiscomplex\s/i.test(name)) return `het ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
  if (/^(brug|tunnel)\s/i.test(name)) return `de ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
  return `de ${name}`;
}

/**
 * A bridge in a sentence, with its place once: "de Erasmusbrug in Rotterdam" for "Erasmusbrug, Rotterdam" of the
 * register. One in a numbered road is known without its town.
 */
export function bridgeInWords({ name, road, woonplaats, gemeente }) {
  const [, bare = name, ownPlace] = /^(.+), ([^,]+)$/.exec(name) ?? [];
  const town = woonplaats || gemeente || '';
  const place = ownPlace ?? (road || / bij /.test(name) || name.includes(town) ? '' : town);
  return `${bridgeWithArticle(bare)}${place ? ` in ${place}` : ''}`;
}

/**
 * The variant label keeps two same-named bridges apart, so every title variant keeps it. A place
 * the name already carries ("Hefbrug, Alphen aan den Rijn") is not repeated in brackets.
 */
export function bridgeTitle(bridge, variant = '') {
  const near = bridge.road || bridge.woonplaats || bridge.gemeente;
  const where = [near && !bridge.name.includes(near) ? near : '', variant].filter(Boolean).join(', ');
  const base = `Brugopeningen ${bridge.name}${where ? ` (${where})` : ''}`;
  return fitTitle([`${base}: vandaag en deze week`, base]);
}

/** What people type: "is de Erasmusbrug open". The variant label tells two same-named bridges apart: it is never dropped. */
export function bridgeDescription(bridge, variant = '') {
  const ask = `Staat ${bridgeInWords(bridge)}${variant ? ` (${variant})` : ''}`;
  const tails = [
    ' open? Actuele status en de geplande openingen voor de komende 7 dagen, met de werkzaamheden in de buurt. Open data van NDW.',
    ' open? Actuele status en de geplande openingen voor de komende 7 dagen. Open data van NDW.',
    ' open? Actuele status en de geplande openingen. Open data van NDW.',
  ];
  return fitText(tails.map((tail) => `${ask}${tail}`));
}

/** A bridge that carries no cars (`over` in bruggen.json); web/src/data/bridge-over.ts has its traffic. */
const BRIDGE_WITHOUT_CARS = {
  fiets: 'beweegbare brug voor fietsers en voetgangers',
  bus: 'beweegbare brug voor bussen, fietsers en voetgangers',
  spoor: 'beweegbare spoorbrug',
};

/** Where the bridge is. When openings are announced and how fresh the data is: the FAQ and the footer. */
export function bridgeIntro(bridge) {
  const { water, woonplaats, gemeente, prov } = bridge;
  const the = bridgeInWords(bridge);
  const isSaid = gemeente === woonplaats || the.endsWith(` in ${gemeente}`);
  const region = [gemeente && !isSaid ? `gemeente ${gemeente}` : '', prov && !the.endsWith(` in ${prov}`) ? prov : ''].filter(Boolean).join(', ');
  const name = escapeHtml(`${the.charAt(0).toUpperCase()}${the.slice(1)}${region ? ` (${region})` : ''}`);
  const over = water ? ` over ${escapeHtml(waterWithArticle(water))}` : '';
  const withoutCars = BRIDGE_WITHOUT_CARS[bridge.over];
  const traffic = withoutCars
    ? 'Auto&#39;s rijden er niet over. Op deze pagina zie je'
    : 'Gaat de brug open voor de scheepvaart, dan staat het wegverkeer erover stil; op deze pagina zie je';
  return `<p>${name} is een ${withoutCars ?? 'beweegbare brug'}${over}. ${traffic} of de brug nu open is en welke openingen voor de komende zeven dagen bij het Nationaal Dataportaal Wegverkeer (NDW) zijn aangemeld.</p>`;
}

/** The central answer on what an opening means for traffic (web/content/veelgestelde-vragen.md). */
export const BRIDGE_OPENING_FAQ_HREF = '/veelgestelde-vragen/#wat-gebeurt-er-met-het-verkeer-als-een-brug-opengaat';

/**
 * "Wanneer gaat … open?" from the bridge's own published openings (snapshot.mjs `opening`:
 * count, first, openNow), stamped with the moment of the data. Until 2026-11-09 every bridge page
 * carried the same two answers; what an opening means for traffic and why not every opening is
 * announced now stands once, in the FAQ.
 * @param {{ name: string, road?: string, woonplaats?: string, gemeente?: string }} bridge
 * @param {{ opening?: { count: number, first: string, openNow: boolean } | null, asOf?: string } | null} [data]
 */
export function bridgeFaq(bridge, data = null) {
  const words = bridgeInWords(bridge);
  const name = escapeHtml(words);
  const o = data?.opening ?? null;
  const at = data?.asOf ? `Op ${escapeHtml(data.asOf)} ` : '';
  // "stond er één opening" / "stonden er 24 openingen".
  const verb = (n) => (n === 1 ? 'stond' : 'stonden');
  const planned = (n) => (n === 1 ? 'één opening' : `${n} openingen`);
  const firstPart = o?.first ? `, de eerste ${escapeHtml(o.first)}` : '';
  const listed = (n) => (n === 1 ? 'die staat hierboven' : 'ze staan hierboven per dag');
  let answer;
  if (o && o.openNow) {
    answer = `${at ? `${at}stond` : 'Bij de laatste stand stond'} ${name} open voor de scheepvaart.${o.count > 0 ? ` Voor de komende zeven dagen ${verb(o.count)} er ${planned(o.count)} gepland${firstPart}; ${listed(o.count)}.` : ''}`;
  } else if (o && o.count > 0) {
    const lead = at ? `${at}${verb(o.count)} er` : `Er ${verb(o.count)}`;
    answer = `${lead} ${planned(o.count)} van ${name} gepland voor de komende zeven dagen${firstPart}. ${o.count === 1 ? 'Die staat hierboven' : 'Ze staan hierboven per dag'}.`;
  } else {
    answer = `De openingen die de brugbeheerder voor de komende zeven dagen bij NDW aanmeldt, staan hierboven zodra ze bekend zijn.`;
  }
  return [
    {
      q: `Wanneer gaat ${words} open?`,
      a: `${answer} Waarom niet elke opening vooraf bekend is en wat een opening voor het verkeer betekent, lees je bij de <a href="${BRIDGE_OPENING_FAQ_HREF}">veelgestelde vragen</a>.`,
    },
  ];
}
