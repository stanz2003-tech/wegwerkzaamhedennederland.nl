/**
 * Removes the people from a free-text description: the civil servant an applicant spoke to
 * ("besproken met <name>"), the person addressed ("t.a.v. <name>") and the applicant's own
 * signature. Nobody asked them whether their name may be on a website, and it tells a driver
 * nothing. Only the part between commas that holds the name goes; the rest stays as it was typed.
 *
 * Streets, schools and firms are named after people too, so a name only counts when the words
 * around it say so (see namesPerson) or when it is a common first name with a surname that is not
 * a street. An uncommon name without such words can slip through.
 */

/** Common first names in Flanders; left out: names that are also a word or a place (An, Dries, Brecht). */
export const FIRST_NAMES = new Set(
  `Ahmed Alain Alex Ali Andreas Andy Anja Anke Ann Anne Annelies Annemie Annick Anouk Arne Ayse Bart Bavo Benjamin Benny
  Benoit Bernard Björn Bjorn Bram Brent Brigitte Britt Bruno Carine Carl Carlo Caroline Cedric Cédric Céline
  Charlotte Chris Christel Christian Christine Christof Christophe Cindy Claudia Conny Daisy Daniel Daniël Danny Dave David
  Davy Debby Diederik Didier Dieter Dimitri Dirk Dominique Dorien Eddy Elien Elke Ellen Els Emma Eric Erik Erika Erwin
  Eva Evelien Evelyne Evy Fatima Fatma Femke Filip Frank Franky Freddy Frederik Freek Geert Gerd Gert Gilles Glenn Greet
  Griet Gunter Gunther Günther Hannah Hanne Hannes Hans Hassan Heidi Hilde Ibrahim Ilse Inge Ingrid Isabel Isabelle
  Ivan Izaak Jan Jasper Jef Jelle Jens Jeroen Jessica Jill Jimmy Joachim Joeri Johan Joke Jolien Jonas Jonathan Joost Joris
  Julie Jurgen Jürgen Kaat Karen Karin Karolien Kathleen Kathy Katleen Katrien Katrijn Kelly Kenneth Kenny Kevin Kim Klaas
  Koen Koenraad Kris Kristel Kristien Kristof Kurt Lander Lars Laura Laurens Leen Lennert Lien Lies Liesbet Liesbeth Lieselot
  Lieve Lieven Linda Lisa Lore Lotte Luc Lukas Lynn Maarten Marc Marijke Marjan Mark Marleen Martijn Martine Mathias
  Mathieu Matthias Mehmet Michael Michaël Michel Michiel Mieke Miet Mike Mohamed Mohammed Murat Mustafa Myriam Nancy Natalie
  Nathalie Nele Nick Nicky Nicolas Nico Niels Nina Olivier Pascal Pascale Patricia Patrick Patrik Peggy Peter Philip Philippe
  Piet Pieter Pieter-Jan Raf Ria Rita Robbe Robby Robin Roel Ronald Ronny Ruben Rudi Rudy Sabine Sabrina Sally Sander Sandra
  Sara Sarah Sebastiaan Senne Serge Siebe Sien Sigrid Silke Simon Sofie Sophie Stef Stefaan Stefan Stefanie Steve Steven Stijn
  Sven Sylvia Sylvie Tamara Tania Tanja Thierry Thomas Tibo Tijs Tim Tine Tinne Tobias Tom Toon Valentijn Valerie Vanessa Veronique
  Vicky Vincent Virginie Walter Warre Wendy Werner Wesley Wim Wout Wouter Yannick Yasemin Yasmine Yves`.split(/\s+/),
);
/** Hospitals, schools, a contractor and people of the past: never a contact. */
const KNOWN_NAMES = /^(?:Jan (?:Palfijn|Yperman|Portaels|Breydel|Borluut|[Dd]e Nul|[Vv]an Eyck)|Thomas (?:More|Edison)|Simon Stevin|Peter (?:Benoit|Paul Rubens)|Pieter (?:Bru?eg[eh]+el|Paul Rubens)|David Lloyd|Leen Bakker|Dirk (?:Martens|Bouts))\b/;

const WORD = String.raw`\p{Lu}[\p{L}'’-]*`;
const PARTICLE = String.raw`(?:van|de|der|den|ten|ter|vande|vanden|vander|van't|'t)`;
const INITIALS = String.raw`(?:\p{Lu}\.\s?){1,3}`;
/** One or more capitalised words, with "van de" and the like between them and initials in front. */
const RUN = String.raw`(?:${INITIALS})?${WORD}(?:\s+(?:${PARTICLE}\s+){0,3}${WORD}){0,4}`;
const RUNS = new RegExp(String.raw`(?<![\p{L}'’.-])${RUN}`, 'gu');
const RUN_HERE = new RegExp(RUN, 'uy');
const PARTICLE_ONLY = new RegExp(`^${PARTICLE}$`);
const WORD_ONLY = new RegExp(`^${WORD}[.,]?$`, 'u');

const STREET_ENDS = 'straat|straten|str|laan|lei|weg|wegel|plein|dreef|kaai|kade|baan|pad|dijk|markt|hof|vest|brug|park|wijk|square|plaats|gang|berg|burg|veld|velden|school|kerk|promenade|tunnel|poort|singel|ring|steeg|rei|dorp|bos|beek|zijde|site|zone';
/** The last part of a street, square, bridge or quarter. */
const STREET_WORD = new RegExp(`(?:${STREET_ENDS})$`, 'i');
/** "Ann Coppens laan": the street word typed apart. */
const STREET_AFTER = new RegExp(String.raw`^\s+(?:${STREET_ENDS})(?!\p{L})`, 'iu');
/** A word before the name that makes it the name of a building, a shop, a street or a town. */
const BUILDING_WORDS = new Set(['AZ', 'Apotheek', 'Bakkerij', 'Bistro', 'Brasserie', 'Brouwerij', 'Cafe', 'Café', 'Campus', 'Dokter', 'Dr', 'Frituur', 'Garage', 'Hof', 'Hoeve', 'Hotel', 'Kanunnik', 'Kapsalon', 'Kasteel', 'Koning', 'Koningin', 'Monseigneur', 'Park', 'Passage', 'Pastoor', 'Prins', 'Prinses', 'Residentie', 'Restaurant', 'School', 'Sint', 'Slagerij', 'St', 'Taverne', 'Villa', 'WZC', 'Zaal', 'Ziekenhuis']);
/** "Vanaf Jan", "Eind Jan": the month. */
const DATE_WORD = /^(?:begin|eind|half|in|medio|na|periode|start|tot|van|vanaf|voor|week)$/i;
/** "De Lijn", "Het Rijksarchief": an article in front, unlike the surname in "Jan De Smet". */
const ARTICLE = /^(?:De|Het|Den)$/;
/** Words that make a capitalised name an authority or a firm. */
const ORGANISATION_WORD = /^(?:Stad|Gemeente|Politie|Politiezone|PZ|Lokale|Dienst|Afdeling|Agentschap|Provincie|Regio|Brandweer|Hulpverleningszone|Vlaamse|Vlaanderen|Wegen|Verkeer|Mobiliteit|Openbare?|Technische|Groep|Stichting|Fonds|Rusthuis|Ziekenhuis|Infrabel|Tucrail|Fluvius|Eandis|Interza|Aquafin|Farys|Pidpa|Proximus|Telenet|Wyre|Elia|Fluxys|Watergroep|Bouwbedrijf|Aannemer|NMBS|AWV|OCMW|VMM|TMVW|BV|NV|BVBA|VOF|CV|CVBA|VZW)$/i;
const FIRM_AFTER = /^[\s,]*(?:bv|nv|bvba|vof|cv|cvba|comm\.?\s?v|en zo(?:on|nen)|& zo(?:on|nen))(?!\p{L})/iu;
const NUMBER_AFTER = /^\s*,?\s*\d/;

/** Right in front of the name. */
const TITLE = /(?<![\p{L}'’-])(?:de\s+heer|heer|dhr\.?|mevrouw|mevr\.?|mvr\.?|mw\.?|meneer|(?:wijk)?agent|(?:wijk)?inspecteur|collega|ingenieur)\s+/giu;
const ADDRESSED = /(?<![\p{L}-])(?:t\.?\s?a\.?\s?v\.?|ter attentie van)\s*:?\s+/giu;
const WITH = /(?<!\p{L})met\s+/giu;
/** Somewhere in front of the name: somebody was spoken to or agreed, or can be reached. */
const AGREED = /(?<!\p{L})(?:besproken|bespreking|gesproken|gesprek|overlegd?|afgesproken|afspraak|afgestemd|overeenkomst|contact|mail(?:ing|s|verkeer)?|akkoord|goedkeuring|goedgekeurd|toestemming|bevestigd|bevestiging|doorgegeven|toegezegd|toegelicht|kort(?:ge)?sl(?:uiten|oten))(?!\p{L})/giu;
const CONTACT = /(?<!\p{L})(?:contact(?:persoon|eer)?|gsm|tel(?:efoon)?|bel(?:len)?|werfleider|toezichter|projectleider|aanspreekpunt)(?!\p{L})/giu;
/** What may stand between AGREED and the name: "… tijdens de rondgang met de politie en <name>". */
const LINK = /(?<!\p{L})(?:met|door|van|aan|en)\s+(?:\p{Ll}+\s+){0,3}$/u;
/** What may stand between CONTACT and the name: " voor de werken is <name>", ": <name>". */
const CONTACT_LINK = /^[\s:]+(?:\p{Ll}+[\s:]+){0,5}$/u;
const NEAR = 90;
const INFORMED_AFTER = /^\s+(?:is|zijn|werd|werden)\s[^.!?]{0,30}op de hoogte/i;

/** "groeten" is also a word in a sentence, so on its own it needs a line start or punctuation. */
const SIGN_OFF = /(?<!\p{L})(?:mvg|m\.v\.g\.?|(?:met\s+)?vriendelijke\s+groet(?:en|jes)?|groetjes|(?<=^|[.,;!?]\s*)groet(?:en)?)(?![\p{L}-])[\s,.!:–-]*/iu;
const SIGNATURE_LINES = 3;
const SIGNATURE_MAX = 60;
const JOB_WORD = /^(?:bestuurder|zaakvoerder|zaakvoerster|directeur|projectleider|werfleider|planner|administratie|medewerker|aannemer|afdeling|dienst|namens|en|&|-)$/i;
/** "Rioleringswerken" under a sign-off is the work, not a name. */
const WORK_WORD = /(?:werken|leiding|leidingen|aanleg|herstel|container|kraan|stelling)$/i;

/** Where a clause ends: a sentence end, a dash between spaces, or a full stop typed on the wrong side. */
const CLAUSE_END = /((?<=\p{L}{3}[.!?]|[)\d:][.!?])(?<!(?<!\p{L})(?:[Dd]hr|[Mm]e?vr|[Ii]ng)\.)\s+(?=\p{Lu})|\s+[-–]\s+|(?<=\s\.)(?=\p{Lu}))/u;
/** Not between brackets. */
const COMMA = /([,;]\s+)(?![^()]{0,120}\))/;
/**
 * A line that starts with who sent it in: "<surname> <first name>" on its own, or a name in front of
 * a file number ("<first name> - AB001234/26"). The first name may be typed with a small letter.
 */
const SENDER = new RegExp(String.raw`^(?:(${WORD})\s+)?(\p{L}+)(?:\s*$|\s*[-–:]\s*(?=(\p{Lu}{1,4}\d{3})))`, 'u');
/** First names that are also a word when they start with a small letter. */
const SMALL_LETTER_WORDS = new Set(['elke', 'jan', 'lieve', 'mark']);
const PARENTHESES = /\s*\(([^()]*)\)/g;

/** @param {string} run @returns {string[]} the capitalised words of a run, without "van de" */
const nameWords = (run) => run.split(/\s+/).filter((word) => !PARTICLE_ONLY.test(word));

/**
 * True when the capitalised words are a street, a building, an authority or a firm.
 * @param {string[]} words @param {string} after   the text behind them
 */
function isPlaceOrFirm(words, after) {
  return words.some((word) => STREET_WORD.test(word) || ORGANISATION_WORD.test(word)) || STREET_AFTER.test(after) || FIRM_AFTER.test(after) || NUMBER_AFTER.test(after);
}

/**
 * True when a run of capitalised words, in a place where a name is expected, is a person.
 * @param {string} run @param {string} after @param {number} minWords   for a name without a common first name
 */
function isPersonHere(run, after, minWords) {
  const words = nameWords(run);
  if (words.length < minWords && !words.slice(0, 2).some((word) => FIRST_NAMES.has(word))) return false;
  if (ARTICLE.test(words[0]) || BUILDING_WORDS.has(words[0]) || KNOWN_NAMES.test(run)) return false;
  return !isPlaceOrFirm(words, after);
}

/**
 * A common first name with a surname behind it, anywhere in the clause.
 * @param {string} clause
 */
function hasFullName(clause) {
  for (const match of clause.matchAll(RUNS)) {
    const words = match[0].split(/\s+/);
    const after = clause.slice(match.index + match[0].length);
    for (let i = 0; i < words.length - 1; i++) {
      if (!FIRST_NAMES.has(words[i]) || BUILDING_WORDS.has(words[i - 1])) continue;
      const rest = words.slice(i);
      if (!KNOWN_NAMES.test(rest.join(' ')) && !isPlaceOrFirm(rest.slice(1), after)) return true;
    }
  }
  return false;
}

/**
 * A name right behind the trigger.
 * @param {string} clause @param {RegExp} trigger   global @param {number} minWords
 */
function hasNameAfter(clause, trigger, minWords) {
  for (const match of clause.matchAll(trigger)) {
    RUN_HERE.lastIndex = match.index + match[0].length;
    const run = RUN_HERE.exec(clause);
    if (run && isPersonHere(run[0], clause.slice(RUN_HERE.lastIndex), minWords)) return true;
  }
  return false;
}

/**
 * A name a few words behind the trigger, when the words in between lead to it.
 * @param {string} clause @param {RegExp} trigger   global @param {RegExp} link
 */
function hasNameNear(clause, trigger, link) {
  const starts = [...clause.matchAll(trigger)].map((match) => match.index + match[0].length);
  if (starts.length === 0) return false;
  for (const run of clause.matchAll(RUNS)) {
    const linked = starts.some((start) => start <= run.index && run.index - start <= NEAR && link.test(clause.slice(start, run.index)));
    if (linked && isPersonHere(run[0], clause.slice(run.index + run[0].length), 2)) return true;
  }
  return false;
}

/**
 * "<name> is ervan op de hoogte"; "de bewoners zijn op de hoogte" is not about a person.
 * @param {string} clause
 */
function hasInformedPerson(clause) {
  return [...clause.matchAll(RUNS)].some((run) => {
    const after = clause.slice(run.index + run[0].length);
    return INFORMED_AFTER.test(after) && isPersonHere(run[0], after, 2);
  });
}

/**
 * "Peeters Jan": the whole clause is a surname and a common first name.
 * @param {string} clause
 */
function isReversedName(clause) {
  const words = clause.trim().split(/\s+/);
  return words.length === 2 && FIRST_NAMES.has(words[1]) && !DATE_WORD.test(words[0]) && WORD_ONLY.test(words[0]) && isPersonHere(clause.trim(), '', 2);
}

/**
 * The line without the sender in front (see SENDER).
 * @param {string} line
 */
function withoutSender(line) {
  const match = SENDER.exec(line);
  if (!match) return line;
  const [whole, surname, first, fileNumber] = match;
  if (SMALL_LETTER_WORDS.has(first) || !FIRST_NAMES.has(capitalised(first))) return line;
  // A first name on its own only counts in front of a file number: "Jan" can be the month.
  if (surname ? DATE_WORD.test(surname) || !isPersonHere(`${surname} ${capitalised(first)}`, '', 2) : !fileNumber) return line;
  return line.slice(whole.length);
}

/** @param {string} clause */
function namesPerson(clause) {
  return (
    hasFullName(clause) ||
    hasNameAfter(clause, TITLE, 1) ||
    hasNameAfter(clause, ADDRESSED, 1) ||
    hasNameAfter(clause, WITH, Infinity) ||
    hasNameNear(clause, AGREED, LINK) ||
    hasNameNear(clause, CONTACT, CONTACT_LINK) ||
    hasInformedPerson(clause) ||
    isReversedName(clause)
  );
}

/**
 * Nothing but capitalised words, at least `minWords`, that are not a place, a firm or the work.
 * @param {string} text @param {number} minWords
 */
function isBareName(text, minWords) {
  const words = text.trim().split(/\s+/);
  const own = words.filter((word) => !PARTICLE_ONLY.test(word) && !JOB_WORD.test(word));
  return own.length >= minWords && own.every((word) => WORD_ONLY.test(word) && !STREET_WORD.test(word) && !WORK_WORD.test(word));
}

/** @param {string} text */
const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * One sentence without the parts between commas that name a person; empty when nothing is left.
 * @param {string} clause
 */
function cleanClause(clause) {
  if (!namesPerson(clause)) return clause;
  const parts = clause.split(COMMA);
  let out = '';
  let dropped = false;
  let removed = 0;
  for (let i = 0; i < parts.length; i += 2) {
    // The next name in a list of names: "met Jan Peeters, <uncommon name> en Els Maes".
    dropped = namesPerson(parts[i]) || (dropped && isBareName(parts[i], 2));
    if (dropped) removed++;
    else out += out === '' ? (i === 0 ? parts[i] : capitalised(parts[i])) : parts[i - 1] + parts[i];
  }
  // The words that make it a name stand in another part than the name: then all of it goes.
  if (removed === 0 || namesPerson(out)) return '';
  const end = /[.!?]$/.exec(clause)?.[0] ?? '';
  return out === '' || /[.!?]$/.test(out) ? out : out + end;
}

/**
 * The line without the parts that name a person. A line without names comes back unchanged.
 * @param {string} line
 */
function cleanLine(line) {
  if (!namesPerson(line)) return line;
  // A name between brackets only costs the brackets, unless the words before them need it as well.
  const text = line.replace(PARENTHESES, (whole, inner) => (namesPerson(inner) ? '' : whole));
  const parts = text.split(CLAUSE_END);
  let out = '';
  let dropped = false;
  for (let i = 0; i < parts.length; i += 2) {
    const clause = cleanClause(parts[i]);
    if (clause === '') {
      dropped = true;
      continue;
    }
    if (out !== '') out += separatorOf(out, parts[i - 1], dropped);
    out += clause;
    dropped = false;
  }
  return out.replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '');
}

/**
 * What goes between two clauses that did not stand next to each other.
 * @param {string} before @param {string} typed   the separator in front of the second one @param {boolean} dropped
 */
function separatorOf(before, typed, dropped) {
  if (!dropped) return typed;
  if (/[.!?]$/.test(before)) return ' ';
  return /[-–]/.test(typed) ? typed : '. ';
}

/**
 * What is left of the words behind a sign-off on the same line: the name goes, a new sentence stays.
 * @param {string} tail
 */
function afterSignature(tail) {
  const parts = tail.split(CLAUSE_END);
  let i = 0;
  while (i < parts.length && (isBareName(parts[i], 0) || parts[i].trim().split(/\s+/).length <= 2)) i += 2;
  return parts.slice(i).join('');
}

/**
 * Without the sign-off and the signature under it: names, a job title or a firm on at most three
 * short lines. A line with anything else ends the signature; one with a number is kept as well,
 * but a name may still follow it.
 * @param {string[]} lines
 */
function withoutSignature(lines) {
  /** @type {string[]} */
  const kept = [];
  let left = 0;
  for (const line of lines) {
    if (left > 0) {
      left--;
      if (line.length <= SIGNATURE_MAX && isBareName(line, 0)) continue;
      if (!/\d/.test(line)) left = 0;
    }
    const match = SIGN_OFF.exec(line);
    if (!match) {
      kept.push(line);
      continue;
    }
    left = SIGNATURE_LINES;
    const before = line.slice(0, match.index).replace(/[\s,;:–-]+$/, '');
    const rest = [before, afterSignature(line.slice(match.index + match[0].length))].filter((part) => part !== '').join(' ');
    if (rest) kept.push(rest);
  }
  return kept;
}

/**
 * @param {string} text   one paragraph per line
 * @returns {string} the text without the people in it; may be empty
 */
export function withoutPersonNames(text) {
  const cleaned = withoutSignature(text.split('\n')).map((line) => [line, cleanLine(withoutSender(line))]);
  return cleaned.filter(([before, after]) => after !== '' || before === '').map(([, after]) => after).join('\n');
}
