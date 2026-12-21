/**
 * Dutch copy for the generated entity pages: labels, intros, FAQs, titles and descriptions.
 * Everything here is built from the static facts we actually have (names, gemeente, provincie,
 * road/water) — no live counts, no promises we cannot keep.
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

/** Most publishers one answer names; the others become "en nog N andere". */
const AUTHORITIES_SHOWN = 5;

/**
 * Who reported the meldingen of a page, from its snapshot (`authorities`, entity-snapshot.ts), as
 * one HTML sentence: "Op ma 9 nov 14:12 kwamen de 9 meldingen op de N201 van Provincie
 * Noord-Holland (7), Gemeente Haarlemmermeer (1) en Gemeente Zandvoort (1)." Null without
 * publishers, so the caller falls back to its general text. Until 2026-11-09 every N-road and place
 * page answered this question with the same sentence; this answer is the page's own data, stamped
 * with its moment because the page script does not refresh it.
 * @param {readonly { name: string, count: number }[] | null | undefined} authorities
 * @param {string} where   "op de N201", "in Ossenisse", "in de gemeente Hulst" (plain text)
 * @param {string} asOf    "ma 9 nov 14:12"
 * @param {number | null} [count]  the page's own count (the stamp above the list); meldingen without
 *   a publisher then still add up to it ("en 1 zonder opgegeven bron")
 */
export function authoritySentence(authorities, where, asOf, count = null) {
  const list = Array.isArray(authorities) ? authorities.filter((a) => a && typeof a.name === 'string' && a.name.trim() && a.count > 0) : [];
  if (list.length === 0) return null;
  const at = asOf ? `Op ${escapeHtml(asOf)} ` : '';
  const here = escapeHtml(where);
  const reported = list.reduce((sum, a) => sum + a.count, 0);
  const unnamed = Number.isFinite(count) && count > reported ? count - reported : 0;
  const total = reported + unnamed;
  if (total === 1) return `${at ? `${at}was er` : 'Er was'} één melding ${here}, aangemeld door ${escapeHtml(list[0].name)}.`;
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
      // N-weg: …"); who manages the road is answered from the data in the FAQ (roadFaq).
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
 * Pre-rendered intro paragraph (HTML) for a road page. How fresh the data is stands in the stamp
 * above the list; saying it again here made the same sentence part of ~600 road pages.
 * `summary`: the page's own numbers (melding-facts.mjs summaryHtml), in place of the general
 * "Op deze pagina zie je …" paragraph that every road page had (2026-12-21).
 */
export function roadIntro(entry, summary = '') {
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
  const first = `<p>${escapeHtml(parts.join(' '))}</p>`;
  if (summary) return first + summary;
  const second =
    `<p>Op deze pagina zie je alle werkzaamheden, afsluitingen, omleidingen en evenementen met verkeersmaatregelen op de ${escapeHtml(road)} ` +
    `die nu gelden of binnen 30 dagen beginnen, plus de files van dit moment, uit de open data van het Nationaal Dataportaal Wegverkeer (NDW).</p>`;
  return first + second;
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
 * With the build's answer for today (snapshot.mjs, the question block's first answer) the
 * description gives the answer itself, the number of meldingen and the moment of the data: "Is de
 * A28 vandaag dicht? Ja. Rijbaan dicht bij Assen-Noord (…). 27 meldingen nu en de komende 30
 * dagen. Stand ma 23 nov 05:41." Google shows it for days, so the stamp is never left out; when
 * the answer is too long to fit with it, the fixed text.
 * @param {{ road: string, type?: string }} entry
 * @param {{ todayAnswer?: string, count?: number | null, asOf?: string } | null} [live]
 */
export function roadDescription(entry, live = null) {
  const ask = `Is de ${entry.road} dicht?`;
  const what = `Afsluitingen en werkzaamheden op de ${entry.road}`;
  const route = roadRouteShort(entry);
  const fixed = [
    `${ask} ${what}${route}: vandaag, dit weekend en de komende 30 dagen, plus de files. ${FRESHNESS}`,
    `${ask} ${what}${route}: vandaag, dit weekend en de komende 30 dagen. ${FRESHNESS}`,
    `${ask} ${what}: vandaag, dit weekend en de komende 30 dagen, plus de files. ${FRESHNESS}`,
  ];
  const answer = String(live?.todayAnswer ?? '').trim();
  const asOf = String(live?.asOf ?? '').trim();
  if (entry.type !== 'A' || !answer || !asOf) return fitText(fixed);
  const n = live.count;
  const meldingen = Number.isFinite(n) && n > 0 ? (n === 1 ? '1 melding' : `${n.toLocaleString('nl-NL')} meldingen`) : '';
  const stamp = ` Stand ${asOf}.`;
  const today = `Is de ${entry.road} vandaag dicht? ${answer}`;
  const variants = meldingen
    ? [`${today} ${meldingen} nu en de komende 30 dagen.${stamp}`, `${today} ${meldingen} in 30 dagen.${stamp}`, `${today}${stamp}`]
    : [`${today}${stamp}`];
  const withData = variants.map((v) => v.replace(/\s+/g, ' ').trim()).find((v) => v.length <= DESCRIPTION_MAX);
  return withData ?? fitText(fixed);
}

/**
 * The questions that differ per road type. "Is de A2 dit weekend dicht?" and "how fresh" are
 * answered with data above the FAQ (the question block and the stamp), not with template text.
 * With a snapshot that names publishers, "who" is answered from the data: who reported the
 * meldingen on this road (authoritySentence); without one, the general text per road type.
 * @param {{ road: string, type: string }} entry
 * @param {{ authorities?: readonly { name: string, count: number }[], asOf?: string } | null} [data]
 */
export function roadFaq(entry, data = null) {
  const { road, type } = entry;
  const r = escapeHtml(road);
  const fromData = authoritySentence(data?.authorities, `op de ${road}`, data?.asOf ?? '', data?.count ?? null);
  const announce = type === 'A'
    ? `Rijkswaterstaat meldt afsluitingen op de ${r} doorgaans één tot twee weken vooraf aan`
    : `Wegbeheerders melden afsluitingen op de ${r} meestal minstens een week vooraf aan`;
  let authority;
  switch (type) {
    case 'A':
      authority = `De ${r} is een rijksweg, bijna overal in beheer bij Rijkswaterstaat. Vragen of meldingen over de weg zelf kun je kwijt bij de gratis Landelijke Informatielijn 0800-8002 of via rijkswaterstaat.nl. Werk dat door een andere partij is aangemeld, bijvoorbeeld bij een aansluiting, staat met die partij als bron in de lijst.`;
      break;
    case 'N':
      authority = `N-wegen zijn meestal in beheer bij de provincie; een aantal N-wegen met een laag nummer is rijksweg en valt onder Rijkswaterstaat. Bij elke melding in het overzicht staat welke wegbeheerder haar heeft ingevoerd; daar kun je ook terecht met vragen over de uitvoering.`;
      break;
    case 'S':
      authority = `Stadsroutes (s-wegen) zijn in beheer bij de gemeente. Bij elke melding staat de gemeente of aannemer die haar heeft ingevoerd; meldingen over de weg zelf doe je via de website of app van de gemeente.`;
      break;
    default:
      authority = `Bij elke melding in het overzicht staat welke wegbeheerder haar heeft ingevoerd: Rijkswaterstaat, een provincie of een gemeente. Daar kun je ook terecht met vragen over de uitvoering.`;
  }
  return [
    {
      q: `Hoe ver vooruit staan afsluitingen op de ${road}?`,
      a: `${announce}; hierboven staan ze zodra dat is gebeurd. Alle afsluitingen van dit weekend in heel Nederland vind je op de pagina <a href="/dit-weekend/">dit weekend</a>.`,
    },
    fromData
      ? {
          q: `Wie heeft het werk op de ${road} aangemeld?`,
          a: `${fromData}${type === 'A' ? ' Over de weg zelf: de gratis Landelijke Informatielijn van Rijkswaterstaat, 0800-8002.' : ''}`,
        }
      : { q: `Wie is de wegbeheerder van de ${road}?`, a: authority },
  ];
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

export function placeDescription(place, kind, { sameNameKern = false } = {}) {
  const label = placeLabel(place.naam);
  const inProv = (where) => (place.prov ? [`${where} (${place.prov})`, where] : [where]);
  if (kind === 'gemeente') return placeQuestionDescription(inProv(sameNameKern ? label : `de gemeente ${label}`));
  if (place.naam === place.gemeente) return placeQuestionDescription(inProv(`de woonplaats ${label}`));
  // The gemeente stays in every variant: it tells apart the 70 woonplaats names that occur twice.
  const gem = `gemeente ${place.gemeente}`;
  return placeQuestionDescription(place.prov ? [`${label} (${gem}, ${place.prov})`, `${label} (${gem})`] : [`${label} (${gem})`]);
}

export function placeHeading(place, kind) {
  const alias = placeAlias(place.naam);
  if (kind === 'gemeente') return alias ? `Wegwerkzaamheden ${alias} (gemeente ${place.naam})` : `Wegwerkzaamheden gemeente ${place.naam}`;
  return `Wegwerkzaamheden in ${placeLabel(place.naam)}`;
}

/**
 * A pre-rendered link to the map at a point. The state goes after `#` (web/src/ui/map-link.ts
 * `mapHashHref`): to a crawler the link is `/`, not one of thousands of `/?c=` URLs robots.txt blocks.
 */
export function mapHref(lon, lat, zoom) {
  return `/#c=${lon.toFixed(4)},${lat.toFixed(4)}&z=${zoom}`;
}

/**
 * Pre-rendered intro of a place page: where it lies and, for a gemeente, its places. How the
 * meldingen get here (Melvin, NDW) is told once, in /uitleg/waar-komt-de-data-vandaan/; on every
 * place page it was ~60 identical words. `summary` (melding-facts.mjs summaryHtml) replaces the
 * general "Op deze pagina zie je …" sentence with the page's own numbers (2026-12-21).
 */
export function placeIntro(place, kind, woonplaatsen, summary = '') {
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
          ? `Naast ${naam} zelf ${names.length === 1 ? 'hoort' : 'horen'} volgens de Basisregistratie Adressen en Gebouwen ${escapeHtml(list)} bij de gemeente; elke plaats heeft hieronder een eigen pagina.`
          : `Tot de gemeente ${names.length === 1 ? 'hoort' : 'horen'} volgens de Basisregistratie Adressen en Gebouwen ${escapeHtml(list)}; elke plaats heeft hieronder een eigen pagina.`,
      );
    } else if (hasOwnName) {
      parts.push(`De gemeente telt volgens de Basisregistratie Adressen en Gebouwen één woonplaats: ${naam} zelf.`);
    }
    if (!summary) parts.push(
      `Op deze pagina zie je alle wegwerkzaamheden, afsluitingen, omleidingen en evenementen met verkeersmaatregelen binnen de gemeente die nu gelden of binnen 30 dagen beginnen: op rijkswegen (Rijkswaterstaat), provinciale wegen (provincie ${prov}) en op de straten van de gemeente zelf.`,
    );
  } else {
    const sameName = place.naam === place.gemeente;
    parts.push(
      sameName
        ? `${naam}${aka} is een woonplaats in de gelijknamige gemeente, in de provincie ${prov}.`
        : `${naam}${aka} is een woonplaats in de gemeente ${escapeHtml(place.gemeente)}, in de provincie ${prov}.`,
    );
    if (!summary) parts.push(
      `Op deze pagina zie je alle wegwerkzaamheden, afsluitingen, omleidingen en evenementen met verkeersmaatregelen in ${naam} die nu gelden of binnen 30 dagen beginnen.`,
    );
  }
  return `<p>${parts.join(' ')}</p>${summary}`;
}

/**
 * Questions about a place that the data above them does not answer. Why something may be missing
 * from the map is answered once, on /veelgestelde-vragen/. With a snapshot that names publishers,
 * "who" is answered from the data (authoritySentence); without one, the general text.
 * @param {{ authorities?: readonly { name: string, count: number }[], asOf?: string } | null} [data]
 */
export function placeFaq(place, kind, data = null) {
  const gemeente = escapeHtml(kind === 'gemeente' ? place.naam : place.gemeente);
  const prov = escapeHtml(place.prov ?? '');
  // Plain text: the template escapes `q` itself (`{{q}}`), `a` is HTML (`{{{a}}}`). An escaped name
  // in `q` showed as "&#39;s-Hertogenbosch" on the gemeente page with the most visitors.
  const here = kind === 'gemeente' ? `in de gemeente ${place.naam}` : `in ${place.naam}`;
  const fromData = authoritySentence(data?.authorities, here, data?.asOf ?? '', data?.count ?? null);
  if (fromData) {
    return [
      {
        q: `Wie heeft het werk ${here} aangemeld?`,
        a: fromData,
      },
    ];
  }
  return [
    {
      q: `Wie voert de werkzaamheden ${here} uit en waar kan ik terecht met vragen?`,
      a: `Bij elke melding staat de wegbeheerder die haar heeft aangemeld: de gemeente ${gemeente} voor straten binnen de bebouwde kom, de provincie ${prov} voor provinciale N-wegen en Rijkswaterstaat voor rijkswegen. Vragen over planning, bereikbaarheid of overlast stel je aan die wegbeheerder; de gemeente heeft daarvoor meestal een meldpunt openbare ruimte op haar website.`,
    },
  ];
}

/* ------------------------------------------------------------------------------------------ */
/* Bridges                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Words that precede the head noun in Dutch water names and never carry the gender. */
const WATER_MODIFIERS = new Set([
  'nieuw', 'nieuwe', 'oud', 'oude', 'groot', 'grote', 'klein', 'kleine', 'hoog', 'hoge', 'laag', 'lage',
  'zuid', 'zuider', 'noord', 'noorder', 'oost', 'ooster', 'west', 'wester', 'buiten', 'binnen',
  'voor', 'achter', 'boven', 'beneden', 'hollands', 'hollandsch', 'noordhollands', 'noordhollandsch',
  'zuidhollands', 'zuidhollandsch', 'van', 'den', 'der', 'ter', 'te',
]);

const WATER_NEUTER_RE = /(kanaal|diep|meer|water|gat|ij|spui|wiel|zwin|spaarne|scheur|vaarwater|wad|gouw|dok|ei|ie)$/i;

/**
 * Rough Dutch article for water names. The gender follows the head noun: the first word that is
 * not a directional or adjectival modifier. "het Kanaal door Walcheren", "de Ringvaart
 * Haarlemmermeer", "het Nieuwe Meer", "het Van Starkenborghkanaal", "de Oude Rijn".
 */
export function waterWithArticle(water) {
  let w = String(water).trim().replace(/^brug\s+(over|in)\s+(de\s+|het\s+)?/i, '');
  if (/^(de|het)\s/i.test(w)) return w;
  const words = w.split(/[\s,]+/).filter(Boolean);
  const head = words.find((x) => !WATER_MODIFIERS.has(x.toLowerCase())) ?? words[0] ?? w;
  return WATER_NEUTER_RE.test(head) ? `het ${w}` : `de ${w}`;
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

export function bridgeDescription(bridge, variant = '') {
  const paren = (...bits) => {
    const list = bits.filter(Boolean);
    return list.length ? ` (${list.join(', ')})` : '';
  };
  // The variant label is what makes two same-named bridges distinguishable: never drop it.
  const wheres = [
    paren(bridge.road, bridge.woonplaats || bridge.gemeente, variant),
    paren(bridge.road || bridge.woonplaats || bridge.gemeente, variant),
    paren(variant),
  ];
  const tails = [
    ' open? Actuele status en de geplande openingen voor de komende 7 dagen, met de werkzaamheden in de buurt. Open data van NDW.',
    ' open? Actuele status en de geplande openingen voor de komende 7 dagen. Open data van NDW.',
    ' open? Actuele status en de geplande openingen. Open data van NDW.',
  ];
  const variants = [];
  for (const tail of tails) for (const where of wheres) variants.push(`Staat ${bridge.name}${where}${tail}`);
  return fitText(variants);
}

/** Where the bridge is. When openings are announced and how fresh the data is: the FAQ and the footer. */
export function bridgeIntro(bridge) {
  const name = escapeHtml(bridge.name);
  const bits = [];
  if (bridge.road) bits.push(`in de ${escapeHtml(bridge.road)}`);
  if (bridge.water) bits.push(`over ${escapeHtml(waterWithArticle(bridge.water))}`);
  if (bridge.woonplaats && bridge.woonplaats !== bridge.gemeente) bits.push(`bij ${escapeHtml(bridge.woonplaats)}`);
  let where = bits.length ? ` ${bits.join(' ')}` : '';
  if (bridge.gemeente) {
    const inGem = bridge.woonplaats && bridge.woonplaats !== bridge.gemeente ? `gemeente ${escapeHtml(bridge.gemeente)}` : `in ${escapeHtml(bridge.gemeente)}`;
    where += bridge.prov ? ` (${inGem}, ${escapeHtml(bridge.prov)})` : ` (${inGem})`;
  } else if (bridge.prov) {
    where += ` (${escapeHtml(bridge.prov)})`;
  }
  return `<p>${name} is een beweegbare brug${where}. Gaat de brug open voor de scheepvaart, dan staat het wegverkeer erover stil; op deze pagina zie je of de brug nu open is en welke openingen voor de komende zeven dagen bij het Nationaal Dataportaal Wegverkeer (NDW) zijn aangemeld.</p>`;
}

/** The central answer on what an opening means for traffic (web/content/veelgestelde-vragen.md). */
export const BRIDGE_OPENING_FAQ_HREF = '/veelgestelde-vragen/#wat-gebeurt-er-met-het-verkeer-als-een-brug-opengaat';

/**
 * "Wanneer gaat … open?" from the bridge's own published openings (snapshot.mjs `opening`:
 * count, first, openNow), stamped with the moment of the data. Until 2026-11-09 every bridge page
 * carried the same two answers; what an opening means for traffic and why not every opening is
 * announced now stands once, in the FAQ.
 * @param {{ name: string }} bridge
 * @param {{ opening?: { count: number, first: string, openNow: boolean } | null, asOf?: string } | null} [data]
 */
export function bridgeFaq(bridge, data = null) {
  const name = escapeHtml(bridge.name);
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
      q: `Wanneer gaat ${bridge.name} open?`,
      a: `${answer} Waarom niet elke opening vooraf bekend is en wat een opening voor het verkeer betekent, lees je bij de <a href="${BRIDGE_OPENING_FAQ_HREF}">veelgestelde vragen</a>.`,
    },
  ];
}
