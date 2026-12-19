/**
 * Names as people write them. The street gazetteer behind Street Manager shouts ("ELMSETT ROAD",
 * "WITHAM ST HUGHS"); the site prints "Elmsett Road, Witham St Hughs". Nothing is invented: only
 * the capitals change, and road numbers are read from the street name, never guessed.
 */

/** Words that stay in lower case inside a name (not as its first word). */
const SMALL_WORDS = new Set(['and', 'of', 'the', 'on', 'upon', 'in', 'le', 'la', 'de', 'by', 'under', 'next', 'cum', 'with', 'at', 'en', 'super', 'sub', 'juxta', 'near', 'for']);
/** In street names "from" and "to" link two places; in place names they do not occur. */
const STREET_SMALL_WORDS = new Set([...SMALL_WORDS, 'from', 'to', 'fronting', 'adjacent', 'opposite', 'outside', 'between', 'rear']);
/** Compass points and the single letters of junction descriptions. */
const STREET_CAPITALS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW', 'NB', 'SB', 'EB', 'WB', 'J', 'JCT']);
/** Abbreviations in organisation names, with the spelling the organisations use themselves. */
const ORG_SPELLING = new Map(
  Object.entries({
    bt: 'BT',
    uk: 'UK',
    ssepd: 'SSEPD',
    sse: 'SSE',
    sgn: 'SGN',
    gtc: 'GTC',
    esp: 'ESP',
    ukpn: 'UKPN',
    nhs: 'NHS',
    ses: 'SES',
    ee: 'EE',
    cctv: 'CCTV',
    tfl: 'TfL',
    plc: 'plc',
    ltd: 'Ltd',
    hs2: 'HS2',
    o2: 'O2',
    gb: 'GB',
    nwl: 'NWL',
    mbc: 'MBC',
  }),
);

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const ROAD_AT_START = /^([ABM])(\d{1,4})(\(M\))?(?=$|[\s,;:/-])/i;
/** A road number anywhere in a word: A21, B2244, M6, A1(M), also inside "A130/A1114". */
const ROAD_TOKEN = /^[ABM]\d{1,4}(\(M\))?$/i;
const DEFAULT_MAX = 200;

/**
 * Untrusted text from a feed → one line of plain text, or undefined when nothing is left.
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string | undefined}
 */
export function clean(value, max = DEFAULT_MAX) {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim();
  if (text === '') return undefined;
  return text.length > max ? text.slice(0, max).trimEnd() : text;
}

/**
 * @param {string} raw  town or village as the gazetteer has it
 * @returns {string}
 */
export function placeLabel(raw) {
  return recase(raw, SMALL_WORDS, false);
}

/**
 * @param {string} raw  street name or description as the gazetteer has it
 * @returns {string}
 */
export function streetLabel(raw) {
  return recase(raw, STREET_SMALL_WORDS, true);
}

/**
 * Organisation name: left alone when it already has lower case letters (the organisation chose
 * that spelling), recased when it is all capitals.
 * @param {string} raw
 * @returns {string}
 */
export function orgLabel(raw) {
  // "AFFINITY WATER - C": a trailing one-letter code is the promoter's internal district.
  const text = (clean(raw) ?? '').replace(/\s+-\s+[A-Z0-9]$/i, '');
  if (/[a-z]/.test(text)) return text;
  return text
    .split(' ')
    .map((word, i) => orgWord(word, i === 0))
    .join(' ');
}

/**
 * The road number a street name starts with. "A21 FROM J A28…" is the A21; "HIGH STREET (B1234)"
 * and "ROAD FROM A1 TO THE GREEN" only mention a road, and "A1 PARADE" is a street name.
 * @param {string | undefined} streetName
 * @returns {{ road: string, roadType: 'M' | 'A' | 'B' } | undefined}
 */
export function roadOf(streetName) {
  const text = clean(streetName);
  if (!text) return undefined;
  const match = ROAD_AT_START.exec(text);
  if (!match) return undefined;
  const rest = text.slice(match[0].length).trim();
  // "A1 PARADE", "B2 AVENUE": one word after the number that is a street type.
  if (/^(parade|avenue|road|street|lane|close|way|drive|court|place|terrace|walk)$/i.test(rest)) return undefined;
  const letter = match[1].toUpperCase();
  const motorwaySuffix = match[3] ? '(M)' : '';
  const road = `${letter}${match[2]}${motorwaySuffix}`;
  const roadType = letter === 'M' || motorwaySuffix ? 'M' : /** @type {'A' | 'B'} */ (letter);
  return { road, roadType };
}

/**
 * @param {string} raw
 * @param {Set<string>} smallWords
 * @param {boolean} isStreet
 */
function recase(raw, smallWords, isStreet) {
  const text = clean(raw) ?? '';
  let first = true;
  return text
    .split(' ')
    .map((word) => {
      const out = word
        .split('-')
        .map((part) => {
          const cased = recasePart(part, smallWords, isStreet, first);
          first = false;
          return cased;
        })
        .join('-');
      return out;
    })
    .join(' ');
}

/**
 * @param {string} part  one word, or one piece of a hyphenated word
 * @param {Set<string>} smallWords
 * @param {boolean} isStreet
 * @param {boolean} isFirst
 */
function recasePart(part, smallWords, isStreet, isFirst) {
  if (part === '') return part;
  // "(B1234)", "A130/A1114": punctuation around or between words is kept, each word is cased.
  return part.replace(/[^\s()/,.;:]+/g, (word, offset) => {
    const lower = word.toLowerCase();
    if (isStreet && (ROAD_TOKEN.test(word) || /^J\d+[A-Z]?$/i.test(word) || STREET_CAPITALS.has(word.toUpperCase()))) return word.toUpperCase();
    if (/\d/.test(word)) return isStreet ? word.toUpperCase() : capitalise(lower);
    if (!(isFirst && offset === 0) && smallWords.has(lower)) return lower;
    return capitalise(lower);
  });
}

/** @param {string} word @param {boolean} isFirst */
function orgWord(word, isFirst) {
  return word.replace(/[^\s()/,.;:&-]+/g, (token) => {
    const lower = token.toLowerCase();
    const spelling = ORG_SPELLING.get(lower);
    if (spelling) return spelling;
    if (/\d/.test(token)) return token.toUpperCase();
    if (!isFirst && SMALL_WORDS.has(lower)) return lower;
    return capitalise(lower);
  });
}

/**
 * "king's" → "King's", "o'connor" → "O'Connor".
 * @param {string} lower
 */
function capitalise(lower) {
  const cased = lower.charAt(0).toUpperCase() + lower.slice(1);
  // A single letter before the apostrophe is a prefix (O', D'): the name after it gets a capital.
  return cased.replace(/^([A-Z])'([a-z])(?=[a-z])/, (_, a, b) => `${a}'${b.toUpperCase()}`);
}
