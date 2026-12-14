/**
 * The words the site uses for the same thing in more than one place, kept together so a page
 * never says "left out" in one line and "hidden" in the next. Pure strings and tiny functions
 * only; the verdict labels themselves live in data/verdict.ts (VERDICT_META).
 */
import { modeNoun, type VehicleMode } from '../data/verdict';
import { WEEKDAYS_SHORT } from '../data/words';

/** The one word for items the relevance switch takes out of the list and the map. */
export const HIDDEN_WORD = 'hidden';

/** The relevance switch: "Only what affects drivers". */
export function relevanceLabel(mode: VehicleMode): string {
  return `Only what affects ${modeNoun(mode)}`;
}

/**
 * The panel line outside road, place and text mode. The list under it already answers per row;
 * a count sentence ("In view: 2,604 places closed, …") answered nothing.
 */
export const SEARCH_PROMPT = 'Search for a road or place to get an answer';

/** A moment label that is a date ("Sat 3 Oct 14:00", "3 October 2026") rather than a window. */
function isDateLabel(label: string): boolean {
  if (/^\d/.test(label)) return true;
  return WEEKDAYS_SHORT.some((d) => label.startsWith(`${d} `));
}

/**
 * Lead-in of the motorway badges at national zoom: "Motorways closed now:", "Motorways closed
 * this weekend:", "Motorways closed on Sat 3 Oct 14:00:".
 */
export function closedMotorwaysLead(whenLabel: string): string {
  const w = whenLabel.trim();
  if (w === '' || w.toLowerCase() === 'now') return 'Motorways closed now:';
  const when = isDateLabel(w) ? `on ${w}` : w.charAt(0).toLowerCase() + w.slice(1);
  return `Motorways closed ${when}:`;
}

/** The map link to the text section under the map. */
export const HELP_LINK = 'Help and all roads';

/** The one line under the heading of /today/ and /this-weekend/: what the list is, not how long it is. */
export function windowListIntro(windowLabel: string): string {
  return `Below: what is closed or restricted ${windowLabel}, most serious first. Long-running works are at the bottom.`;
}

/** Detail line of a notice of category "overig" without a sub type or a description. */
export const NO_DESCRIPTION = "The highway authority hasn't said what is happening.";
