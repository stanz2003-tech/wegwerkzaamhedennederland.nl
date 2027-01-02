/**
 * Plain-Dutch notes for the consistency checks the pipeline attaches to an item (`ItemDetail.chk`,
 * pipeline/src/consistency.js). Two kinds:
 *   - `reason`: the verdict comes from the publisher's own label or sentence, not from a closure
 *     record — say where "dicht" comes from;
 *   - `conflict`: the publisher's words and data disagree — quote the words, say what we show and
 *     that the signs on site decide. We always show the stricter reading (impact.js).
 * Notes are the same for every vehicle mode: they describe the melding, not the reader's verdict.
 */
import { safeQuote } from '../data/safe-text';
import type { ConsistencyCheck, Vehicle } from '../data/types';

export interface CheckNote {
  kind: 'reason' | 'conflict';
  title: string;
  text: string;
}

const ON_SITE = 'Let ter plaatse op de borden.';
/** The A6 towards Joure was shut from Friday 25 September 2026 to Sunday; the feed only had the two nights. */
const SHORT_CLOSURES = 'Een nacht of een weekend kan de weg wel helemaal dicht zijn; niet elke korte afsluiting staat in de gegevens.';

/** "voor auto’s", "voor auto’s en bussen", "voor al het verkeer". */
function audience(veh: readonly Vehicle[] | null | undefined): string {
  if (!veh || veh.length === 0) return 'voor al het verkeer';
  const names: Record<Vehicle, string> = {
    car: 'auto’s',
    lorry: 'vrachtverkeer',
    bicycle: 'fietsers',
    moped: 'brommers',
    bus: 'bussen',
    agricultural: 'landbouwverkeer',
    other: 'ander verkeer',
  };
  const list = veh.map((v) => names[v]);
  return `voor ${list.length > 1 ? `${list.slice(0, -1).join(', ')} en ${list[list.length - 1]}` : list[0]}`;
}

/** The publisher's words; the pipeline leaves them out when they hold somebody's phone number. */
const quote = (q: string | undefined, instead = 'iets anders'): string => (q ? `‘${q.replace(/\.$/, '')}’` : instead);

function noteOf(check: ConsistencyCheck, veh: readonly Vehicle[] | null | undefined): CheckNote | null {
  switch (check.c) {
    case 'correctie':
      return {
        kind: 'reason',
        title: 'Door Wegwerk gecorrigeerd',
        text: `${check.q ?? ''} Past de wegbeheerder de melding aan, dan vervalt deze correctie vanzelf.`.trim(),
      };
    case 'langs-werk':
      return {
        kind: 'reason',
        title: 'Waarom niet dicht?',
        text: `Rijkswaterstaat zet deze rijbaan in de gegevens op afgesloten, maar ${
          check.q
            ? `schrijft ${quote(check.q)}`
            : 'meldt geen omleiding en geeft in dezelfde melding regels voor het verkeer dat erlangs rijdt, zoals een maximumsnelheid of verschoven rijstroken'
        }. Daarom tonen we de rijbaan zelf niet als dicht. ${SHORT_CLOSURES} ${ON_SITE}`,
      };
    case 'langs-werk-project':
      return {
        kind: 'reason',
        title: 'Waarom niet dicht?',
        text: `Rijkswaterstaat zet voor dit werk een rijbaan in de gegevens op afgesloten, maar geeft daar ook regels voor het verkeer dat erlangs rijdt. Daarom tonen we het werk niet als dicht. ${SHORT_CLOSURES} ${ON_SITE}`,
      };
    case 'gevolg-dicht':
      return {
        kind: 'reason',
        title: 'Waarom dicht?',
        text: `De wegbeheerder meldt als gevolg ${quote(check.q)}, maar zet geen afsluiting in de gegevens. We gaan uit van wat de wegbeheerder meldt.`,
      };
    case 'gevolg-auto':
      return {
        kind: 'conflict',
        title: 'Melding spreekt zichzelf tegen',
        text: `De wegbeheerder kiest als gevolg ${quote(check.q)}, maar zet de afsluiting in de gegevens alleen ${audience(check.v)}. De rest van de melding wijst erop dat de weg ook voor auto’s dicht is, dus dat tonen we. ${ON_SITE}`,
      };
    case 'gevolg-periode':
      return {
        kind: 'reason',
        title: 'Waarom dicht tot het einde?',
        text: `De wegbeheerder geeft maar één werkperiode op en meldt als gevolg ${quote(check.q)}. We gaan ervan uit dat de weg daarna dicht blijft tot het einde van de melding. ${ON_SITE}`,
      };
    case 'jaarmelding':
      return {
        kind: 'reason',
        title: 'Waarom onduidelijk?',
        text: `De wegbeheerder meldt als gevolg ${quote(check.q)} voor het hele jaar, maar zegt er niet op welke dagen of nachten dat geldt. Daarom tellen we deze melding niet als afsluiting. Afsluitingen met een datum staan er als aparte melding bij.`,
      };
    case 'tekst-dicht':
      return {
        kind: 'reason',
        title: 'Waarom dicht?',
        text: `De wegbeheerder schrijft ${quote(check.q, 'dat de weg dicht is')}, maar zet geen afsluiting in de gegevens. We gaan uit van die tekst.`,
      };
    case 'tekst-beide':
      return {
        kind: 'reason',
        title: 'Waarom in beide richtingen?',
        // Not "één rijrichting": most of these have a record for each direction (the N214, 25 December 2026).
        text: `De wegbeheerder meldt in de gegevens een afsluiting ${audience(veh)} en schrijft ${quote(check.q, 'dat de weg in beide richtingen dicht is')}. We gaan uit van die tekst: de afsluiting geldt in beide richtingen.`,
      };
    case 'paar-beide':
      return {
        kind: 'reason',
        title: 'Waarom in beide richtingen?',
        // The id of the other melding (`check.q`) is for the run report, not for a reader.
        text: 'De wegbeheerder meldt elke rijrichting apart als afgesloten, op dezelfde plek en voor dezelfde tijden. Samen is de weg dus in beide richtingen dicht.',
      };
    case 'tekst-fietspad':
      return {
        kind: 'conflict',
        title: 'Melding spreekt zichzelf tegen',
        text: `De wegbeheerder schrijft ${quote(check.q, 'over een fiets- of voetpad')}, maar meldt de afsluiting in de gegevens ${audience(veh)}. Mogelijk is alleen het fiets- of voetpad dicht. Tot de wegbeheerder dit rechtzet, tonen we wat de gegevens zeggen. ${ON_SITE}`,
      };
    case 'tekst-sluit':
      return {
        kind: 'reason',
        title: 'Waarom onduidelijk?',
        text: `De wegbeheerder schrijft ${quote(check.q, 'dat de weg dicht is')}, maar zet geen afsluiting in de gegevens. Ga er niet van uit dat je erdoor kunt. ${ON_SITE}`,
      };
    case 'tekst-groep':
      return {
        kind: 'reason',
        title: 'Niet voor iedereen open',
        text: `De wegbeheerder schrijft ${quote(check.q, 'dat niet iedereen erdoor kan')}, maar zet dat niet in de gegevens. ${ON_SITE}`,
      };
    case 'tekst-soms':
      return {
        kind: 'reason',
        title: 'Niet de hele tijd dicht',
        text: `De wegbeheerder schrijft ${quote(check.q, 'dat de weg niet de hele tijd dicht is')}, maar zet geen tijden in de gegevens. Daarom staat de afsluiting hier voor de hele periode. ${ON_SITE}`,
      };
    case 'tekst-deel':
      return {
        kind: 'conflict',
        title: 'Melding spreekt zichzelf tegen',
        text: `De wegbeheerder schrijft ${quote(check.q, 'over een deel van de weg')}, maar meldt in de gegevens een afsluiting ${audience(veh)}. Mogelijk is alleen dat deel dicht. Tot de wegbeheerder dit rechtzet, tonen we wat de gegevens zeggen. ${ON_SITE}`,
      };
    case 'tekst-langs':
      return {
        kind: 'conflict',
        title: 'Melding spreekt zichzelf tegen',
        text: `De wegbeheerder schrijft ${quote(check.q, 'dat het verkeer erlangs kan')}, maar meldt in de gegevens een afsluiting ${audience(veh)}. We tonen de afsluiting. ${ON_SITE}`,
      };
    case 'gevolg-geen':
      return {
        kind: 'conflict',
        title: 'Melding spreekt zichzelf tegen',
        text: `De wegbeheerder kiest als gevolg ${quote(check.q)}, maar meldt in de gegevens een afsluiting. We tonen de afsluiting. ${ON_SITE}`,
      };
    case 'gevolg-langzaam':
      return {
        kind: 'conflict',
        title: 'Melding spreekt zichzelf tegen',
        text: `De wegbeheerder kiest als gevolg ${quote(check.q)} (fietsers en voetgangers), maar meldt in de gegevens een afsluiting ${audience(veh)}. We tonen de afsluiting. ${ON_SITE}`,
      };
    default:
      return null;
  }
}

/** The notes for an item's checks, in the order the pipeline wrote them; unknown codes are skipped. */
export function checkNotes(chk: readonly ConsistencyCheck[] | undefined, veh: readonly Vehicle[] | null | undefined): CheckNote[] {
  return (chk ?? []).map((c) => noteOf(c, veh)).filter((n): n is CheckNote => n !== null);
}

/** The checks behind a verdict that is lighter than what the road authority filed. */
const LIGHTER: ReadonlySet<ConsistencyCheck['c']> = new Set(['correctie', 'langs-werk', 'langs-werk-project']);

/**
 * Why we say less than the road authority did, in the words of an opened row: a reader who saw the
 * closure elsewhere has to find that here as well. Null when the verdict is not lighter than what was
 * filed. A correction says itself what is open and what is shut.
 */
export function lighterReason(chk: readonly ConsistencyCheck[] | undefined): string | null {
  const check = chk?.find((c) => LIGHTER.has(c.c));
  if (!check) return null;
  if (check.c === 'correctie') return check.q ?? null;
  return 'Rijkswaterstaat meldt een rijbaan als afgesloten, maar leidt het verkeer erlangs. Een nacht of een weekend kan de weg wel dicht zijn.';
}

/** The checks whose sentence says something else than the verdict. */
const SAYS_OTHERWISE: ReadonlySet<ConsistencyCheck['c']> = new Set(['tekst-sluit', 'tekst-groep', 'tekst-soms', 'tekst-deel', 'tekst-langs', 'tekst-fietspad']);
/** The checks whose label does. */
const LABELLED_OTHERWISE: ReadonlySet<ConsistencyCheck['c']> = new Set(['gevolg-geen', 'gevolg-langzaam']);

/**
 * What the road authority says itself where that is something else than the row does, in one line of
 * an opened row: a street that is shut until 2030, "maar alleen op werkdagen van 16.00 tot 18.30 uur".
 * Only the first, and null when the words are not safe to print: the note on the map explains it.
 */
export function publisherWords(chk: readonly ConsistencyCheck[] | undefined): string | null {
  const check = chk?.find((c) => SAYS_OTHERWISE.has(c.c) || LABELLED_OTHERWISE.has(c.c));
  const words = safeQuote(check?.q);
  if (!check || !words) return null;
  return `De wegbeheerder ${LABELLED_OTHERWISE.has(check.c) ? 'geeft als gevolg' : 'schrijft'}: ‘${words}’`;
}
