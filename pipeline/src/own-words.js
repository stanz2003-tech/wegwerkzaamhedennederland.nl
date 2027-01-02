/**
 * What the publisher's own words add to a verdict that was read from the data (src/impact.js).
 *
 * The records say "dicht" or "max 30 km/u", and the words of the same melding know better: "Weg gestremd"
 * over a speed limit, "op werkdagen van 16.00 tot 18.30 uur" over seven years of closure, "afsluiting
 * parallelweg" over a closed carriageway. In January 2027 some 50 meldingen had such a sentence, and no
 * page said so.
 *
 * | Kind    | Over            | The words say                            | What we do with it                        |
 * |---------|-----------------|------------------------------------------|-------------------------------------------|
 * | `sluit` | hinder, geen    | the street itself is shut                | verdict `onbekend`, and the sentence      |
 * | `groep` | hinder, geen    | it is shut for one kind of traffic       | `onbekend` for them (`ban`), the sentence |
 * | `soms`  | dicht, rijbaan  | it is shut at times, or for minutes      | "niet de hele tijd", and the sentence     |
 * | `deel`  | dicht, rijbaan  | only a parallel road or a ramp is shut   | the sentence                              |
 * | `langs` | dicht, rijbaan  | traffic gets past                        | the sentence                              |
 *
 * The words never make a verdict lighter: that was tried in September 2026 and it opened closed streets.
 * They are quoted, so that a reader can judge. What matters most here is what is left alone: a path, a
 * lane, a ramp, another street, a few minutes, the hours of the town hall.
 */
import { quoteOf } from './quote.js';
import { sentencesOf, unwrapped } from './sentences.js';
import { localClock, toMs } from './time.js';

/** @typedef {'sluit'|'groep'|'soms'|'deel'|'langs'} WordsKind */
/** `veh`: who a `groep` is about. @typedef {{ kind: WordsKind, q: string, veh?: string[] }} OwnWords */

/**
 * @typedef {object} About                what the data says of the melding
 * @property {string} imp
 * @property {string=} road
 * @property {string[]=} bridges         the names of the bridges that lie in that road, near the melding
 * @property {string=} street            the nearest street: some are called Parallelweg
 * @property {string=} start
 * @property {string=} end
 * @property {boolean=} hasHours         the data says at what hours
 * @property {boolean=} isRoadAsWell     the road itself is among the closures, beside its ramps
 * @property {string[]=} signs           what stands on the signs of the detour
 */

const SHUT = '(?:afgesloten|gestremd|gesloten|dicht)';
/** "dicht bij het station", "dicht op de rijbaan": near, not shut. */
const NEAR = String.raw`\s+(?:bij|op\s+de|langs|naast)\b`;
const CLOSING_RE = new RegExp(String.raw`\b(?:\p{L}*afsluit(?:en|ing|ingen)|afgesloten|gestremd|gesloten|stremming(?:en)?|dicht(?!${NEAR}))\b`, 'iu');
/** Melvin's label, in a line of its own: out of a list, no words of theirs. */
const LABEL_RE = /^weg\s+dicht\s+in\s+(?:beide\s+richtingen|een\s+richting)$/iu;

/** The start of a sentence, or what stands behind "Verkeersbelemmering: Algemeen - ". */
const START = String.raw`(?:^|[-–:]\s*)`;
const THE = String.raw`(?:(?:de|het|deze|hele|gehele|betreffende|desbetreffende)\s+)*`;
/** "weg", "Jan de Vriesstraat": the street itself, by its own name or not. */
const STREET = String.raw`(?<name>(?:[\p{L}\d'’][\p{L}\d'’.-]*\s+){0,3}?)[\p{L}'’.-]*(?:straat|straten|laan|weg(?:en|vak)?|rijbaan|plein|kade|singel|gracht|dreef|plantsoen|dijk|brug)\b`;
const SMALL = String.raw`(?:(?:van|de|der|den|het|ter|ten|te|in|op|'t)\s+)*`;
/** In front of the last word of a street only a name can stand: "Jan van der", not "fietspad en". */
const NAME_RE = new RegExp(String.raw`^(?:${SMALL}[\p{Lu}\d][\p{L}\d'’.-]*\s+${SMALL})*$`, 'u');

const STREET_SHUT = [
  // "Weg gestremd", "wordt de weg tijdelijk afgesloten", "zal de Molenweg gestremd worden", "straat afgesloten"
  String.raw`(?:${START}|\b(?:is|zijn|wordt|worden|zal|zullen)\s+)${THE}${STREET}[^;,]*?\b${SHUT}\b(?!${NEAR})`,
  // "Afsluiting Dorpsstraat tussen …", "Kabels / Leidingen, , Afsluiting Molenweg"
  String.raw`(?:${START}|,\s*)(?:(?:tijdelijke|volledige|gehele|totale)\s+)?afsluit(?:ing|en)\s+(?:van\s+)?${THE}${STREET}`,
  String.raw`${START}(?:tijdelijke\s+)?wegafsluiting\b`,
  // "Afsluiting voor verkeer", or that word alone
  String.raw`${START}(?:tijdelijke\s+|volledige\s+)?afsluiting\s*(?:$|voor\s+(?:al(?:le|\s+het)?\s+|het\s+)?(?:doorgaand\s+)?verkeer\b)`,
  String.raw`\bvolledige\s+afsluiting(?:en)?\b`,
  String.raw`\bbeide\s+(?:rij)?richtingen\s+(?:(?:is|zijn|volledig|geheel)\s+)*${SHUT}\b`,
  // "een tijdelijke stremming voor 1,5/3,5 uur in de straat"
  String.raw`\b(?:stremming|afsluiting)\s+(?:[^;,]|,\d){0,60}?\b(?:in|van|op)\s+(?:de|deze)\s+(?:(?:hele|gehele)\s+)?(?:weg|straat|rijbaan)\b`,
  // "willen we graag de rijbaan afsluiten"
  String.raw`\bde\s+(?:hele\s+|gehele\s+)?(?:weg|straat|rijbaan)\s+(?:\p{Ll}+\s+){0,2}afsluiten\b`,
].map((source) => new RegExp(source, 'giu'));

/** Something in or along the street that leaves the street itself usable, or half of it. */
const NOT_THE_STREET_RE =
  /\b\w*rijstro(?:ok|ken)|\bweghelft|\bhelft|\bhal(?:f|ve)\b(?!\s+en\s+volledig)|\b(?:een|1)\s+rijbaan|fiets|rijwiel|voet(?:pad|gang)|\bvoet-|loopbrug|trottoir|stoep|parkeer|\bp\W?plaats|\bventweg|\bparallel|\b(?:op|af|toe|in|uit)-?\s*(?:en\s+\w+)?rit(?:ten)?\b|\bbus(?:baan|strook|halte)|\blinksaf|\brechtsaf|\bperron|\bsteeg|terrein\b|\b(?:ge)?deel(?:te)?\s+(?:van|in)\b|\bgedeeltelijk|\bdeels\b|\bverbindings|\bvaarweg|\bscheep/iu;
/** Nothing is shut, or not yet, or only if. */
const DENIED_RE = /\b(?:geen|niet|nooit|zonder|later|klopt|vervalt|vervallen|opgeheven|kan|kunnen|eventuele?|mogelijke?|indien|overleg|begaanbaar)\b/iu;
/** The closure of another street, for which this one is the way round. */
const ELSEWHERE_RE = /\bomleiding|\b(?:t\.?b\.?v\.?|i\.?v\.?m\.?|vanwege|wegens)\s+(?:de\s+)?\w*afsluiting\b|\b[AN]\s?\d{1,3}\b/iu;
/** For minutes, or now and then. */
const BRIEF_RE = /\b(?:incidente\w*|kort(?:stondig|durend)\w*|korte?\s+(?:stremming|afsluiting)\w*|verkeersstops?|min(?:uten|uut)|per\s+keer|passeren\s+van)\b/iu;
/** One kind of traffic; "motorvoertuigen" are cars as well. */
const KIND = String.raw`(?:\(?(?:brom|snor)\)?-?)?(?:fiets|motor(?!voertuig|verkeer)|tweewieler|vracht|landbouw|zwaar|bussen\b)[\p{L}-]*(?:\s+verkeer\b)?`;
const AND = String.raw`\s*(?:,|\/|\ben\b|\bof\b)\s*(?:alle\s+|het\s+)?`;
const WALKERS = String.raw`voetgangers?`;
/** "dicht voor fietsers", "afsluiting voor vracht- en landbouwverkeer". Nobody asks this site about walking alone. */
const FOR_ONE_KIND_RE = new RegExp(String.raw`(?<!\p{L})(?:${SHUT}|afsluiting|stremming)\s+voor\s+(?:alle\s+|het\s+)?(?:${WALKERS}${AND})?(${KIND}(?:${AND}(?:${KIND}|${WALKERS}))*)`, 'iu');
/** Who the words of that list are; a motorcycle is none of ours. @type {[RegExp, string[]][]} */
const GROUPS = [
  [/(?<!(?:brom|snor)-?)fiets/iu, ['bicycle']],
  [/brom|snor/iu, ['moped']],
  [/tweewieler/iu, ['bicycle', 'moped']],
  [/vracht|zwaar/iu, ['lorry']],
  [/landbouw/iu, ['agricultural']],
  [/bussen/iu, ['bus']],
];

/** Who a sentence shuts out, in the order of the contract. @param {string} sentence */
function shutOut(sentence) {
  const named = FOR_ONE_KIND_RE.exec(sentence)?.[1] ?? '';
  return [...new Set(GROUPS.flatMap(([re, veh]) => (re.test(named) ? veh : [])))];
}

/** "tbv bouwterrein": why, not what. */
const WHY = String.raw`(?:\b(?:t\.?b\.?v\b|ten\s+behoeve\b|i\.?v\.?m\b|in\s+verband\b|vanwege\b|wegens\b))`;
const REST_OF_CLAUSE_RE = new RegExp(String.raw`^(?:(?!${WHY})[^;,(])*`, 'iu');

/** The sentence up to the end of the clause that `m` ends in. @param {string} s @param {RegExpExecArray} m */
function clauseOf(s, m) {
  const end = m.index + m[0].length;
  return s.slice(0, end) + (REST_OF_CLAUSE_RE.exec(s.slice(end))?.[0] ?? '');
}

/** Every place where `re` fits, also one within another: "Over het wegvak is de weg dicht". @param {RegExp} re @param {string} s */
function everyMatch(re, s) {
  /** @type {RegExpExecArray[]} */
  const found = [];
  re.lastIndex = 0;
  for (let m = re.exec(s); m !== null; m = re.exec(s)) {
    found.push(m);
    re.lastIndex = m.index + 1;
  }
  return found;
}

/** @param {string} s */
function shutsStreet(s) {
  const isItself = (/** @type {RegExpExecArray} */ m) => {
    const clause = clauseOf(s, m);
    return NAME_RE.test(m.groups?.name ?? '') && ![NOT_THE_STREET_RE, DENIED_RE, ELSEWHERE_RE].some((not) => not.test(clause));
  };
  return STREET_SHUT.some((re) => everyMatch(re, s).some(isItself));
}

/** "Molenbrug dicht", "De Molenbrug (N764) is in beide richtingen dicht". @param {string} s @param {string} bridge */
function shutsBridge(s, bridge) {
  const name = bridge.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(String.raw`${START}(?:de\s+)?${name}(?!\p{L})[^;,]*\b${SHUT}\b(?!${NEAR})`, 'iu').exec(s);
  return m !== null && !DENIED_RE.test(clauseOf(s, m));
}

/**
 * The sentence in which the publisher shuts the street itself, for everyone: not for a few minutes, and not a
 * path or a ramp. Of a numbered road only its bridges: "De A15 is dicht" has a rule of its own (impact.js).
 * @param {string[]} sentences @param {About} about
 */
function saidShut(sentences, { road = '', bridges = [] }) {
  const isShut = /^[AN]\d/.test(road) ? (/** @type {string} */ s) => bridges.some((b) => shutsBridge(s, b)) : shutsStreet;
  return sentences.find((s) => !BRIEF_RE.test(s) && !FOR_ONE_KIND_RE.test(s) && isShut(s));
}

/** "tussen 9.00 en 15.00 uur", "van 7-16h", "16.00 uur tot 18.30 uur"; not "31.08 t/m 04.09", and not how long it takes. */
const HOURS_RE =
  /(?:\b(?:tussen|van|vanaf)\s+(\d{1,2})(?:[.:](\d{2}))?|\b(\d{1,2})[.:](\d{2}))\s*(?:uur|u|h)?\s*(?:en|tot(?:\s+en\s+met)?|t\/m|-|–)\s*(\d{1,2})(?::(\d{2})|(?:\.(\d{2}))?\s*(?:uur|u|h)(?!\p{L}))/iu;
const PART_OF_DAY_RE = /\b(?:overdag|s\s+(?:nachts|avonds)|in\s+de\s+(?:nacht(?:en)?|avond(?:en|uren)?)|(?:op|tijdens)\s+(?:school|werk)dagen|in\s+het\s+weekend)(?!\p{L})/iu;
const MONTH = '(?:jan|feb|maart|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec)';
const DATE_RE = new RegExp(String.raw`\b\d{1,2}(?:\s+${MONTH}\p{L}*|[-/]\d{1,2}(?![\d:.]))`, 'giu');
/** "4 tot en met vrijdag 8 januari". */
const DATE_RANGE_RE = new RegExp(String.raw`\b\d{1,2}\s*(?:t\/m|tot(?:\s+en\s+met)?|en|-|–)\s*(?:\p{L}+\s+)?\d{1,2}\s+${MONTH}`, 'iu');
const DAY_MS = 24 * 60 * 60 * 1000;

const NOT_ALWAYS_RE = /\bniet\s+(?:altijd|continu|constant|(?:de|het)\s+(?:ge)?hele\s+\p{L}+)\s+(?:\p{L}+\s+){0,3}(?:afgesloten|dicht|gestremd|gebruik)/iu;
const NOW_AND_THEN_RE = /\bincidente(?:el|le)\s+(?:afsluit|afgesloten|dicht|gestremd|stremming)/iu;
const SHORT_STOP_RE =
  /\bverkeersstops?\b|\bkort(?:stondig|durend)e?\s+(?:afgesloten|dicht|gestremd|afsluiting|stremming)|\b(?:max\w*|circa|ca\.?|ongeveer|\d+\s*(?:à|a|-|tot))\s*\d+\s*min(?:uten|uut)?\b[^.]*\b(?:stil|wacht|dicht|afgesloten|passeren)|\bmin(?:uten|uut)?\s+wachttijd/iu;
const AT = String.raw`\d{1,2}(?:[.:]\d{2})?(?:\s*(?:uur|u|h))?`;
const OUTSIDE = String.raw`\b(?:buiten\s+(?:de\s+|deze\s+)?(?:werktijd(?:en)?|werkuren|tijden|uren)|na\s+werktijd|in\s+(?:het\s+weekend|de\s+avonduren)|v(?:oo|óó)r\s+${AT}\s+en\s+na\s+${AT})(?!\p{L})`;
const PASSABLE = '(?:vrij|open|toegankelijk|beschikbaar|begaanbaar|gebruik\\s?maken|geen\\s+(?:afsluiting|stremming|afzetting))';
/** "Buiten deze tijden is de weg vrij", "voor 8 uur en na 16 uur wel toegankelijk", "Weg is open na werktijd", "… 07.00 - 16.00 uur, daarna weer toegankelijk". */
const OPEN_OTHERWISE_RES = [
  new RegExp(String.raw`${OUTSIDE}[^.;]*?(?<!\p{L})${PASSABLE}(?!\p{L})`, 'iu'),
  /\b(?:weg|straat|rijbaan)\s+(?:is\s+)?(?:weer\s+)?(?:open|vrij)\s+(?:na|buiten)\s+(?:de\s+)?werktijd/iu,
  /\d\s*(?:uur|u|h),?\s+daarna\s+(?:is\s+(?:de\s+)?\p{L}+\s+)?weer\s+(?:open|vrij|toegankelijk)/iu,
];
/** Open for some: that is no news for who drives past. */
const FOR_RESIDENTS_RE = /\bvoor\s+(?:de\s+)?(?:hulp|nood|bewoner|aanwonend|bestemming)|(?<!\b(?:muv|m\.u\.v\.|uitgezonderd|behalve)\b[^.]*)\b(?:hulpdienst|brandweer)/iu;
/** When to call the town hall, not when the street is shut. */
const TO_CALL_RE = /\b(?:bellen|vragen|loket)\b/iu;

/** @param {string} s */
function opensOtherwise(s) {
  const m = OPEN_OTHERWISE_RES.map((re) => re.exec(s)).find((found) => found !== null);
  return m !== undefined && !NOT_THE_STREET_RE.test(m[0]) && !FOR_RESIDENTS_RE.test(s);
}

/** "07:00" of "7", "7:00" and "07.00". @param {string} hour @param {string | undefined} minute */
const clock = (hour, minute) => `${hour.padStart(2, '0')}:${minute ?? '00'}`;

/**
 * A closure at certain hours, when those are news: not the hours of the melding itself, and not one day out of
 * many ("op vrijdag 9 oktober om 7:00 t/m 21:00 geldt een volledige afsluiting zonder uitzonderingen").
 * @param {string} s @param {About} about
 */
function shutsAtHours(s, { start, end }) {
  if (!CLOSING_RE.test(s) || NOT_THE_STREET_RE.test(s) || FOR_RESIDENTS_RE.test(s)) return false;
  const [from, to] = [toMs(start), toMs(end)];
  const isWithinDay = from !== undefined && to !== undefined && to - from <= DAY_MS;
  if (!isWithinDay && !DATE_RANGE_RE.test(s) && (s.match(DATE_RE) ?? []).length === 1) return false;
  const h = HOURS_RE.exec(s);
  if (!h) return !isWithinDay && PART_OF_DAY_RE.test(s);
  return !isWithinDay || clock(h[1] ?? h[3], h[2] ?? h[4]) !== localClock(from) || clock(h[5], h[6] ?? h[7]) !== localClock(to);
}

/**
 * The sentence that says the closure holds only at times.
 * @param {string[]} sentences @param {About} about
 */
function saidAtTimes(sentences, about) {
  const own = sentences.filter((s) => !TO_CALL_RE.test(s));
  const isNotAlways = (/** @type {string} */ s) =>
    [NOT_ALWAYS_RE, NOW_AND_THEN_RE, SHORT_STOP_RE].some((re) => {
      const m = re.exec(s);
      return m !== null && !NOT_THE_STREET_RE.test(clauseOf(s, m));
    });
  return own.find(isNotAlways) ?? (about.hasHours ? undefined : (own.find(opensOtherwise) ?? own.find((s) => shutsAtHours(s, about))));
}

const PART_RE = /\b(?:[Pp]arallel(?:baan|rijbaan)?|parallelweg|ventweg|(?:[Bb]us)?(?:[Oo]p|[Aa]f|[Tt]oe)rit(?:ten)?)\b|^(?:Parallelweg|Ventweg)\b/u;
const THE_ROAD_AS_WELL_RE = /\b(?:hoofdrijbaan|inclusief|incl)\b|\ben\s+(?:de\s+)?[AN]\s?\d/iu;
/** From one ramp to another, near a ramp: where it is, not what is shut. */
const PLACE_RE = /\b(?:tussen|vanaf|tot(?:\s+en\s+met)?|t\/m|ter\s+hoogte\s+van|t\.?h\.?v\.?|nabij|bij)\b[^.;]*?(?=\b(?:is|zijn|wordt|worden|afgesloten|dicht|gestremd|gesloten)\b|$)/giu;

const UP_TO_NEXT_RE = new RegExp(String.raw`^(?:(?!\b${SHUT}\b|\.\s)[^;])*`, 'iu');

/** What a sentence shuts first: in front of "is afgesloten", behind "afsluiting". @param {string} sentence */
function shutIn(sentence) {
  const s = sentence.replace(PLACE_RE, ' ');
  const m = CLOSING_RE.exec(s);
  if (!m) return '';
  const after = /afsluit|stremming/iu.test(m[0]) ? (UP_TO_NEXT_RE.exec(s.slice(m.index + m[0].length))?.[0].trim() ?? '') : '';
  return after || s.slice(0, m.index).trim();
}

/** Every sentence that shuts something is about a parallel road or a ramp: the first. @param {string[]} sentences @param {About} about */
function saidPart(sentences, { street = '', isRoadAsWell = false, signs = [] }) {
  if (isRoadAsWell) return undefined;
  const closing = sentences.filter((s) => CLOSING_RE.test(s) && !signs.some((sign) => sign.includes(s)));
  const isPart = (/** @type {string} */ s) => PART_RE.test(shutIn(s)) && !THE_ROAD_AS_WELL_RE.test(s);
  return !/parallel|ventweg/iu.test(street) && closing.every(isPart) ? closing[0] : undefined;
}

const GETS_PAST_RE = /^(?:al\s+het\s+)?verkeer\s+kan\s+(?:er\s+)?(?:\p{Ll}+\s+){0,2}passeren\b|\bdoorgang\s+(?:is|blijft)\s+(?:dus\s+)?(?:altijd\s+|steeds\s+)?mogelijk\b(?!\s+voor\b)/iu;

/** What a sentence of each kind is quoted for: that part has to stay in a long one. @type {Record<WordsKind, RegExp[]>} */
const QUOTED_FOR = {
  sluit: [CLOSING_RE],
  groep: [FOR_ONE_KIND_RE],
  soms: [NOT_ALWAYS_RE, NOW_AND_THEN_RE, SHORT_STOP_RE, ...OPEN_OTHERWISE_RES, HOURS_RE, PART_OF_DAY_RE],
  deel: [CLOSING_RE],
  langs: [GETS_PAST_RE],
};

/**
 * The sentence of the publisher that a reader needs next to the verdict, when there is one.
 * @param {string} text   the comments, the description and the cause
 * @param {About} about
 * @returns {OwnWords | undefined}
 */
export function ownWords(text, about) {
  const whole = unwrapped(text);
  const sentences = sentencesOf(whole).filter((s) => !LABEL_RE.test(s));
  const pick = (/** @type {WordsKind} */ kind, /** @type {string | undefined} */ s) => (s === undefined ? undefined : { kind, q: quoteOf(whole, s, QUOTED_FOR[kind]) });
  if (about.imp === 'dicht' || about.imp === 'rijbaan') {
    return pick('langs', sentences.find((s) => GETS_PAST_RE.test(s))) ?? pick('soms', saidAtTimes(sentences, about)) ?? pick('deel', saidPart(sentences, about));
  }
  const forOneKind = sentences.find((s) => FOR_ONE_KIND_RE.test(s) && !DENIED_RE.test(s) && !/parkeer/iu.test(s));
  const groep = pick('groep', forOneKind);
  return pick('sluit', saidShut(sentences, about)) ?? (groep && forOneKind ? { ...groep, veh: shutOut(forOneKind) } : undefined);
}
