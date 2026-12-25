/**
 * Contact details in the free text of a melding.
 *
 * Road authorities write the name, the phone number and the e-mail address of the person behind the works
 * into the public comments: in September 2026 more than one description in four held an address
 * ("Contactinformatie: …"). A driver has no use for them, and those people did not ask to be on a website. So
 * the sentences and lines that hold them are left out of every text we publish: title, description, detour,
 * quotes.
 *
 * What goes is what gives itself away: an address, a phone number, a word such as "contactpersoon" or
 * "telefonisch", "dhr. …", "Projectleider: …", an arrangement with somebody ("Besproken met Jan Jansen",
 * "Verhuizing Jan de Vries"), the names and functions in the same signature, whoever stands on a contact line
 * wherever else the text names them, and what only led up to all that ("Vragen?", "Uitgevoerd door:"). A name
 * with nothing of the kind around it cannot be told from a place, an event or a company, so it stays. Nothing
 * is reworded; of "De weg is dicht, bel 06-…" the statement stays, up to the comma. The verdict never reads
 * this version (item.js).
 */

import { FIRST_NAMES } from './first-names.js';
import { namesLocation } from './title.js';

const URL_RE = /https?:\S+|www\.\S+/gi;
/** Also a mistyped address without its dot: "jan@examplenl". */
const MAIL_RE = /\S@\S/;
/** With "conctactpersoon", "kontaktpersoon" and every other misspelling. */
const CONTACT_LABEL = '(?:contact(?:gegevens|informatie|info|nummer|adres)?|[ck][a-z]{0,12}perso+n(?:en)?)';
/** Whole words: the Contactweg (Amsterdam) and the Telefoonstraat (Tilburg) are streets. */
const CONTACT_WORD_RE = new RegExp(
  [
    // An app "op uw telefoon" is on the device.
    String.raw`\b(?:${CONTACT_LABEL}|(?<!\bop\s(?:uw|je|jouw)\s)telefoon(?:nummers?|nr)?|tel(?:nr)?|whatsapp|e-?mail(?:en|adres|adressen)?|mail(?:en|adres|adressen)?)\b`,
    String.raw`\bcp\b(?=\s*(?::|=|gemeente|aannemer))`,
    String.raw`\bte bereiken op\s*:?\s*[+(\d]`,
    // Somebody to call; not the bell at a barrier, nor the village of Belt-Schutsloot.
    String.raw`\bbel(?:len|t)?\b(?=\s*[:(+\d]|\s+(?:met|naar|ons|dan)\b)`,
  ].join('|'),
  'i',
);
const CALL_NAME_RE = /(?<!\p{L})(?:[Bb]el|bellen)\s+\p{Lu}/u;
/** The end of a street's name, and of some surnames. */
const STREET = '(?:straat|laan|weg|plein|hof|dreef|kade|singel|pad|park)';
const BEFORE_SURNAME = String.raw`(?:(?:van|de|den|der|ten|ter|v\.?(?:d\.?)?|['’]t)\s+)*`;
/** "dhr. Jansen", "Mevrouw P. de Vries"; not "'s-Heer Arendskerke", nor a street named after somebody. */
const HONORIFIC_RE = new RegExp(
  [
    String.raw`(?<![\p{L}-])(?:[Dd]hr|[Mm]evr|[Mm]vr|[Mm]evrouw|[Mm]w|[Dd]e [Hh]eer)\b\.?\s+${BEFORE_SURNAME}(?!\p{L}+${STREET}\b)\p{Lu}`,
    // "dhr. Westerhof", "de heer Hoogstraat"; the street has "de" in front, and the Heer Bokelweg a capital.
    String.raw`(?<![\p{L}-]|\b[Dd]e\s)(?:[Dd]hr|[Mm]evr|[Mm]vr|[Mm]w|[Dd]e heer)\b\.?\s+${BEFORE_SURNAME}\p{Lu}`,
  ].join('|'),
  'u',
);
const INITIALS = String.raw`(?:\p{Lu}\.\s?){1,4}`;
/** "de Vries", "van den Berg", "van 't Hof", and "Westerhof" as well. */
const ANY_SURNAME = String.raw`${BEFORE_SURNAME}\p{Lu}\p{Ll}+`;
/** Not the end of the Johan de Wittlaan or the Piet Heintunnel. */
const SURNAME = String.raw`${BEFORE_SURNAME}(?!\p{L}+(?:${STREET}|tunnel|brug|sluis)\b)\p{Lu}\p{Ll}+`;
const ROLE = String.raw`(?:[Pp]rojectleid\p{L}*|[Oo]mgevingsmanager|[Tt]oezichthouder|[Uu]itvoerder|[Dd]irectievoerder|[Oo]pzichter|[Ww]erkvoorbereider|[Aa]anspreekpunt|[Aa]anvrager|\p{L}*[Cc]o[öo]rdinator)`;
const ROLES = String.raw`(?<!\p{L})${ROLE}(?:\s*\/\s*${ROLE}){0,3}`;
/** Somebody in a function; not "de uitvoerder plaatst borden". */
const ROLE_NAME_RE = new RegExp(
  [
    // "Projectleider: Jan van Dijk", "Projectleider asfalt: …", "omgevingsmanager = …"
    String.raw`${ROLES}(?:\s+\p{Ll}+)?\s*[:=]`,
    // "omgevingsmanager Jan Jansen", "Projectleider gemeente Jan van Dijk"
    String.raw`${ROLES}(?:\s+(?:gemeente|provincie|waterschap|aannemer))?\s+\p{Lu}`,
    // "Jan Jansen (toezichthouder)", "Jan Jansen, uitvoerder", "Jan Jansen | uitvoerder | Voorbeeld Infra"
    String.raw`(?<!\p{L})\p{Lu}\p{L}+\s*[(,|]\s*${ROLES}`,
    // "Jan Jansen - uitvoerder", "Jan Jansen uitvoerder", and nothing behind it.
    String.raw`(?<!\p{L})\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?\s+${SURNAME}\s+(?:[-–]\s+)?${ROLES}(?=\W*$|\s*[|,(])`,
    // "uitgevoerd als projectleider", "Jan Jansen is de omgevingsmanager"
    String.raw`\b(?:als|is(?:\s+(?:de|uw|onze))?)\s+${ROLES}`,
    // Nothing else on the line: the name is on the one above or below.
    String.raw`^\W*${ROLES}\W*$`,
  ].join('|'),
  'u',
);
/** A function that ordinary sentences have as well ("Medewerker plaatst borden"): it only counts next to a name. */
const JOB_LINE_RE =
  /^\W*(?:(?:[Mm]edewerk(?:st)?er|[Aa]dviseur|[Ee]ngineer|[Tt]eamleider|[Mm]anager|[Tt]echnical)(?!\p{L})(?:[\s/&,-]+[\p{L}.]+){0,5}|(?:[\p{L}.]+[\s/&,-]+){1,6}a\.\s?i)\W*$/u;

/** Longer than any function: on a line of dots the pattern above gets slow. */
const JOB_LINE_MAX = 200;

/** An arrangement with somebody; only next to a person's name does it make a sentence one about people. */
const ARRANGED_RE = /[bg]esp(?:ro|or)ken|(?:heeft|hebben) aangegeven|op last van|opmerkingen van|verwijs|verwezen|afgestemd|kortgesloten|overleg|overeengekomen|\bi\.?o\.?[mv]\b|aanvraag|aangevraagd|gevraagd|verzoek|akkoord|goedgekeurd|vergunning|in opdracht van|opdrachtgever|namens|op de hoogte|verhuizing|reservering/i;
const FIRST = FIRST_NAMES.join('|');
/** Who has two capitals and is nobody: "Gemeente Voorbeeld". */
const AUTHORITY = '(?:Gemeente|Politie|Provincie|Brandweer|Rijkswaterstaat|Waterschap)';
/** Somebody has no article in front of the name, a street does: "de Martin Luther Kingweg", "het Koningin Wilhelmina Plein". */
const NO_ARTICLE = String.raw`(?<!(?<!\p{L})(?:[Dd]e|[Hh]et)\s(?:(?!${AUTHORITY}\b)\p{Lu}[\p{L}.]*\s){0,2})`;
/** "Jan de Vries"; not the Johan Cruijff ArenA, the shop on the corner or the village. */
const PERSON_RE = new RegExp(String.raw`(?<![\p{L}-])${NO_ARTICLE}(?!Albert\s+Heijn\b|Anna\s+Paulowna\b)(?:${FIRST})\s+${SURNAME}(?!\p{L}|\s+[Aa]ren[Aa]\b)`, 'u');
/** "J. van den Berg"; not "J. Jansen B.V.", nor "I.O.V. Gemeente …". */
const INITIALS_NAME_RE = new RegExp(String.raw`(?<![\p{L}.])${NO_ARTICLE}(?!I\.?O\.?[VM]\.|B\.?V\.|N\.?V\.)${INITIALS}${SURNAME}(?!\p{L}|\s+(?:B\.?V|N\.?V|V\.?O\.?F|[Bb]v|[Nn]v|[Vv]of)\b)`, 'u');
/** A line of nothing but a name: "Jan de Vries", "J. van den Berg". */
const PERSON_LINE_RE = new RegExp(String.raw`^\W*(?:${INITIALS}|(?:${FIRST})\s+)${SURNAME}\W*$`, 'u');
/** The same right above or below somebody's own number: "Jan Westerhof". */
const OWNER_LINE_RE = new RegExp(String.raw`^\W*(?:${FIRST})\s+${ANY_SURNAME}\W*$`, 'u');
/** Who the arrangement was made with, whatever the first name: "besproken met Fenna de Vries". */
const WITH = String.raw`(?:[Bb]esproken|[Aa]fgestemd|[Oo]verleg(?:\s+\p{Ll}+){0,2}|[Oo]vereengekomen|[Gg]esproken|[Kk]ortgesloten|[Aa]kkoord)\s+(?:met|van|door)\s+`;
const WITH_NAME_RE = new RegExp(String.raw`${WITH}(?!${AUTHORITY}\b)\p{Lu}\p{Ll}+(?:-\p{L}\p{Ll}+)?\s+${ANY_SURNAME}`, 'u');
/** A line of nothing but two words that may be a name, with a second surname, a star or "| Voorbeeld Infra" behind it. */
const PARTICLES = String.raw`(?:(?:van|v\/d|v\.?d\.?|de|den|der|het|ten|ter|'t)\s+)*`;
const SIGNED_LINE_RE = new RegExp(
  String.raw`^\W*(?:${INITIALS}${PARTICLES}\p{Lu}\p{Ll}+|\p{Lu}\p{Ll}+(?:\s?-\s?\p{Lu}\p{Ll}+)?\s+${SURNAME}(?:\s?[-–]\s?${PARTICLES}\p{Lu}\p{Ll}+)?)\s*(?:\|.*)?\W*$`,
  'u',
);
const INITIALS_LINE_RE = new RegExp(String.raw`^\W*${INITIALS}`, 'u');
const AUTHORITY_START_RE = new RegExp(String.raw`^${AUTHORITY}\b`);
/** Two words with capitals may be a company: a sentence that is about the road as well stays. */
const ROAD_RE = /\bdicht\b|afgesloten|gestremd|omleiding|omgeleid/i;
/** "Voorbeeld Vermeer sluit de N57 af": what a company does, also when it stands on the contact line. */
const ROAD_WORK_RE = /\b(?:sluit|werkt|vernieuwt)\b/;

const PHONE_RES = [
  // Ten digits from a 0, or nine after +31, however they are grouped: "06 - 12 34 56 78", "+31 (0)6 1234 5678".
  // No number opens with two digits but 06: "05-01-27 09-01-27" and "Nachten 01-02-03-04-05" are dates.
  /(?<!\d|\d[.,:/-])\(?0(?![0-57-9]\D)(?:[\s().–-]{0,3}\d){9}(?!\d|[.:]\d)/g,
  /(?:\+|(?<!\d)00)\s?\(?31\)?(?:[\s().–-]{0,3}0)?(?:[\s().–-]{0,3}\d){9}(?!\d)/g,
  // The number of a town hall, behind a name: "Jan Jansen 14 020".
  /(?<=\p{Lu}\p{L}+\s|\()14\s?0[1-9]\d{1,2}(?!\d|[.,:/-]\d|\s*\/)/gu,
];
const DAY_MONTH = String.raw`(?:0?[1-9]|[12]\d|3[01])[-–/.](?:0?[1-9]|1[0-2])`;
const DATE = String.raw`${DAY_MONTH}(?:[-–/.]\d{2})?`;
/** "01-02-2027 07 uur", "08.00-16.00 12 maart", "06-01-27 07.00" and "05-01-27 - 09-01-27" have ten digits as well. */
const DATE_OR_HOURS_RE = new RegExp(
  [
    String.raw`\d{1,2}[-–.\s]\s?\d{1,2}[-–.\s]\s?(?:19|20)\d{2}`,
    String.raw`\d{1,2}\.\d{2}\s*[-–]\s*\d{1,2}\.\d{2}`,
    String.raw`${DATE}\s+(?:[01]?\d|2[0-4])\.[0-5]\d(?!\d|[.\s]\d)`,
    String.raw`${DATE}\s+[-–]\s+${DATE}`,
    // Without a dash only with both years: "06-12 10.11.12" is a phone number.
    String.raw`${DAY_MONTH}[-–/.]\d{2}\s+${DAY_MONTH}[-–/.]\d{2}`,
    // "05-01 06-01 07-01": three days in a row; "06-12 10-11 12" is a phone number.
    String.raw`${DAY_MONTH}\s+${DAY_MONTH}\s+${DAY_MONTH}`,
  ].join('|'),
);

/** Nothing but a number, ten digits or a digit off: "010 12345678". */
const NUMBER_LINE_RE = /^\W*(?!0[0-57-9]\D)(?:\d[\s().–-]*){9,12}$/;

/** The rest of a line that opens with a contact label belongs to it, full stops and all. */
const LABEL_LINE_RE = new RegExp(String.raw`^\W*${CONTACT_LABEL}\b`, 'i');
/** The line that Melvin puts under every melding. */
const MELVIN_LINE_RE = /^\W*contactinformatie\s*:/i;
/** "Contactpersoon:", "Naam:" with nothing behind it: the name is on the next line. */
const BARE_LABEL_RE = new RegExp(String.raw`^\W*(?:${CONTACT_LABEL}|naam|uitvoerder|projectleider)\s*:?\s*$`, 'i');
/** Not the end of a sentence: "dhr. J. Jansen", "tel. 06", "Mw. v.d. Berg"; "tot 16.00 u." is one. */
const ABBREVIATION_END_RE = /(?:^|[\s(.])(?:dhr|mevr|mvr|mw|hr|ing|ir|drs?|mr|tel|nrs?|ri|(?!u)\p{L})\.$/iu;
/** "De N57 is in beide richtingen dicht, bel …": a plain statement, up to the first comma or bracket. No question, no "als". */
const PART = String.raw`(?:[^,;:()?!]|(?<=\d)[,:](?=\d)){0,200}?`;
const SHUT_STATEMENT_RE = new RegExp(String.raw`^((?:De|Het|Deze|[AN]\d{1,3})\s${PART}\b(?:is|wordt|blijft|zijn|worden|blijven)\s${PART}\b(?:dicht|afgesloten|gestremd)\b${PART})\s*(?:[;()]|[,:](?!\d))`);
/** Not only about people: "maar bel 06-… voor een ontheffing". */
const LIMIT_RE = /\b(?:maar|wel|ook|behalve|tenzij|tot|vanaf|daarna)\b/i;
/** "Contactinformatie: Fenna de Vries, Voorbeeld Infra, …": who the line is about. */
const LISTED_RE = /^[^:]{1,60}:\s*(?:(?:dhr|mevr|mvr|mw|de heer|mevrouw)\b\.?\s*)?([^,(|]+)/i;
/** "Heeft u vragen of wilt u meer informatie?": the answer is in the sentence behind it. */
const QUESTION_RE = /(?:vragen|informatie)[^.!?]{0,200}\?\s*$/i;

/** Nothing but the announcement of what comes next: "Uitgevoerd door:", "Dit is". */
const LEAD_RE = /(?::|(?<!\p{L})(?:door|via|aan|met|dit is))\s*$/iu;
/** "Bereikbaar op maandag t/m vrijdag": the person, not the street ("Bereikbaar via de Dorpsstraat"). */
const OFFICE_HOURS_RE = /^\W*(?:bereikbaar|aanwezig|werkdagen)\s*:?\s+(?:(?:op|van|tussen)\s+)?(?:\d|(?:ma|di|wo|do|vr|za|zo)(?:\p{L}*dag)?(?!\p{L})|werkdagen|dagelijks)/iu;

const NAME_WORDS_MAX = 6;
/** A signature: name, function, company, street, town, number. */
const NEAR_LINES = 5;
/** A line this long may have been broken off in the middle of a sentence. */
const WRAPPED_MIN = 40;
const NAME_PARTICLES = new Set(['van', 'de', 'den', 'der', 'het', "'t", '’t', 'ten', 'ter', 'en', 'of', 'bij', 'v.', 'vd', 'v.d.', 'v/d', 'el', 'al', 'von', 'functie', 'naam']);
/** "Jan op den Berg", "in 't Veld"; not the detour line "Boxtel uit". */
const NAME_PREPOSITION_RE = /^(?:op|in|aan|uit) (?:de|den|der|het|['’]t)$/;
const ROLE_WORD_RE = new RegExp(`^${ROLE}$`, 'u');
/** Capitals and all, these lines are about the work or the event: "Omleiding Noord", "Kermis Zuid". */
const WORK_WORD_RE = new RegExp(
  [
    'omleid|beperk|afsluit|afgesloten|dicht|stremming|hinder|fase|route|verkeer|parkeer|rijbaan|rijstro|fiets|voet|weekend|nacht|brug|tunnel',
    'werk|bouw|aansluit|riool|kabel|leiding|asfalt|onderhoud|inrichting|aanleg|vervang|vernieuw|reconstructie|renovatie|sloop',
    'evenement|kermis|markt|feest|festival|marathon|optocht|intocht|concert|corso|braderie',
    'doorgang|hulpdienst|bezoeker|bewoner|open|gestremd|versmal|toegang|haltes?\\b|vervalt|vervallen',
  ].join('|'),
  'i',
);

/** @param {string} s */
function hasPhoneNumber(s) {
  // Ten digits are "06-01-27 07-01": with the year behind them they are two dates.
  const isDate = (/** @type {RegExpMatchArray} */ m) => DATE_OR_HOURS_RE.test(s.slice(m.index, (m.index ?? 0) + m[0].length + '-27'.length));
  return PHONE_RES.some((re) => [...s.matchAll(re)].some((m) => !isDate(m))) || (NUMBER_LINE_RE.test(s) && !DATE_OR_HOURS_RE.test(s));
}

/** @param {string} sentence */
function holdsContact(sentence) {
  const s = sentence.replace(URL_RE, ' ');
  return MAIL_RE.test(s) || CONTACT_WORD_RE.test(s) || CALL_NAME_RE.test(s) || HONORIFIC_RE.test(s) || ROLE_NAME_RE.test(s) || hasPhoneNumber(s) || isArrangement(s);
}

/** @param {string} s */
function isArrangement(s) {
  return (ARRANGED_RE.test(s) && (PERSON_RE.test(s) || INITIALS_NAME_RE.test(s))) || (WITH_NAME_RE.test(s) && !ROAD_RE.test(s));
}

/** @param {string} line */
function sentencesIn(line) {
  const pieces = line.split(/(?<=[.!?])\s+(?=[\p{Lu}(])/u);
  // Where a sentence starts, so that each is joined once: one string that grew made "J. J. J. …" quadratic.
  const starts = pieces.flatMap((_, i) => (i > 0 && ABBREVIATION_END_RE.test(pieces[i - 1]) ? [] : [i]));
  return starts.map((from, n) => pieces.slice(from, starts[n + 1]).join(' '));
}

/**
 * What a sentence with contact details still says about the road; '' when that is nothing. Also when more
 * would go than what is about people: "De weg is dicht, op 6 mei ook, bel …" says less up to its comma.
 * @param {string} sentence
 * @param {(part: string) => boolean} namesListed
 */
function statementOf(sentence, namesListed) {
  const statement = SHUT_STATEMENT_RE.exec(sentence)?.[1];
  if (statement === undefined || holdsContact(statement)) return '';
  const parts = sentence.slice(statement.length).split(/[,;:()]+/).filter((part) => /[\p{L}\d]/u.test(part));
  const isAboutPeople = (/** @type {string} */ part) => (holdsContact(part) || namesListed(part) || isNameLine(part, false)) && !LIMIT_RE.test(part);
  return parts.every(isAboutPeople) ? `${statement}.` : '';
}

/**
 * The line without its sentences about people; '' when nothing is left.
 * @param {string} line
 * @param {string[]} listed   who stands on a contact line of the same text (`listedName`)
 */
function withoutContactSentences(line, listed) {
  const sentences = sentencesIn(line);
  const isLabelled = LABEL_LINE_RE.test(line);
  const isRoadWork = (/** @type {string} */ s) => ROAD_RE.test(s) || ROAD_WORK_RE.test(s);
  const namesListed = (/** @type {string} */ s) => listed.some((name) => isNamed(s, name) && (PERSON_RE.test(name) || !isRoadWork(s)));
  const isContact = sentences.map((s) => holdsContact(s) || (isLabelled && !ROAD_RE.test(s)) || namesListed(s));
  if (!isContact.includes(true)) return line;
  const kept = sentences.map((s, i) => (isContact[i] ? statementOf(s, namesListed) : isContact[i + 1] && QUESTION_RE.test(s) ? '' : s));
  return kept.filter(Boolean).join(' ').trim();
}

/**
 * "Jan van der Jansen", "Uitvoerder", "Voorbeeld Infra B.V.": a line of nothing but names and functions. One
 * word alone may as well be the kind of work ("Boomonderhoud"), unless a bare label announced a name.
 * @param {string} line
 * @param {boolean} afterLabel
 */
function isNameLine(line, afterLabel) {
  if (PERSON_LINE_RE.test(line)) return true;
  const words = line.split(/(?:[\s,;:()/&+|*]|(?<!\S)[-–](?!\S))+/).filter(Boolean);
  // "Werkvoorbereider" is a function, not work.
  const isAboutWork = words.some((w) => WORK_WORD_RE.test(w) && !ROLE_WORD_RE.test(w));
  if (words.length === 0 || words.length > NAME_WORDS_MAX || isAboutWork || namesLocation(line, undefined)) return false;
  const isNamePart = (/** @type {string} */ w, /** @type {number} */ i) =>
    /^\p{Lu}[\p{L}.'’-]*$/u.test(w) || NAME_PARTICLES.has(w.toLowerCase()) || ROLE_WORD_RE.test(w) || (i > 0 && NAME_PREPOSITION_RE.test(`${w} ${words[i + 1]}`));
  if (!words.every(isNamePart)) return false;
  return words.length > 1 || afterLabel || ROLE_WORD_RE.test(words[0]);
}

/**
 * "Fenna de Vries", "J. vd Berg | Voorbeeld Infra": two words that are a name when a number, an address or a
 * function is near, and that say nothing about a place or the work.
 * @param {string | undefined} line
 */
function isSignature(line) {
  if (line === undefined || !SIGNED_LINE_RE.test(line)) return false;
  const name = line.split('|')[0].trim();
  return INITIALS_LINE_RE.test(line) || (!WORK_WORD_RE.test(name) && !namesLocation(name, undefined));
}

/** Not in the Jan Jansenstraat. */
/** @param {string} s @param {string} name */
const isNamed = (s, name) => s.split(name).slice(1).some((rest) => !/^\p{L}/u.test(rest));

/** Who a contact line is about, when that looks like a name: somebody, or a company of two words. */
/** @param {string} line @returns {string[]} */
function listedName(line) {
  const name = holdsContact(line) ? LISTED_RE.exec(line)?.[1].trim() : undefined;
  return name !== undefined && isSignature(name) && !AUTHORITY_START_RE.test(name) ? [name] : [];
}

/** "Fenna de Vries ⏎ Medewerker Verkeer" */
/** @param {string[]} lines @param {number} i */
const isJobLine = (lines, i) => lines[i].length <= JOB_LINE_MAX && JOB_LINE_RE.test(lines[i]) && (isSignature(lines[i - 1]) || isSignature(lines[i + 1]));

/** "… de opbrengst gaat naar ⏎ de Stichting Voorbeeld.": the end of the sentence on the line above. */
/** @param {string[]} lines @param {number} i */
const runsOn = (lines, i) => i > 0 && lines[i - 1].length >= WRAPPED_MIN && /[\p{L},]\s*$/u.test(lines[i - 1]) && /^\s*\p{Ll}.*[.!?]\s*$/u.test(lines[i]);

/** A line that is somebody's own; not the "Contactinformatie: …" that Melvin puts under every melding. */
/** @param {string[]} lines @param {number} i */
function isPersonal(lines, i) {
  const line = lines[i];
  if (LABEL_LINE_RE.test(line)) return false;
  return MAIL_RE.test(line.replace(URL_RE, ' ')) || hasPhoneNumber(line) || ROLE_NAME_RE.test(line) || isJobLine(lines, i);
}

/** The lines with text, by number: a blank line is no distance. */
/** @param {string[]} lines */
const filledOf = (lines) => lines.flatMap((line, i) => (line.trim() === '' ? [] : [i]));

/** @typedef {(lines: string[], kept: string[]) => string[]} Pass   kept: what is left of each line, '' when it went */

/**
 * The name above the number, and the function above the name: from every line that went, outwards. The line
 * that Melvin adds says nothing about the one next to it, so that has to be somebody for sure.
 */
/** @type {Pass} */
function withoutNeighbours(lines, kept) {
  const gone = new Set(filledOf(lines).filter((i) => kept[i] === ''));
  const isSomebody = (/** @type {string} */ line) => PERSON_RE.test(line) || INITIALS_NAME_RE.test(line);
  const isName = (/** @type {number} */ i, /** @type {number} */ from) =>
    gone.has(from) && !gone.has(i) && !runsOn(lines, i) && isNameLine(lines[i], i > 0 && BARE_LABEL_RE.test(lines[i - 1])) && (!MELVIN_LINE_RE.test(lines[from]) || isSomebody(lines[i]));
  for (let i = 1; i < lines.length; i++) if (isName(i, i - 1)) gone.add(i);
  for (let i = lines.length - 2; i >= 0; i--) if (isName(i, i + 1)) gone.add(i);
  return kept.map((k, i) => (gone.has(i) ? '' : k));
}

/** "Fenna de Vries", "Voorbeeldbedrijf", "06-…": a name goes with a number a few lines away as well. */
/** @type {Pass} */
function withoutSignatures(lines, kept) {
  const filled = filledOf(lines);
  const isOwner = (/** @type {number} */ i, /** @type {number} */ at) => OWNER_LINE_RE.test(lines[i]) && [filled[at - 1], filled[at + 1]].some((j) => j !== undefined && kept[j] === '' && isPersonal(lines, j));
  const isSigned = (/** @type {number} */ i, /** @type {number} */ at) => {
    if (isOwner(i, at)) return true;
    const gone = filled.slice(Math.max(0, at - NEAR_LINES), at + NEAR_LINES + 1).filter((j) => kept[j] === '');
    return (gone.length > 0 && PERSON_LINE_RE.test(lines[i])) || (isSignature(lines[i]) && gone.some((j) => isPersonal(lines, j)));
  };
  const signed = new Set(filled.filter((i, at) => kept[i] !== '' && isSigned(i, at)));
  return kept.map((k, i) => (signed.has(i) ? '' : k));
}

/**
 * What only led up to the sentence that went: "Vragen?", "Uitgevoerd door:", or its first half when it ran on
 * over the line break ("… Dit is ⏎ afgestemd met Fenna de Vries").
 * @param {string[]} own   the sentences of the line above it
 * @param {string} next   the line it opened
 */
function leadsUp(own, next) {
  const last = own[own.length - 1];
  if (ROAD_RE.test(last)) return false;
  return QUESTION_RE.test(last) || LEAD_RE.test(last) || (own.length > 1 && /^\p{Ll}/u.test(next) && /[\p{L},]$/u.test(last));
}

/**
 * What hangs on the sentence that went: somebody's office hours, or its last words when it ran on over the line break.
 * @param {string} first   the first sentence of the line below it
 * @param {string} previous   the line it ended
 */
function hangsOn(first, previous) {
  if (OFFICE_HOURS_RE.test(first)) return !ROAD_RE.test(first);
  // It ended on a word, not on a full stop or an address.
  if (LABEL_LINE_RE.test(previous) || !/(?:^|\s)[\p{L}'’-]+,?\s*$/u.test(previous)) return false;
  return /^\([^)]*\)\W*$/.test(first) || (previous.length >= WRAPPED_MIN && /[.!?]$/.test(first) && first.split(/\s+/).length <= 3);
}

/** @type {Pass} */
function withoutLooseEnds(lines, kept) {
  const filled = filledOf(lines);
  const ends = filled.map((i) => ({ first: sentencesIn(lines[i])[0].trim(), last: (sentencesIn(lines[i]).at(-1) ?? '').trim(), left: kept[i].trim() }));
  const lostFirst = (/** @type {number} */ at) => at < filled.length && !ends[at].left.startsWith(ends[at].first.slice(0, 20));
  const lostLast = (/** @type {number} */ at) => at >= 0 && !ends[at].left.endsWith(ends[at].last.slice(-20));
  const trimmed = new Map(filled.map((i, at) => {
    const own = kept[i] === '' ? [] : sentencesIn(kept[i]);
    const isTail = own.length > 0 && lostLast(at - 1) && hangsOn(own[0], lines[filled[at - 1]]);
    const isLead = own.length > 0 && lostFirst(at + 1) && !LABEL_LINE_RE.test(lines[filled[at + 1]]) && leadsUp(own, lines[filled[at + 1]]);
    return [i, isTail || isLead ? own.slice(isTail ? 1 : 0, isLead ? -1 : own.length).join(' ') : kept[i]];
  }));
  return kept.map((k, i) => trimmed.get(i) ?? k);
}

/**
 * The text without contact details; undefined when nothing else was in it, and the very same text when it
 * holds none.
 * @param {string | undefined} text
 * @returns {string | undefined}
 */
export function withoutContactDetails(text) {
  const lines = text?.split('\n') ?? [];
  const jobs = lines.map((_, i) => isJobLine(lines, i));
  if (!jobs.includes(true) && !lines.some(holdsContact)) return text;
  const listed = [...new Set(lines.flatMap(listedName))];
  const kept = [withoutNeighbours, withoutSignatures, withoutLooseEnds].reduce(
    (left, pass) => pass(lines, left),
    lines.map((line, i) => (jobs[i] ? '' : withoutContactSentences(line, listed))),
  );
  const rest = kept.filter((k, i) => k !== '' || lines[i].trim() === '').join('\n').trim();
  return rest === '' ? undefined : rest;
}
