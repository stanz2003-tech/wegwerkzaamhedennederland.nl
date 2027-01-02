/**
 * Consistency check: does what the site says agree with what the publisher wrote?
 *
 * The verdict (src/impact.js) is read from the DATEX measure records. The same situation also
 * carries the publisher's own words: Melvin's "gevolg voor het verkeer" drop-down ("Weg dicht in
 * beide richtingen") and free text ("Langdurige afsluiting fietspad Merwedebrug westzijde"). When
 * the two disagree, a visitor sees "Weg dicht" over a text about a cycle path and stops trusting
 * the site. This module compares them after the verdict is final (after roll-up and de-duplication)
 * and never changes a verdict: impact.js already reads the label and "is afgesloten" where that
 * can only make the verdict heavier, and reading the text the other way was tried and removed
 * (impact.js, 2026-09-21) because it told drivers they could pass closed streets.
 *
 * Checks in VISIBLE_CHECKS go to the item's detail as `chk` and the site explains them; the
 * others only reach the run report (`qa` in meta.json) so their counts can be watched.
 *
 * | Code              | Shown | When                                                                          |
 * |-------------------|-------|-------------------------------------------------------------------------------|
 * | `correctie`       | yes   | a hand correction (src/corrections.js) was applied; `q` = its reason          |
 * | `langs-werk`      | yes   | the records shut the main carriageway for weeks, but traffic is led past it     |
 * |                   |       | (long-closures.js); `q` = the project's own words, when they say so            |
 * | `langs-werk-project` | yes | the same, for the project such a measure belongs to (rollup.js)                |
 * | `gevolg-dicht`    | yes   | the verdict comes from Melvin's label, not from a closure record               |
 * | `gevolg-auto`     | yes   | the label made a closure count for cars that its own vehicle list left out;    |
 * |                   |       | `v` = that list (impact.js `listLeavesOutCars`)                                 |
 * | `gevolg-periode`  | yes   | the label made the umbrella after a single working period read as the closure  |
 * |                   |       | (timeline.js `fillUmbrella`)                                                   |
 * | `jaarmelding`     | yes   | the label says "weg dicht" over a whole calendar year: `onbekend`, not a       |
 * |                   |       | closure (item.js `isYearNotice`)                                               |
 * | `tekst-dicht`     | yes   | the verdict comes from a sentence like "De A15 is afgesloten" plus a detour     |
 * | `tekst-beide`     | yes   | a carriageway in the records, "in beide richtingen" in the label or the text    |
 * | `paar-beide`      | yes   | both directions are published as separate situations for the same times;       |
 * |                   |       | `q` = the id of the other one (both-ways.js)                                   |
 * | `tekst-fietspad`  | yes   | closed for cars, while the text only names a cycle/foot path as closed          |
 * | `tekst-sluit`     | yes   | their own words shut the street and no record does: the verdict is `onbekend`   |
 * |                   |       | (this one and the next four: own-words.js)                                      |
 * | `tekst-groep`     | yes   | their own words shut the road for one kind of traffic, and no record does       |
 * | `tekst-soms`      | yes   | closed, while the words say at what hours, or for some minutes at a time        |
 * | `tekst-deel`      | yes   | closed, while the words only shut a parallel road or a ramp                     |
 * | `tekst-langs`     | yes   | closed, while the words say that traffic gets past                              |
 * | `gevolg-geen`     | yes   | closed, while the label says "Geen gevolgen voor verkeer"                       |
 * | `gevolg-langzaam` | yes   | closed for cars, while the label says "Beperking voor langzaam verkeer"         |
 * | `gevolg-fiets`    | no    | the label says "weg dicht", the closure record only lists bicycles or mopeds    |
 * | `hinderklasse`    | no    | closed, while the hindrance class is D/E ("weinig/nauwelijks hinder")           |
 * | `snelheid`        | no    | the text names a speed limit the records do not publish (or another one)        |
 */

import { withoutContactDetails } from './contact.js';
import { bothWaysClosedSentence, closureSentence } from './impact.js';
import { sentencesOf } from './sentences.js';

/** @typedef {'correctie'|'langs-werk'|'langs-werk-project'|'gevolg-dicht'|'gevolg-auto'|'gevolg-periode'|'jaarmelding'|'tekst-dicht'|'tekst-beide'|'paar-beide'|'tekst-fietspad'|`tekst-${import('./own-words.js').WordsKind}`|'gevolg-geen'|'gevolg-langzaam'|'gevolg-fiets'|'hinderklasse'|'snelheid'} CheckCode */
/** @typedef {{ c: CheckCode, q?: string, v?: string[] }} Check */
/** @typedef {{ key: string, text: string }} Gevolg */

/**
 * @typedef {object} CheckInput
 * @property {string} imp                       final verdict of the item
 * @property {string[]=} veh
 * @property {'gevolg'|'tekst'|'beide'|'jaar'=} by     what impactOf() read the verdict from, when not a record
 * @property {string=} pair                      id of the situation that closes the other direction (both-ways.js)
 * @property {string=} quote                     the words `by: 'beide'` rests on, when they are not a sentence of the texts (dedup.js)
 * @property {string=} road                      the item's road number, to find the detour sentence a `tekst` verdict rests on
 * @property {string[]=} overruled              the closure's vehicle list the label overruled (impactOf())
 * @property {boolean=} periode                  the label filled an umbrella period (buildTimeline())
 * @property {Gevolg=} gevolg
 * @property {(string | undefined)[]} texts     the publisher's comments, description, cause
 * @property {import('./own-words.js').OwnWords=} words   the sentence that says more than the data
 * @property {string=} hind
 * @property {number=} spd
 */

/** @type {ReadonlySet<CheckCode>} */
export const VISIBLE_CHECKS = new Set(['correctie', 'langs-werk', 'langs-werk-project', 'gevolg-dicht', 'gevolg-auto', 'gevolg-periode', 'jaarmelding', 'tekst-dicht', 'tekst-beide', 'paar-beide', 'tekst-fietspad', 'tekst-sluit', 'tekst-groep', 'tekst-soms', 'tekst-deel', 'tekst-langs', 'gevolg-geen', 'gevolg-langzaam']);

/** Melvin's six "gevolg voor het verkeer" labels, heaviest first (title.js demotes the same six). */
const GEVOLG_LABELS = [
  'weg dicht in beide richtingen',
  'weg dicht in een richting',
  'verminderd aantal rijstroken beschikbaar',
  'snelheidsbeperking',
  'beperking voor langzaam verkeer',
  'geen gevolgen voor verkeer',
];
const CLOSED = new Set(['dicht', 'rijbaan']);
/** The kinds of own-words.js that stand over a closure; the others over a road that reads as passable. */
const ABOUT_CLOSURE = new Set(['soms', 'deel', 'langs']);
const LABEL_CLOSED = new Set(['weg dicht in beide richtingen', 'weg dicht in een richting']);

/** A sentence that closes a cycle or foot path ("afsluiting fietspad …", "het voetpad is dicht"). */
const PATH = String.raw`(?:(?:brom)?fiets|voet|wandel|ruiter)(?:pad|paden|strook|stroken|tunnel|brug|gangersbrug)|trottoirs?|stoep`;
const CLOSING = String.raw`afsluiting|afgesloten|dicht|gesloten|gestremd|stremming`;
const PATH_CLOSED_RE = new RegExp(String.raw`\b(?:(?:${CLOSING})\b[^.\n|]{0,40}\b(?:${PATH})\b|(?:${PATH})\b[^.\n|]{0,40}\b(?:${CLOSING}))\b`, 'i');
/** Anything that says the road itself is (also) shut: then the path is a detail, not the subject. */
const ROAD_CLOSED_RE =
  /\b(?:weg\s*dicht|wegafsluiting|afsluiting\s+van\s+de\s+(?:weg|straat|rijbaan)|(?:weg|straat|rijbaan)\s+en\s+(?:het\s+)?(?:fiets|voet)pad|rijbaan|rijbanen|rijweg|wegvak|autoverkeer|gemotoriseerd\w*|al het verkeer|alle verkeer|doorgaand verkeer|bestemmingsverkeer|(?:straat|weg|kruising|brug)\s+(?:is\s+|wordt\s+)?(?:afgesloten|dicht))\b/i;
/** "Afsluiting fietspad komt te vervallen", "geen afsluiting van het fietspad": not a closure. */
const NEGATED_RE = /\b(?:vervalt|vervallen|niet|geen|opgeheven)\b/i;
const SPEED_RE = /\b(\d{2,3})\s*km\s*\/?\s*u(?:ur)?\b/gi;

const CLOSING_LABEL = String.raw`(weg\s+dicht\s+in\s+(?:beide\s+richtingen|een\s+richting))`;
/**
 * A closing label at the very end of a line, behind the publisher's own text or a list marker ("Centrum-Zuid
 * (133511),Weg dicht in beide richtingen"), or in front of that text with a comma behind it. Eight closed
 * streets of September 2026 read as passable. Never in the middle: the text around it may take it back. And
 * only the two labels that close the road: "snelheidsbeperking" ends many an ordinary sentence.
 */
const CLOSING_LABEL_IN_LINE_RE = new RegExp(String.raw`(?:^\s*[-*•]|,)\s*${CLOSING_LABEL}[\s.!]*$|^\s*${CLOSING_LABEL}\s*,`, 'i');

/**
 * Melvin's label among the comments: a line that is exactly one of the six labels, or that ends or
 * begins with one of the two that close the road.
 * @param {(string | undefined)[]} texts
 * @returns {Gevolg | undefined}
 */
export function gevolgOf(texts) {
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const text of texts) {
    for (const line of (text ?? '').split('\n')) {
      const closing = CLOSING_LABEL_IN_LINE_RE.exec(line);
      const label = (closing?.[1] ?? closing?.[2] ?? line).trim().replace(/[.!]+$/, '');
      const key = label.replace(/\s+/g, ' ').trim().toLowerCase();
      if (GEVOLG_LABELS.includes(key) && !found.has(key)) found.set(key, label);
    }
  }
  const key = GEVOLG_LABELS.find((k) => found.has(k));
  return key ? { key, text: /** @type {string} */ (found.get(key)) } : undefined;
}

/**
 * @param {CheckInput} input
 * @returns {Check[]}
 */
export function checkItem(input) {
  const { imp, veh, by, gevolg, hind, spd, overruled, periode, pair, quote, road, words } = input;
  const text = input.texts.filter(Boolean).join('\n');
  const closed = CLOSED.has(imp);
  const forCars = !veh || veh.includes('car');
  /** @type {Check[]} */
  const out = [];

  if (closed && by === 'gevolg' && gevolg && !overruled) out.push({ c: 'gevolg-dicht', q: gevolg.text });
  if (closed && forCars && overruled && gevolg) out.push({ c: 'gevolg-auto', q: gevolg.text, v: overruled });
  if (closed && periode && gevolg) out.push({ c: 'gevolg-periode', q: gevolg.text });
  if (imp === 'onbekend' && by === 'jaar' && gevolg) out.push({ c: 'jaarmelding', q: gevolg.text });
  // Closed both ways because a sentence says so: quote that sentence, not the first one about a closure.
  if (closed && by === 'tekst') {
    const sentence = (imp === 'dicht' ? bothWaysClosedSentence(text) : undefined) ?? closureSentence(text, road);
    out.push({ c: 'tekst-dicht', q: sentence });
  }
  if (imp === 'dicht' && by === 'beide' && !overruled) out.push({ c: 'tekst-beide', q: quote ?? bothWaysClosedSentence(text) ?? gevolg?.text });
  if (imp === 'dicht' && pair) out.push({ c: 'paar-beide', q: pair });
  if (closed && forCars && !by && !LABEL_CLOSED.has(gevolg?.key ?? '') && !ROAD_CLOSED_RE.test(text)) {
    const sentence = pathSentence(text);
    if (sentence) out.push({ c: 'tekst-fietspad', q: sentence });
  }
  // The verdict may have been raised since; and "Fietspad/parallelweg afgesloten" is quoted once.
  if (words && ABOUT_CLOSURE.has(words.kind) === closed && !(words.kind === 'deel' && out.some(({ c }) => c === 'tekst-fietspad'))) {
    out.push({ c: `tekst-${words.kind}`, q: words.q });
  }
  if (closed && gevolg?.key === 'geen gevolgen voor verkeer') out.push({ c: 'gevolg-geen', q: gevolg.text });
  if (closed && forCars && gevolg?.key === 'beperking voor langzaam verkeer') out.push({ c: 'gevolg-langzaam', q: gevolg.text });

  if (closed && veh && !veh.includes('car') && LABEL_CLOSED.has(gevolg?.key ?? '')) out.push({ c: 'gevolg-fiets', q: gevolg?.text });
  if (imp === 'dicht' && (hind === 'D' || hind === 'E')) out.push({ c: 'hinderklasse', q: hind });
  const speeds = [...new Set([...text.matchAll(SPEED_RE)].map((m) => Number(m[1])))];
  if (speeds.length === 1 && speeds[0] !== spd) out.push({ c: 'snelheid', q: `${speeds[0]} km/u` });
  return out;
}

/** @param {string} text */
function pathSentence(text) {
  return sentencesOf(text).find((s) => PATH_CLOSED_RE.test(s) && !NEGATED_RE.test(s))?.replace(/[\s,;:]+$/, '');
}

/** The quote as a page may show it: a sentence that is about a person is no quote. */
/** @param {Check} check @returns {Check} */
function publicCheck(check) {
  // Our own words, and the id of a melding.
  if (check.c === 'correctie' || check.c === 'paar-beide') return check;
  const shown = withoutContactDetails(check.q);
  const { q, ...rest } = check;
  return shown === undefined ? rest : { ...check, q: shown };
}

/**
 * Run the checks over the final items: visible checks become `detail.chk`, every check is counted.
 * Reads the working copy `item.qa` that finalizeItem() leaves behind, and drops it.
 * @param {import('./item.js').Item[]} items
 * @returns {{ counts: Partial<Record<CheckCode, number>>, ids: Partial<Record<CheckCode, string[]>> }}
 */
export function annotateConsistency(items) {
  /** @type {Partial<Record<CheckCode, number>>} */
  const counts = {};
  /** @type {Partial<Record<CheckCode, string[]>>} */
  const ids = {};
  for (const item of items) {
    const qa = /** @type {{ texts: (string|undefined)[], gevolg?: Gevolg, by?: 'gevolg'|'tekst'|'beide'|'jaar', imp?: string, overruled?: string[], periode?: boolean, pair?: string, quote?: string, ledPast?: { q?: string }, ledPastRelative?: true, words?: import('./own-words.js').OwnWords } | undefined} */ (item.qa);
    if (!qa) continue;
    const p = item.props;
    const isClosed = CLOSED.has(/** @type {string} */ (p.imp));
    // "The road is not closed", while the publisher's words still shut it: the stricter reading, without that note.
    const isUndone = item.opened && isClosed;
    const checks = item.correction && !isUndone ? [{ c: /** @type {CheckCode} */ ('correctie'), q: item.correction }] : [];
    if (qa.ledPast && !isClosed) checks.push({ c: 'langs-werk', ...qa.ledPast });
    if (qa.ledPastRelative && !isClosed) checks.push({ c: 'langs-werk-project' });
    checks.push(...checkItem({
      imp: /** @type {string} */ (p.imp),
      veh: /** @type {string[] | undefined} */ (p.veh),
      hind: /** @type {string | undefined} */ (p.hind),
      spd: /** @type {number | undefined} */ (p.spd),
      // Raised later by a related situation's closure record: no longer read from the words.
      by: qa.imp === p.imp ? qa.by : undefined,
      gevolg: qa.gevolg,
      texts: qa.texts,
      overruled: qa.overruled,
      periode: qa.periode,
      pair: qa.pair,
      quote: qa.quote,
      words: qa.words,
      road: /** @type {string | undefined} */ (p.road),
    }));
    for (const { c } of checks) {
      counts[c] = (counts[c] ?? 0) + 1;
      (ids[c] ??= []).push(item.id);
    }
    const visible = checks.filter((x) => VISIBLE_CHECKS.has(x.c)).map(publicCheck);
    if (visible.length > 0) item.detail.chk = visible;
    delete item.qa;
  }
  return { counts, ids };
}
