/** The free text of a publisher cut into sentences, for the rules that read it. */

/** "t.h.v.", "i.v.m.", "ca.", "nr.", "huisnr.", "Burg." at the end of a piece: not the end of a sentence. */
const ABBREVIATION_END_RE = /(?:^|\s)(?:[a-z]\.(?:[a-z]+\.)+|[a-z]{1,3}\.|huisnr\.|(?:Burg|Dr|Gen|Kon|Mgr|Min|Mr|Past|Pr|Pres|Prof|St)\.)$/;
/** A line that the sender broke off by hand: it is long, has no end mark, and the next one goes on in lower case. */
const WRAPPED_RE = /(?<=[^\n]{50}[^\n.!?:;])\n(?=[\p{Ll}\d])/gu;

/**
 * Sentences of publisher text, without the closing full stop. A full stop only ends a sentence
 * before a capital, and not after an abbreviation: "i.v.m. de bouw" and "De rijstrook t.h.v.
 * Vianen is afgesloten" stay in one piece.
 * @param {string} text
 * @returns {string[]}
 */
export function sentencesOf(text) {
  /** @type {string[]} */
  const out = [];
  for (const line of text.split(/\n|\s\|\s/)) {
    let current = '';
    for (const piece of line.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý])/)) {
      if (current && ABBREVIATION_END_RE.test(current)) {
        current = `${current} ${piece}`;
      } else {
        pushSentence(out, current);
        current = piece;
      }
    }
    pushSentence(out, current);
  }
  return out;
}

/** The same text with the lines that were broken off by hand in one piece again. @param {string} text */
export const unwrapped = (text) => text.replace(WRAPPED_RE, ' ');

/** @param {string[]} out @param {string} s */
function pushSentence(out, s) {
  const t = s.trim().replace(/[.!?]+$/, '');
  if (t) out.push(t);
}
