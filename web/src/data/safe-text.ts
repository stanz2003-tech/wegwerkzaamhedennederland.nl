/**
 * The parts of a publisher's free text that may stand on a page. A description, a detour text or a
 * title can hold names, phone numbers and e-mail addresses of the people behind the work, so the
 * pages never print them as they are: only a short sentence that names the work, the lines that
 * name a detour, and a name for the melding pass here. Shared by the rows of the road and place
 * pages (ui/row-facts.ts), the street pages and the build. Strict on purpose: what this code cannot
 * tell apart from a person's name is left out. Pure, no DOM.
 */
import { namesStreet } from './street';
import type { ItemDetail, ItemProperties } from './types';

const SUMMARY_MAX = 100;
const DETOUR_MAX = 160;
/** A title head longer than this is a sentence of free text, not a name. */
const HEAD_MAX = 60;

/** Contact words, matched as the start of a word: "contactpersoon", "mailadres", "telefoonnummer". */
const CONTACT_RE = /\b(contact|bel\b|bellen|mail|e-mail|email|tel\b|telef|gsm|whatsapp|info\b|aanspreek|vragen|uitvoerder|projectleid|omwonenden|klacht|bewoners)/i;
/** An address, a link or any domain name ("gemeente.org"). */
const LINK_RE = /@|https?:|www\.|\b\w[\w-]*\.[a-z]{2,6}\b/i;
/** Eight or more digits with spaces, dashes, dots, slashes or brackets between: a phone number, a case number. */
const NUMBER_RUN_RE = /\(?\d[\d\s().+/•-]{6,}\d/;
/**
 * A capitalised word after the first: a person, a company or a project name, which this code
 * cannot tell apart ("uitgevoerd door Jan de Vries"). Abbreviations in capitals ("OV", "TVM",
 * "K&L") are no names, unless the text shouts: "DOOR JAN DE VRIES".
 */
const NAME_RE = /^\p{Lu}(?![\p{Lu}&]*(?:[^\p{L}&]|$))/u;
const SHOUTED_RE = /^\p{Lu}{2,}$/u;
/** The longest abbreviation; a longer word in capitals can be a name. */
const ABBREVIATION_MAX = 4;
/** Words that come with a person, also in lower case. Whole words: "verkeersregelaars" is nobody. */
const PERSON_RE = /\b(?:dhr|de heer|mevr(?:ouw)?|mw|fam(?:ilie)?|verkeersregelaar|toezichthouder|opzichter)\b/i;
/** Words that say what the work is; a sentence without one tells a reader nothing about it. */
const WORK_RE =
  /(werkzaamhed|\bwerk\b|onderhoud|vervang|aanleg|riool|riolering|asfalt|herstrat|bestrating|straatwerk|kabel|leiding|glasvezel|bouw|sloop|renovat|herinricht|snoei|bomen|markering|reparat|herstel|evenement|markt|kermis|festival|brug|duiker|tunnel|sanering|reconstructie|verbreding|graaf|boring|steiger|hijs|kraan|laadpaal|verlichting|fietspad|rotonde|kruispunt|wegdek|voegovergang|geluidsscherm|vangrail|maaien)/i;
/** Words with "leiding" in them that are no pipe: 78 meldingen were about "Omleiding D" (24 December 2026). */
const NO_PIPE_RE = /(?:om|aan|bege|op)leiding/gi;
/** The name of a measure ("Beperking fietspad"), a firm that introduces itself, or what is only in an attachment. */
const NOT_THE_WORK_RE = /^(?:aannemer|specialist|beperking|bypass|omleiding|route)|\bbijlage/i;
/** Who has the work done or does it: a person, as often as not. */
const CLIENT_RE = /\bin opdracht van\b|\bi\.?o\.?v\b|\buitgevoerd door\b/i;
/** A postcode is somebody's address; "2027 op" is a year. */
const POSTCODE_RE = /\b\d{4}\s?(?:[A-Z]{2}\b|[a-z]{2}\s\d)/;
/** What stands before a full stop that ends no sentence: "t.b.v", an initial, "incl". */
const ABBREVIATION_RE = /(?:^|[\s(])(?:\p{L}(?:\.\p{L})*|incl|excl|ca|nrs?|evt|max|min|resp|bijv|burg|st|dr|prof|gebr|dhr|mevr?|mw|fam|tel|afd)$/iu;
/** How to get in, for residents and builders: no way round for who drives past. */
const ACCESS_RE = /bereikbaar|toegang|\b(?:in|uit)rit\b|rijplaten|hulpdiensten|\bnood\b/i;
/** A sign or a route that nobody filled in: "Volg borden: <", "[Volg route -]", "[Volg route Tekst]". */
const NO_SIGN_RE = /\[Volg route\s*(?:ntb|nvt|tekst|[^\p{L}\d\]]*)\s*\]|\bVolg borden:\s*(?:ntb|nvt|tekst|[^\p{L}\d]*)\s*$/giu;
/** The last word of a street name; "Karel Doormanstraat" is a street, whatever its first word. */
const STREET_END_RE = /\p{L}{2}(?:straat|laan|weg|plein|kade|singel|gracht|steeg|dreef|plantsoen)$/iu;

/** A date in full: its digits are no phone number. */
const DATE_RE = /\b\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}\b/g;
/** Whom to call: a contact word, a phone number with or without the word before it, an address, a link. */
const WHOM_TO_CALL_RE =
  /\bcontact(?:persoon|personen|gegevens|nummer|informatie|info)?\b|\b(?:tel(?:efoon(?:nummer)?)?|bel(?:len)?)\b(?=[^\p{L}\d]*\d)|(?:\+\s?31|\b00\s?31|\b0)(?:[\s()./•-]{0,3}\d){9}|[^\s@]{1,64}@|https?:|\bwww\./iu;

export function hasContactDetails(s: string): boolean {
  return CONTACT_RE.test(s) || LINK_RE.test(s) || NUMBER_RUN_RE.test(s);
}

/**
 * A title up to where it says whom to call: "Dorpsstraat 12, Zeist Contactpersoon: …" is
 * "Dorpsstraat 12, Zeist". Only what is a contact for certain, so that a title keeps its house
 * numbers, dates and streets ("Contactweg"); `hasContactDetails` is the strict check for free text.
 */
export function withoutContact(title: string): string {
  const at = title.replace(DATE_RE, (date) => ' '.repeat(date.length)).search(WHOM_TO_CALL_RE);
  return at < 0 ? title : title.slice(0, at).replace(/[\s,:;(·|–-]+$/, '');
}

/** True for a word that comes with a person, a capitalised word after the first, or a shouted text. */
function hasPersonName(s: string): boolean {
  if (PERSON_RE.test(s)) return true;
  const words = s.split(/\s+/).map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''));
  const isShouted = (w: string | undefined): boolean => w !== undefined && SHOUTED_RE.test(w);
  return words.some((w, i) => i > 0 && (NAME_RE.test(w) || (isShouted(w) && (w.length > ABBREVIATION_MAX || isShouted(words[i - 1])))));
}

/** The first sentence of a line; '' when the line breaks off at an abbreviation. */
function firstSentence(line: string): string {
  // A sentence ends at a full stop before a space or the end: "www.example.nl" stays one piece.
  const stops = line.matchAll(/[.?!](?=\s|$)/g);
  for (const stop of stops) {
    const sentence = line.slice(0, stop.index);
    if (stop[0] !== '.' || !ABBREVIATION_RE.test(sentence)) return sentence;
  }
  return line.trimEnd().endsWith('.') ? '' : line;
}

/**
 * The first sentence of a publisher's description when it says what the work is and holds no
 * name, number, address or link: "Herstratingswerkzaamheden". Null otherwise. A sentence with any
 * capitalised word after the first is dropped, even a street or a company, because a person's name
 * looks the same (review 2026-12-21).
 */
export function safeSummary(desc: unknown): string | null {
  if (typeof desc !== 'string') return null;
  const sentence = firstSentence(desc.split(/\r?\n|\|/)[0] ?? '').replace(/^[\s,:;•*-]+|[\s,:;-]+$/g, '');
  if (!sentence || sentence.length > SUMMARY_MAX) return null;
  if (hasContactDetails(sentence) || hasPersonName(sentence) || CLIENT_RE.test(sentence) || POSTCODE_RE.test(sentence)) return null;
  if (NOT_THE_WORK_RE.test(sentence) || !WORK_RE.test(sentence.replace(NO_PIPE_RE, ' '))) return null;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/**
 * "nn" is Melvin's name for a road without one: "via nn, Oosterhoutseweg" reads as a typo. A road
 * with a nameless piece in the middle is then there twice in a row.
 */
function withoutNameless(line: string): string {
  return line
    .replace(/\bnn\/|\/nn\b/g, '')
    .replace(/, nn en /g, ' en ')
    .replace(/\bnn(?:,| en) /g, '')
    .replace(/(?:,| en) nn\b/g, '')
    .replace(/(, | en |via )([^,]{3,}?)(?:(?:, | en )\2)+(?=[,.]| en |$)/g, '$1$2');
}

/**
 * "Verkeer wordt omgeleid via …": the lines of the detour text that name the way, each once. Not
 * the labels of the sign routes ("Omleiding 1", "Alternatieve route"), not how residents get in,
 * nothing with contact details, and null when it is too long to read at a glance.
 */
export function safeDetour(detour: unknown): string | null {
  if (typeof detour !== 'string') return null;
  const lines = detour
    .split(/\r?\n/)
    .map((l) => withoutNameless(l.trim()).replace(NO_SIGN_RE, '').trim())
    .filter((l) => /\bvia\b(?!\s+nn\b)/i.test(l) && !ACCESS_RE.test(l) && !hasContactDetails(l) && !PERSON_RE.test(l));
  const text = [...new Set(lines)].join(' ');
  return text !== '' && text.length <= DETOUR_MAX ? text : null;
}

/** "Almelosestraat" of "Almelosestraat, Raalte" or of "Almelosestraat · Bouwactiviteiten, Raalte". */
function titleHead(title: unknown): string {
  return (String(title ?? '').split(/\s·\s|,/)[0] ?? '').trim();
}

/** "07.00", "16:00": the digits of hours are no phone number. */
const HOURS_RE = /\b\d{1,2}[.:]\d{2}\b/g;

/**
 * A sentence of the publisher that says more than his data ("Molenbrug dicht, alleen 's nachts").
 * The pipeline has left out the ones about a person (pipeline/src/contact.js); null for what still
 * says whom to call or comes with a person. A capital alone is no ground here: the sentence is
 * about the street or the bridge it names.
 */
export function safeQuote(q: unknown): string | null {
  if (typeof q !== 'string') return null;
  const sentence = q.trim().replace(/\.$/, '');
  const withoutTimes = sentence.replace(DATE_RE, '').replace(HOURS_RE, '');
  const isAboutSomebody = hasContactDetails(withoutTimes) || PERSON_RE.test(sentence) || CLIENT_RE.test(sentence) || POSTCODE_RE.test(sentence);
  return sentence === '' || isAboutSomebody ? null : sentence;
}

/** What `safeName` reads of a melding. */
interface NamedMelding {
  f: { properties: Pick<ItemProperties, 'title' | 'road'> };
  d?: Pick<ItemDetail, 'street' | 'desc'> | null;
}

function isSafeHead(head: string): boolean {
  if (head === '' || head.length > HEAD_MAX || hasContactDetails(head)) return false;
  return !hasPersonName(head) || (STREET_END_RE.test(head) && !PERSON_RE.test(head));
}

/**
 * What a melding is called, without its place: the geocoded street when its text names it too (else
 * it can be the street next door: "Palmslag" for works on the Sontweg), else the head of its title
 * when that holds no name, number or contact detail, else its road number; '' when there is none.
 */
export function safeName(it: NamedMelding): string {
  const street = typeof it.d?.street === 'string' ? it.d.street.trim() : '';
  if (street !== '' && namesStreet(it, street)) return street;
  const head = titleHead(it.f.properties.title);
  return isSafeHead(head) ? head : (it.f.properties.road ?? '');
}
