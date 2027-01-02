/**
 * One sentence of a publisher as a reader gets to see it: without what Melvin puts before it, with the
 * sentence next to it when it cannot be understood alone, and no longer than four lines on a phone.
 */
import { sentencesOf } from './sentences.js';

const QUOTE_MAX = 140;
const TWO_SENTENCES_MAX = 160;
/** Too few words to go by: "Afsluiting", "De toerit is afgesloten". */
const FEW_WORDS = 30;

/** "- ", "Let op: ", "Extra info: ", "Beperking 1: ", "Verkeersbelemmering: Algemeen - ". */
const MARK_RE = /^(?:(?:[-–•*]|let\s+op\s*[!:]+|extra\s+info\s*:|beperking\s+\d+\s*:?|verkeersbelemmering\s*:\s*[\p{L} ]+?\s-)\s*)+/iu;
/** "Kabels / Leidingen, , Afsluiting Molenweg": the kind of work and its object, out of two lists. */
const KIND_OF_WORK_RE = /^(?:kabels\s*\/\s*leidingen|herinrichting\s*\/\s*onderhoud\s+van|aanleg\s+van|bouw\s*\/\s*takel|overig|\p{L}+werkzaamheden)\s*,\s*(?:[^,]*,\s*(?=\S))?/iu;
const THESE_HOURS_RE = /^buiten\s+deze\b/iu;
const CLOCK_RE = /\d\s*(?:uur|u|h)(?!\p{L})|\d[.:]\d{2}/iu;

/** @param {string} sentence */
function bare(sentence) {
  const s = sentence.replace(MARK_RE, '').replace(KIND_OF_WORK_RE, '').replace(/\s+/g, ' ').replace(/[\s,;:]+$/, '').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Cut at a word, so that what the sentence is quoted for stays in.
 * @param {string} s @param {RegExp[]} about   the first that fits is what it is quoted for
 */
function fitted(s, about) {
  const m = about.map((re) => re.exec(s)).find((found) => found !== null);
  const needed = m ? m.index + m[0].length : 0;
  const to = Math.min(s.length, Math.max(QUOTE_MAX, needed));
  const from = Math.max(0, to - QUOTE_MAX);
  const part = from > 0 ? s.slice(from, to).replace(/^\S*\s+/, '') : s.slice(0, to);
  const isInWord = to < s.length && to > needed;
  const words = (isInWord ? part.replace(/\s\S*$/, '') : part).replace(/[\s,;:(–-]+$/, '');
  return `${from > 0 ? '…' : ''}${words}${to < s.length ? '…' : ''}`;
}

/**
 * @param {string} text       what the sentence was found in
 * @param {string} sentence   one of `sentencesOf(text)`
 * @param {RegExp[]} about    what it is quoted for
 */
export function quoteOf(text, sentence, about) {
  const own = bare(sentence);
  const all = sentencesOf(text);
  const before = THESE_HOURS_RE.test(own) ? all[all.indexOf(sentence) - 1] : undefined;
  if (before && CLOCK_RE.test(before)) {
    const both = `${bare(before)}. ${own}`;
    return both.length <= TWO_SENTENCES_MAX ? both : fitted(bare(before), [CLOCK_RE]);
  }
  if (own.length < FEW_WORDS) {
    const line = sentencesOf(text.split('\n').find((l) => l.includes(sentence)) ?? '');
    const after = line[line.indexOf(sentence) + 1];
    const both = `${own}. ${after}`;
    if (after && both.length <= TWO_SENTENCES_MAX) return both;
  }
  return fitted(own, about);
}
