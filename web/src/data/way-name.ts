/**
 * What the street or the stretch of road of a melding is called, for the lines that name it in one
 * breath: the headline and lines of the answer card, the agenda, the day strip. A title is written
 * by the publisher ("Croeselaan, Utrecht", "Coolsingel dicht voor herinrichting", "Gesloten
 * verklaring Zijdvang - Maatsteeg muv ontheffinghouders en hulpdiensten"): a name is taken from it,
 * a sentence is not. The rows of a list still show the whole title. Pure, no DOM.
 */
import { normalizeText } from './filter';
import type { ForecastItem } from './forecast';
import { hasContactDetails } from './safe-text';

/** Words after which a free-text title stops naming the place and starts describing the measure. */
const TITLE_CUT = /\s+(?:dicht|afgesloten|gesloten|geopend|open|versmald|voor|wegens|vanwege|i\.?v\.?m\.?|t\.?b\.?v\.?|tijdens|door|ter hoogte van|thv)(?:\s.*)?$/i;

/** Titles that name a category instead of a place ("Overige", "Met name hinder", "Werkzaamheden"). */
const GENERIC_NAME = /^(?:weg|overige?|werkzaamheden|wegwerkzaamheden|afsluiting(?:en)?|met name hinder|hinder|evenement(?:en)?|onbekend|melding|maatregel)$/i;

/** The longest street names have some 35 characters; longer than this is a description. */
const NAME_MAX = 40;

/** Words of a sentence or a condition: no street is called "… is …" or "… vanaf …". */
const SENTENCE_RE = /(?:^|\s)(?:is|zijn|wordt|worden|gaat|vinden|blijft|tot|t\/m|vanaf|tussen|muv|m\.u\.v\.|dmv|ivm|wegens|vanwege|elke|iedere|let op)(?=\s|$)/i;

/** Words that say what is done, not where: "Afsluiting Jagerlaan", "Herinrichting Langenhof e.o. Fase 5", "Kermis Prinsenbeek". */
const WORK_RE = new RegExp(
  `^(?:${[
    '\\p{L}*werkzaamheden', '\\p{L}*activiteiten', '\\p{L}*afsluiting(?:en)?', '\\p{L}*afzetting(?:en)?', '\\p{L}*beperking(?:en)?',
    '\\p{L}*inricht(?:en|ing)', '\\p{L}*rijp', '\\p{L}*rijpmaken', '\\p{L}*bouw',
    'gesloten', 'verklaring', 'vervang(?:en|ing)', 'aanleg(?:gen)?', 'plaatsen', 'verwijderen', 'toevoeging', 'routing',
    'riool', 'riolering', 'kabels?', 'verhuizing', 'laden', 'lossen', 'onderhoud', 'onderzoek', 'opslag', 'weekmarkt', 'kerstmarkt',
    'parkeer(?:plaats|plaatsen|terrein|garage|vakken|verbod)', 'aanrijdroutes?', 'eenrichtingsverkeer',
    'gedeelte', 'gedeeltelijke?', 'tijdelijke?', 'permanente?', 'fysieke', 'langdurige?', 'verminderd', 'fase',
    'saneren', 'herstel', 'zagen', 'verhuizen', 'aanpassing', 'omleidingsroute',
    'kermis', 'marathonloop', 'burendag', 'barbecue', '\\p{L}*feest', '\\p{L}*borrel',
  ].join('|')})$`,
  'iu',
);

/**
 * The place a title names: "Croeselaan" from "Croeselaan, Utrecht", "A2" from "A2 · Vinkeveen →
 * Holendrecht", "Coolsingel" from "Coolsingel dicht voor herinrichting" — so a headline can say
 * "Coolsingel dicht" without repeating the title's own wording.
 */
export function itemName(item: ForecastItem): string {
  const head = titleHead(item);
  const cut = head.replace(TITLE_CUT, '').trim();
  return cut !== '' ? cut : head;
}

function titleHead(item: ForecastItem): string {
  const t = item.f.properties.title;
  return (t.split(/\s·\s|,/)[0] ?? t).trim();
}

/** The part of the title after the road prefix: "Vinkeveen → Holendrecht" from "A2 · Vinkeveen → Holendrecht". */
export function itemSection(item: ForecastItem): string {
  const p = item.f.properties;
  const t = p.title;
  if (p.road) {
    const prefix = `${p.road} · `;
    if (t.toLowerCase().startsWith(prefix.toLowerCase())) return t.slice(prefix.length).trim();
  }
  return t;
}

/**
 * The section and direction a title spells with an arrow: "Rijnsweerd → Eemnes" gives
 * { from: 'Rijnsweerd', to: 'Eemnes' }. The map has no detail shard (`d: null`), but the title
 * already holds what `d.from`/`d.to` would say; without it the headline fell back to "bij De Bilt".
 */
export function arrowSection(item: ForecastItem): { from: string; to: string } | null {
  const m = /^(.+?)\s*→\s*(.+?)(?:\s·\s.*)?$/.exec(itemSection(item));
  const from = m?.[1]?.trim();
  const to = m?.[2]?.trim();
  return from && to ? { from, to } : null;
}

/** What the title calls the street, as a key: the same with and without the detail; '' for a category word. */
export function streetKey(item: ForecastItem): string {
  const head = itemName(item);
  // "Weg door de Rijpel": that it is a name stands in the detail only.
  if (/^weg$/i.test(head)) return normalizeText(titleHead(item));
  return GENERIC_NAME.test(head) ? '' : normalizeText(head);
}

function isName(head: string): boolean {
  if (head === '' || head.length > NAME_MAX || hasContactDetails(head) || SENTENCE_RE.test(head)) return false;
  return !head.split(/[\s/]+/).some((w) => WORK_RE.test(w));
}

/**
 * The street a melding is on, or null when neither its title nor the geocoder names one: the head
 * of the title when that is a name, else the geocoded street when the text mentions it ("Afsluiting
 * Jagerlaan" → "Jagerlaan"). A street the text does not mention may be the one next to it, so it is
 * not said. On the map (no detail) a description names nothing.
 */
export function itemPlaceName(item: ForecastItem): string | null {
  const street = item.d?.street?.trim() ?? '';
  const isStreet = (name: string): boolean => street !== '' && normalizeText(street) === normalizeText(name);
  // "Laan door de Panakkers": the word that ends another name is part of this one.
  const whole = titleHead(item);
  if (!GENERIC_NAME.test(whole) && isStreet(whole)) return whole;
  const head = itemName(item);
  if (GENERIC_NAME.test(head)) return null;
  if (isStreet(head)) return head;
  if (isName(head)) return head;
  return street !== '' && normalizeText(head).includes(normalizeText(street)) ? street : null;
}

/**
 * The name in the title of a stretch of a numbered road without an arrow: "Arcen", "Brug over de
 * Schipbeek", "Aldenhofweg, Born". Null for sign words, a sentence, the road itself ("Rijksweg A1").
 */
export function sectionName(item: ForecastItem): string | null {
  const p = item.f.properties;
  const section = itemSection(item);
  if (!p.road || section === p.title || arrowSection(item)) return null;
  const head = (section.split(',')[0] ?? '').trim();
  return /^rijksweg\b/i.test(head) || !isName(head) ? null : section;
}
