/**
 * Finds Dutch text that survived the translation of this site from its Dutch original
 * (wegwerkzaamhedennederland.nl). Used by test/no-dutch.test.mjs.
 *
 * Two kinds of input:
 *   - source code (.ts / .mjs): only string and template literals are checked, comments are not.
 *     A literal is flagged when it reads as Dutch prose (see `dutchWordsIn`).
 *   - markup and prose (.html / .md / .json / .webmanifest): the whole text is checked.
 *
 * The data contract keeps a handful of Dutch code words ('dicht', 'werk', 'gemeente' …, see
 * docs/england/spec.md "Data contract"). They are never shown to a visitor, so a literal that is
 * exactly one such code is allowed; the same word inside a sentence is not.
 */

/**
 * Words that mark a string as Dutch and do not occur in English prose. Deliberately without
 * 'van', 'met', 'tot', 'door', 'over', 'of', 'in', 'en', 'is', 'was', 'we': those are English
 * words too, and the sentences they occur in always carry one of the words below as well.
 */
export const DUTCH_WORDS = new Set([
  // function words
  'het', 'een', 'voor', 'niet', 'naar', 'ook', 'zijn', 'wordt', 'worden', 'deze', 'bij', 'nog', 'geen', 'alleen',
  'maar', 'dit', 'waar', 'hoe', 'kun', 'kunt', 'heeft', 'hebben', 'wij', 'hier', 'daar', 'uit', 'aan', 'zonder',
  'tussen', 'vanaf', 'je', 'jouw', 'jij', 'ons', 'onze', 'dan', 'als', 'omdat', 'zodat', 'wel', 'meer', 'alle',
  'elke', 'iets', 'niets', 'wie', 'welke', 'toch', 'altijd', 'nooit', 'soms', 'vaak', 'weer', 'eerst', 'daarna',
  'mogelijk', 'onbekend', 'bekend', 'nieuwe', 'andere', 'hele', 'zelf', 'onder', 'boven', 'tijdens', 'wegens',
  'vanwege', 'volgens', 'ongeveer', 'minder', 'beide',
  // the site's own vocabulary
  'weg', 'wegen', 'snelweg', 'snelwegen', 'straat', 'straten', 'dicht', 'afgesloten', 'gesloten', 'afsluiting',
  'afsluitingen', 'werkzaamheden', 'wegwerkzaamheden', 'wegwerk', 'melding', 'meldingen', 'gemeente', 'gemeenten',
  'woonplaats', 'woonplaatsen', 'plaats', 'plaatsen', 'provincie', 'provincies', 'brug', 'bruggen', 'vandaag',
  'morgen', 'vannacht', 'vanavond', 'gisteren', 'omleiding', 'omleidingen', 'omrijden', 'rijbaan', 'rijstrook',
  'rijstroken', 'rijrichting', 'richting', 'hinder', 'vertraging', 'verkeer', 'vrachtverkeer', 'fietsers', 'fiets',
  'auto', 'kaart', 'zoek', 'zoeken', 'bekijk', 'uitleg', 'veelgestelde', 'vragen', 'wijzigingen', 'bewaar',
  'sluiten', 'terug', 'volgende', 'vorige', 'laden', 'geladen', 'gegevens', 'actueel', 'actuele', 'gepland',
  'geplande', 'doorrijden', 'erdoor', 'wegbeheerder', 'wegbeheerders', 'uur', 'dag', 'dagen', 'weken', 'maand',
  'maanden', 'ma', 'di', 'wo', 'za', 'zo', 'jan', 'mrt', 'mei', 'okt', 'dichtbij', 'buurt', 'nederland',
  'nederlandse', 'kies', 'toon', 'verberg', 'open', 'openingen', 'brugopeningen', 'pagina', "pagina's", 'bijgewerkt',
  'onduidelijk', 'tot', 'stand', 'einde', 'begin', 'duur', 'nacht', 'avond', 'ochtend', 'middag',
  // found on 14 December 2026 by comparing with every word of the Dutch site
  'sorteren', 'sorteer', 'ontbreekt', 'ontbreken', 'weergeven', 'instellingen', 'legenda', 'kopieer', 'gekopieerd',
  'opslaan', 'verwijder', 'verwijderen', 'mislukt', 'probeer', 'opnieuw', 'lijst', 'alles', 'dichtstbijzijnde',
]);

/**
 * English words that happen to be in `DUTCH_WORDS` and are fine on their own in an English string:
 * they only count as Dutch next to a second Dutch word.
 */
const ALSO_ENGLISH = new Set([
  'open', 'auto', 'dan', 'wel', 'meer', 'alle', 'beide', 'ma', 'di', 'wo', 'za', 'zo', 'jan', 'mei', 'weer', 'toon',
  'stand', 'begin', 'dag', 'tot', 'ons', 'als', 'uit', 'aan', 'hier', 'daar', 'hoe', 'dit', 'wie', 'onder', 'boven',
  'weken', 'middag', 'duur', 'einde', 'file',
]);

/**
 * Contract code words and identifiers that stay Dutch on purpose (docs/england/spec.md). A string
 * literal that is exactly one of these is allowed.
 */
export const CONTRACT_CODES = new Set([
  'dicht', 'rijbaan', 'hinder', 'geen', 'onbekend', 'nvt',
  'werk', 'afsluiting', 'file', 'incident', 'brug', 'evenement', 'overig',
  'gemeente', 'woonplaats', 'prov', 'lokaal',
]);

/**
 * A data file path the pipeline writes (england/pipeline/src/output.js), such as
 * "werk-actueel.geojson" or `gemeenten/${slug}.json`: a visitor never reads it. Placeholders of a
 * template literal come through as spaces.
 */
const DATA_PATH = /^[a-z0-9-]+(?:\/ *[a-z0-9-]*)* *\.(?:geo)?json$/i;

const WORD = /[a-zà-ÿ]+(?:'[a-z]+)?/gi;

/**
 * The Dutch words in `text`, in order. Empty when the text does not read as Dutch: one word that
 * is also an English word, or one contract code standing alone, is not enough.
 * @param {string} text
 * @returns {string[]}
 */
export function dutchWordsIn(text) {
  const words = (text.match(WORD) ?? []).map((w) => w.toLowerCase());
  const hits = words.filter((w) => DUTCH_WORDS.has(w));
  if (hits.length === 0) return [];
  const strong = hits.filter((w) => !ALSO_ENGLISH.has(w));
  if (strong.length === 0) return hits.length >= 2 && new Set(hits).size >= 2 ? hits : [];
  return hits;
}

/**
 * String and template literals of a JavaScript/TypeScript source, without comments. A small
 * hand-written scanner: good enough to tell code, comments, strings and regular expressions apart
 * in this code base (no JSX).
 * @param {string} source
 * @returns {{ text: string, line: number }[]}
 */
export function stringLiterals(source) {
  const out = [];
  let i = 0;
  let line = 1;
  /** Last significant character before position i, for the regex-or-division decision. */
  let prev = '';
  const n = source.length;
  const REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '\n']);
  while (i < n) {
    const c = source[i];
    const d = source[i + 1];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && d === '/') { while (i < n && source[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) { if (source[i] === '\n') line++; i++; }
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const start = line;
      let j = i + 1;
      let text = '';
      while (j < n && source[j] !== c && source[j] !== '\n') {
        if (source[j] === '\\') { text += source[j + 1] ?? ''; j += 2; continue; }
        text += source[j++];
      }
      out.push({ text, line: start });
      i = j + 1;
      prev = c;
      continue;
    }
    if (c === '`') {
      const start = line;
      let j = i + 1;
      let text = '';
      let depth = 0;
      while (j < n && (source[j] !== '`' || depth > 0)) {
        if (source[j] === '\\') { text += source[j + 1] ?? ''; j += 2; continue; }
        if (source[j] === '$' && source[j + 1] === '{') { depth++; text += ' '; j += 2; continue; }
        if (source[j] === '}' && depth > 0) { depth--; text += ' '; j++; continue; }
        if (source[j] === '\n') line++;
        // Inside ${…} only nested string literals matter; they are short and rare, so the
        // expression text is skipped rather than parsed.
        if (depth === 0) text += source[j];
        j++;
      }
      out.push({ text, line: start });
      i = j + 1;
      prev = '`';
      continue;
    }
    if (c === '/' && REGEX_AFTER.has(prev)) {
      let j = i + 1;
      let inClass = false;
      while (j < n && source[j] !== '\n' && (source[j] !== '/' || inClass)) {
        if (source[j] === '\\') { j += 2; continue; }
        if (source[j] === '[') inClass = true;
        else if (source[j] === ']') inClass = false;
        j++;
      }
      i = j + 1;
      prev = '/';
      continue;
    }
    if (!/\s/.test(c)) prev = /[A-Za-z0-9_$)\]]/.test(c) ? 'x' : c;
    i++;
  }
  return out;
}

/**
 * Dutch findings in one file's content.
 * @param {string} file     path, decides how the content is read
 * @param {string} content
 * @returns {{ line: number, text: string, words: string[] }[]}
 */
export function scanFile(file, content) {
  const findings = [];
  if (/\.(ts|mjs|js)$/.test(file)) {
    for (const lit of stringLiterals(content)) {
      const trimmed = lit.text.trim();
      if (trimmed === '' || CONTRACT_CODES.has(trimmed) || DATA_PATH.test(trimmed)) continue;
      const words = dutchWordsIn(trimmed);
      if (words.length > 0) findings.push({ line: lit.line, text: trimmed.slice(0, 100), words });
    }
    return findings;
  }
  const lines = content.split('\n');
  lines.forEach((raw, idx) => {
    // Script and style blocks of a template are code, not text; a `<script src>` tag has no body.
    const text = raw.replace(/<!--.*?-->/g, ' ');
    const words = dutchWordsIn(text);
    if (words.length > 0) findings.push({ line: idx + 1, text: text.trim().slice(0, 100), words });
  });
  return findings;
}
