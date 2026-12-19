/**
 * The sections of a road, place or street page list when no day or moment is picked: "Active
 * now", "Planned (next 30 days)" and, folded, what only applies to other traffic. Shared by the
 * page script (pages/entity-page.ts) and the build, which writes the first rows into the HTML
 * (ui/entity-snapshot.ts), so the two never order or count differently. Pure, no DOM.
 */
import type { AnswerSubject } from '../data/answer';
import { orderAlongRoad } from '../data/entity';
import type { IndexItem } from '../data/index';
import { isRelevantFor, modeNotFor, type VehicleMode } from '../data/verdict';
import { rowVerdict, sortByVerdict, type EntityListOptions, type EntitySection } from './entity-list';

export const ACTIVE_TITLE = 'Active now';
export const PLANNED_TITLE = 'Planned (next 30 days)';

export interface SectionInput {
  subjectKind: AnswerSubject['kind'];
  mode: VehicleMode;
  active: readonly IndexItem[];
  upcoming: readonly IndexItem[];
  now: number;
  listOpts: EntityListOptions;
}

/** The folded note under the rows that only concern other traffic. */
function otherTrafficNote(hidden: number): string {
  return hidden === 1
    ? 'This notice only applies to other traffic (a footpath or cycle lane, for example).'
    : 'These notices only apply to other traffic (a footpath or cycle lane, for example).';
}

export function entitySections({ subjectKind, mode, active, upcoming, now, listOpts }: SectionInput): EntitySection[] {
  const relevant = (list: readonly IndexItem[]): IndexItem[] => list.filter((it) => isRelevantFor(it, mode));
  // "Active now" leads with the heaviest pill, so a closure never sits below three incidents
  // that only slow traffic down. On a road page the rows of one level then follow the road from
  // end to end; a place has no such axis. "Planned" keeps its start order, as its heading promises.
  const nowRows =
    subjectKind === 'road'
      ? orderAlongRoad(relevant(active), (it) => rowVerdict(it, now, listOpts).level, (it) => listOpts.details?.get(it.id)?.to ?? '')
      : sortByVerdict(relevant(active), now, listOpts);
  const sections: EntitySection[] = [
    { title: ACTIVE_TITLE, items: nowRows },
    { title: PLANNED_TITLE, items: relevant(upcoming) },
  ];
  const hidden = active.length + upcoming.length - sections.reduce((n, s) => n + s.items.length, 0);
  if (hidden > 0) {
    const others = [...active, ...upcoming].filter((it) => !isRelevantFor(it, mode));
    sections.push({ title: modeNotFor(mode), items: others, collapsed: true, note: otherTrafficNote(hidden) });
  }
  return sections;
}
