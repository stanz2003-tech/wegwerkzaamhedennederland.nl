/**
 * Free-text hygiene for everything a road authority typed: contact details are removed (the
 * licence allows reuse of the data, not republishing somebody's e-mail address or phone number),
 * whitespace is normalised and titles are cut to the contract's 120 characters.
 */

import { withoutPersonNames } from './person-names.js';

export const TITLE_MAX = 120;

/** "@", or the spelled-out forms people use against spam: "(at)", "[at]", " at ". */
const EMAIL_AT = String.raw`(?:@|\s?[[(]at[\])]\s?|\s+at\s+)`;
/** ".", or "(dot)" / "[dot]". */
const EMAIL_DOT = String.raw`(?:\.|\s?[[(]dot[\])]\s?)`;
const EMAIL = new RegExp(
  String.raw`[A-Za-z0-9._%+-]+${EMAIL_AT}[A-Za-z0-9-]+(?:${EMAIL_DOT}[A-Za-z0-9-]+)*${EMAIL_DOT}[A-Za-z]{2,}\b`,
  'g',
);
/**
 * A foreign phone number (a Dutch or German contractor): `+` or `00` and a country code other than
 * 32, then 7 to 12 digits. Or a Belgian one: `0`, `+32` or `0032`, then 8 or 9 more digits, each
 * optionally preceded by one separator (space, dot, slash or dash). 0800 numbers have 8 digits. A
 * slash may be typed twice or between spaces: "0477//12 34 56" was published on 21 Dec 2026.
 */
const PHONE = /(?<![\d/.,-])(?:\+|00)(?!32)[1-9]\d{0,2}(?:[ ./-]?\d){7,12}(?!\d)|(?<![\d/.,-])(?:\+32|0032|0)[ ./-]?[1-9](?:(?:[ ./-]|\/\/| \/ )?\d){6,8}(?![\d])|(?<![\d/.,-])4[5-9]\d{7}(?!\d)/g;
/**
 * A line right above a contact line that belongs to it: a label ("werfleider:") or a few words
 * without digits or sentence punctuation (the name of a person or a firm).
 */
const CONTACT_LEAD = /^(?:.{0,40}:|[^\d.,;:!?]{1,40})$/;
const MAX_LEAD_LINES = 3;
/** dd-mm-yyyy or dd-mm-yy with the same separator twice, not glued to other digits. */
const DATE = /(?<!\d)(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g;
const MIN_PHONE_DIGITS = 8;
/** What is left of a line after removing a contact detail is dropped when it is this short. */
const CONTACT_LINE_MAX = 60;
const MAX_DAY = 31;
const MAX_MONTH = 12;
/** A word that only introduced the contact detail that was just removed. */
const ORPHAN_LABEL = /\(?\b(?:tel(?:efoon|efonisch)?|gsm|e-?mail|mailadres|telefoonnummer)\b\s*[.:]?\s*\)?(?=\s*(?:[.,;)]|$))/gi;
const EMPTY_BRACKETS = /\(\s*[.:,;-]?\s*\)/g;
/** A short line that names the person in a role ("Werfleider: <name>"), with or without contact details. */
const PERSON_ROLE = String.raw`(?:contact(?:persoon|gegevens)?|werfleider|werftoezichter|toezichter|leidend ambtenaar|projectleider|verantwoordelijke|aanspreekpunt)`;
const PERSON_LINE = new RegExp(String.raw`^${PERSON_ROLE}\b[^:]{0,20}:\s*\S.{0,60}$`, 'i');
/** The same role without a colon, followed by nothing but a name: "Werfleider AWV P. Van der Peeters". */
const PERSON_ROLE_THEN_REST = new RegExp(String.raw`^${PERSON_ROLE}\s+(.{1,60})$`, 'i');
const NAME_WORD = String.raw`(?:\p{Lu}[\p{L}'.-]*|van|de|der|den|ter|ten|'t)`;
const NAME_ONLY = new RegExp(String.raw`^${NAME_WORD}(?:\s+${NAME_WORD}){0,5}$`, 'u');

/**
 * A line that only names the person in charge, with or without a colon after the role.
 * @param {string} line
 */
function isPersonLine(line) {
  if (PERSON_LINE.test(line)) return true;
  const rest = PERSON_ROLE_THEN_REST.exec(line)?.[1];
  return rest !== undefined && NAME_ONLY.test(rest);
}
const SMALL_WORDS = new Set(['aan', 'bij', 'de', 'den', 'der', 'en', 'in', 'op', 'ten', 'ter', 'van', "'t", "'s"]);

/**
 * True when the match is a phone number and not a date or a short number.
 * @param {string} match
 */
function isPhone(match) {
  if (holdsDate(match)) return false;
  const digits = match.replace(/\D/g, '').length;
  return digits >= MIN_PHONE_DIGITS;
}

/**
 * A date with a four-digit year anywhere, or with a two-digit year at the very start: "01/02/2026
 * 08" and "05.02.26 08.00" are dates, "0475/12.10.20" is a phone number.
 * @param {string} match
 */
function holdsDate(match) {
  for (const m of match.matchAll(DATE)) {
    const day = Number(m[1]);
    const month = Number(m[3]);
    if (day < 1 || day > MAX_DAY || month < 1 || month > MAX_MONTH) continue;
    if (m[4].length === 4 || m.index === 0) return true;
  }
  return false;
}

/**
 * Remove e-mail addresses and phone numbers. A short line that held one is dropped as a whole: it
 * is a contact line ("contactpersoon <name> 0470 ...") and what would be left of it is the name.
 * In a longer line only the detail goes, together with the label that announced it. The short
 * lines right above a contact line (a label, a name, a firm) go with it:
 * "werfleider:\nPiet Pieters\n0470 12 34 56" leaves nothing.
 * @param {string} text
 * @returns {string}
 */
export function stripContacts(text) {
  if (text.search(EMAIL) === -1 && text.search(PHONE) === -1) return text;
  /** @type {string[]} */
  let kept = [];
  let inContactBlock = false;
  for (const line of text.split('\n')) {
    const stripped = stripLine(line);
    if (stripped !== undefined) {
      kept.push(stripped);
      inContactBlock = false;
      continue;
    }
    if (!inContactBlock) kept = withoutContactLead(kept);
    inContactBlock = true;
  }
  return kept.join('\n').trim();
}

/**
 * The lines without the lead of the contact line that followed them: everything from a label
 * ("werfleider:") within the last few short lines, or else the one short line right above it
 * (the name).
 * @param {string[]} lines
 * @returns {string[]}
 */
function withoutContactLead(lines) {
  let leads = 0;
  while (leads < MAX_LEAD_LINES && leads < lines.length && CONTACT_LEAD.test(lines[lines.length - 1 - leads].trim())) {
    leads++;
  }
  if (leads === 0) return lines;
  for (let back = 1; back <= leads; back++) {
    if (lines[lines.length - back].trim().endsWith(':')) return lines.slice(0, lines.length - back);
  }
  return lines.slice(0, -1);
}

/**
 * @param {string} line
 * @returns {string | undefined} undefined when the line was a contact line
 */
function stripLine(line) {
  const without = line.replace(EMAIL, '').replace(PHONE, (match) => (isPhone(match) ? '' : match));
  if (without === line) return line;
  const rest = without
    .replace(ORPHAN_LABEL, '')
    .replace(EMPTY_BRACKETS, '')
    .replace(/[ \t]+([.,;)])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return rest.length <= CONTACT_LINE_MAX ? undefined : rest;
}

/**
 * Contact details and people's names stripped, whitespace collapsed, one paragraph per line.
 * @param {unknown} value
 * @returns {string | undefined} undefined when nothing readable is left
 */
export function cleanText(value) {
  if (typeof value !== 'string') return undefined;
  const collapsed = stripContacts(value)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
  const lines = withoutPersonNames(collapsed.join('\n'))
    .split('\n')
    .filter((line) => line.length > 0 && !isPersonLine(line));
  return lines.length > 0 ? lines.join('\n') : undefined;
}

/**
 * The marks of a note an applicant wrote to the city rather than a description of the work: a
 * greeting or sign-off, a person addressed or named by title, "<name> is ervan op de hoogte",
 * "bevestigd door", a contact role, or the applicant speaking for themselves ("wij", "ons").
 * Such a note names people and their homes; it is fine as a description, not as a title.
 */
const NOTE_PHRASE = new RegExp(
  [
    String.raw`^(?:beste|geachte|hallo|goede(?:n|)(?:morgen|middag|avond|dag)|goeie(?:morgen|middag|dag))\b`,
    String.raw`[,;:.]\s*(?:beste|geachte|hallo|goede(?:n|)(?:morgen|middag|avond|dag)|goeie(?:morgen|middag|dag))\b`,
    String.raw`\b(?:mvg|m\.v\.g\.?|(?:met )?vriendelijke groet(?:en)?|groeten)\b`,
    String.raw`(?<![\p{L}-])t\.?\s?a\.?\s?v\.?(?![\p{L}-])|\bter attentie van\b`,
    String.raw`\b(?:de heer|mevrouw|meneer|dhr\.?|mevr\.?)\s+\p{Lu}`,
    String.raw`\b(?:is|zijn|werd|werden) (?:er|hier|daar)van op de hoogte\b|\bop de hoogte (?:gebracht|gesteld)\b`,
    String.raw`\bbevestigd door\b`,
    String.raw`\b${PERSON_ROLE}\b`,
  ].join('|'),
  'iu',
);
/** First person, case-insensitive but not part of a name: "Onze-Lieve-Vrouwstraat", "WE-dienst". */
const FIRST_PERSON = /(?<![\p{L}-])(?:ik|wij|we|ons|onze|mijn)(?![\p{L}-])/iu;

/**
 * True when the text reads as a note from an applicant (see NOTE_PHRASE), not as a title.
 * @param {string} text
 */
export function isPersonalNote(text) {
  return NOTE_PHRASE.test(text) || FIRST_PERSON.test(text);
}

/**
 * Join the parts that exist, one per line; a part that repeats an earlier one is skipped.
 * @param {(string | undefined)[]} parts
 * @returns {string | undefined}
 */
export function joinParagraphs(parts) {
  /** @type {string[]} */
  const kept = [];
  for (const part of parts) {
    if (!part) continue;
    if (kept.some((k) => k.toLowerCase() === part.toLowerCase())) continue;
    kept.push(part);
  }
  return kept.length > 0 ? kept.join('\n') : undefined;
}

/**
 * First line of the text, cut at a word boundary to at most `TITLE_MAX` characters.
 * @param {string} text
 * @returns {string}
 */
export function truncateTitle(text) {
  const line = text.split('\n')[0].trim();
  if (line.length <= TITLE_MAX) return line;
  const cut = line.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  const head = space > TITLE_MAX / 2 ? cut.slice(0, space) : cut;
  return `${head.replace(/[\s,;:.-]+$/, '')}…`;
}

/**
 * "SINT-PIETERS-LEEUW" → "Sint-Pieters-Leeuw", "HEIST-OP-DEN-BERG" → "Heist-op-den-Berg". A name
 * that already has lower case letters is returned as it is.
 * @param {string} name
 * @returns {string}
 */
export function titleCase(name) {
  if (name !== name.toUpperCase()) return name;
  let first = true;
  return name.toLowerCase().replace(/[^\s()-]+/g, (word) => {
    const small = !first && SMALL_WORDS.has(word);
    first = false;
    if (small) return word;
    const start = word.startsWith("'") ? 1 : 0;
    return word.slice(0, start) + word.charAt(start).toUpperCase() + word.slice(start + 1);
  });
}
