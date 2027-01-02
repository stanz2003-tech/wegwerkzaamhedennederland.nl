/**
 * The sections of a road or place page list when no day or moment is picked. Whoever opens such a
 * page asks "is die weg dicht?", so what shuts the road leads: now, then in the coming 30 days.
 * What you can pass, and what only concerns other traffic, is folded with its number. Until 24 Dec
 * 2026 everything stood under "Nu actief": 403 of the 447 rows on the road pages were no closure.
 *
 * Shared by the page script (pages/entity-page.ts) and the build, which writes the same rows into
 * the HTML (ui/entity-snapshot.ts), so the two never order or count differently. Pure, no DOM.
 */
import type { AnswerSubject } from '../data/answer';
import { orderAlongRoad } from '../data/entity';
import type { IndexItem } from '../data/index';
import { PASSING_CATEGORIES } from '../data/types';
import { VERDICT_SEVERITY, isRelevantFor, leavesUnnamed, modeNotFor, modeNotNamed, modeNoun, sideClosureLabel, type VehicleMode } from '../data/verdict';
import { unnamedNote } from './copy';
import type { EntityListOptions, EntitySection } from './entity-list';
import { rowState, type RowState } from './entity-row';

export interface SectionInput {
  subjectKind: AnswerSubject['kind'];
  mode: VehicleMode;
  active: readonly IndexItem[];
  upcoming: readonly IndexItem[];
  now: number;
  listOpts: EntityListOptions;
}

/** Rows before "Toon nog N afsluitingen": about a screen and a half on a phone, less for later. */
const NOW_ROWS = 15;
const SOON_ROWS = 8;
/** The sections by time of a page without any closure. */
const PLAIN_ROWS = 10;
/** Fewer rows than this are never folded: the fold would take as much room as it saves. */
const FOLD_MIN = 4;

const NOUN: readonly [string, string] = ['melding', 'meldingen'];

type Kind = 'dicht' | 'onduidelijk' | 'straks' | 'verkeer' | 'afritten' | 'door';

function kindOf(it: IndexItem, state: RowState): Kind {
  if (state.level === 'dicht' || state.level === 'rijbaan') return state.later ? 'straks' : 'dicht';
  if (state.level === 'onbekend') return 'onduidelijk';
  // Never folded: it is about right now, and gone from the list again by itself.
  if (PASSING_CATEGORIES.has(it.cat)) return 'verkeer';
  return state.level === 'hinder' && sideClosureLabel(it.sub) ? 'afritten' : 'door';
}

/** Rows that hold now first (worst first, on a road from end to end), then the later ones by date. */
function ordered(items: readonly IndexItem[], states: ReadonlyMap<string, RowState>, input: SectionInput): IndexItem[] {
  const state = (it: IndexItem): RowState => states.get(it.id) as RowState;
  const nowRows = items.filter((it) => !state(it).later);
  const later = items.filter((it) => state(it).later).sort((a, b) => state(a).from - state(b).from);
  const rank = (it: IndexItem): number => VERDICT_SEVERITY.indexOf(state(it).level);
  const first =
    input.subjectKind === 'road'
      ? orderAlongRoad(nowRows, (it) => state(it).level, (it) => input.listOpts.details?.get(it.id)?.to ?? '')
      : [...nowRows].sort((a, b) => rank(a) - rank(b));
  return [...first, ...later];
}

/** The sections by time, for a page where nothing is shut now or in the coming 30 days. */
function byTime(relevant: readonly IndexItem[], order: (items: readonly IndexItem[]) => IndexItem[], active: ReadonlySet<string>): EntitySection[] {
  return [
    { title: 'Nu actief', key: 'actief', items: order(relevant.filter((it) => active.has(it.id))), batch: PLAIN_ROWS, noun: NOUN },
    { title: 'Gepland (komende 30 dagen)', key: 'gepland', items: order(relevant.filter((it) => !active.has(it.id))), batch: PLAIN_ROWS, noun: NOUN },
  ];
}

function byClosure(relevant: readonly IndexItem[], order: (items: readonly IndexItem[]) => IndexItem[], states: ReadonlyMap<string, RowState>): EntitySection[] {
  const of = (kind: Kind): IndexItem[] => order(relevant.filter((it) => kindOf(it, states.get(it.id) as RowState) === kind));
  const passable = of('door');
  return [
    { title: 'Nu dicht', key: 'dicht', items: of('dicht'), batch: NOW_ROWS, noun: ['afsluiting', 'afsluitingen'] },
    { title: 'Gevolgen onduidelijk', key: 'onduidelijk', items: of('onduidelijk'), batch: SOON_ROWS, noun: NOUN },
    { title: 'Files en incidenten', key: 'verkeer', items: of('verkeer'), batch: SOON_ROWS, noun: NOUN },
    { title: 'Binnenkort dicht (komende 30 dagen)', key: 'straks', items: of('straks'), batch: SOON_ROWS, noun: ['geplande afsluiting', 'geplande afsluitingen'] },
    { title: 'Op- en afritten', key: 'afritten', items: of('afritten'), batch: SOON_ROWS, noun: NOUN },
    { title: 'Doorrijden mogelijk', key: 'door', items: passable, collapsed: passable.length >= FOLD_MIN, noun: NOUN },
  ];
}

/** What only applies to other traffic, folded with a sentence that says so. */
function forOthers(items: readonly IndexItem[], mode: VehicleMode): EntitySection[] {
  if (items.length === 0) return [];
  const example = mode === 'fiets' ? 'vrachtwagens' : 'een fietspad';
  const note = `Deze ${items.length === 1 ? 'melding geldt' : 'meldingen gelden'} alleen voor ander verkeer (bijvoorbeeld ${example}).`;
  return [{ title: modeNotFor(mode), key: 'nvt', items, collapsed: true, note, noun: NOUN }];
}

/** What names cars and not the reader: it may shut the road for them too, so it is no "ander verkeer". */
function notNamed(items: readonly IndexItem[], mode: VehicleMode): EntitySection[] {
  if (items.length === 0) return [];
  const note = `De wegbeheerder noemt hier auto's, maar geen ${modeNoun(mode)}. ${unnamedNote(mode)}`;
  return [{ title: modeNotNamed(mode), key: 'ongenoemd', items, collapsed: items.length >= FOLD_MIN, note, noun: NOUN }];
}

export function entitySections(input: SectionInput): EntitySection[] {
  const { mode, active, upcoming, now, listOpts } = input;
  const all = [...active, ...upcoming];
  const relevant = all.filter((it) => isRelevantFor(it, mode));
  const others = all.filter((it) => !isRelevantFor(it, mode));
  const states = new Map(relevant.map((it) => [it.id, rowState(it, now, listOpts)]));
  const order = (items: readonly IndexItem[]): IndexItem[] => ordered(items, states, input);
  const shuts = relevant.some((it) => !['verkeer', 'door'].includes(kindOf(it, states.get(it.id) as RowState)));
  return [
    ...(shuts ? byClosure(relevant, order, states) : byTime(relevant, order, new Set(active.map((it) => it.id)))),
    ...notNamed(others.filter((it) => leavesUnnamed(it.veh, mode)), mode),
    ...forOthers(others.filter((it) => !leavesUnnamed(it.veh, mode)), mode),
  ];
}
