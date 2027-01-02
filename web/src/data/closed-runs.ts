/**
 * When a street or stretch is shut for everyone, and which way it is shut over the closures that one
 * sentence names. The agenda (data/agenda.ts) and the description (data/lasting.ts) have one line for
 * all meldingen of a place, and the direction of one of them need not hold for the dates of another:
 * the Coenbrug was "in beide richtingen" for two weekends that each shut one (25 December 2026).
 * Pure; unit-tested in web/test/closed-runs.test.mjs.
 */
import { groupBy, IN_TURN, isSameSpot, saysBothWays, shutsOneSide, sidesOf, slackIn, type Group } from './closed-ways';
import { itemVerdict, shutsBothWays, type AnsweredItem, type ForecastItem } from './forecast';
import { lazy } from './lazy';
import { MS } from './time';
import { closedStretches, mergeStretches, sharedBy, streetClosures, without, type ClosedStretch } from './time-phrase';
import type { Impact, TimelineSegment } from './types';
import type { VehicleMode } from './verdict';

/** A closure without an end is looked at for a year. */
const LONGEST_RUN_MS = 365 * MS.day;

/** The meldingen that shut the road at some moment in [from, to], with their verdict over it (made when it is read). */
function closedIn(street: readonly ForecastItem[], mode: VehicleMode, from: number, to: number): AnsweredItem[] {
  return street
    .filter((item) => closedStretches(item, mode, from, to).length > 0)
    .map((item) => {
      const verdict = lazy(() => itemVerdict(item, mode, undefined, { from, to }));
      return {
        item,
        get verdict() {
          return verdict();
        },
      };
    });
}

/**
 * When nobody gets through inside [from, to]: the closures of a melding that says both ways or names
 * no direction, and the time that a melding for each direction shuts the same stretch. Not "weg dicht"
 * for one carriageway: the A67 was "in beide richtingen" for a night each way (23 September 2026).
 * Two that name none do count, wherever they lie on the map (the N205 in Haarlem, 2 January 2027).
 */
export function fullClosures(street: readonly ForecastItem[], mode: VehicleMode, from: number, to: number): ClosedStretch[] {
  const closed = closedIn(street, mode, from, to);
  const sides = sidesOf(closed.filter((x) => !shutsBothWays(x.item)));
  const othersOf = (x: AnsweredItem): AnsweredItem[] => (sides.some((s) => s.items.includes(x)) ? sides.flatMap((s) => (s.items.includes(x) ? [] : s.items)).filter((y) => isSameSpot(x.item, y.item)) : []);
  const whole = closed.filter((x) => !shutsOneSide(x.item)).map((x) => x.item);
  const runsOf = (item: ForecastItem): ClosedStretch[] => closedStretches(item, mode, from, to);
  const together = closed.flatMap((x) => othersOf(x).flatMap((y) => sharedBy(runsOf(x.item), runsOf(y.item))));
  return mergeStretches([...streetClosures(whole, mode, from, to, 'dicht'), ...together]);
}

/** Which way a place is shut over the closures that are named. */
export interface ShutWay {
  /** The meldingen that shut it then; their direction holds for all of it, unless `mixed` says otherwise. */
  items: readonly AnsweredItem[];
  /** "telkens in één richting", "deels in beide richtingen"; '' when `items` say it. */
  mixed: string;
  /** Shut for everyone during a part of it, and one way for the rest. */
  isPartly: boolean;
}

interface RunView {
  kind: 'geheel' | 'richting' | 'deels';
  items: readonly AnsweredItem[];
}

function lengthIn(runs: readonly ClosedStretch[], from: number, to: number): number {
  return runs.reduce((sum, s) => sum + Math.max(0, Math.min(s.end, to) - Math.max(s.start, from)), 0);
}

function viewOf(street: readonly ForecastItem[], mode: VehicleMode, run: ClosedStretch): RunView {
  const [from, to] = [run.start, Math.min(run.end, run.start + LONGEST_RUN_MS)];
  const items = closedIn(street, mode, from, to - 1);
  const slack = slackIn(to - from);
  const full = lengthIn(fullClosures(street, mode, from, to - 1), from, to);
  if (to - from - full <= slack) return { kind: 'geheel', items };
  const oneWay = items.filter((x) => !saysBothWays(x));
  return full <= slack && oneWay.length > 0 ? { kind: 'richting', items: oneWay } : { kind: 'deels', items };
}

/** Each melding once, with its heaviest verdict. */
function heaviestOnce(items: readonly AnsweredItem[]): AnsweredItem[] {
  return groupBy(items, (x) => x.item.f.properties.id).map((g: Group) => g.items.find((x) => x.verdict.level === 'dicht') ?? g.items[0]);
}

export function shutWay(street: readonly ForecastItem[], mode: VehicleMode, runs: readonly ClosedStretch[]): ShutWay {
  const views = runs.map((run) => viewOf(street, mode, run));
  const items = heaviestOnce(views.flatMap((v) => v.items));
  if (views.every((v) => v.kind === 'geheel')) return { items, mixed: '', isPartly: false };
  if (views.every((v) => v.kind === 'richting')) return { items, mixed: sidesOf(items).length > 1 ? IN_TURN : '', isPartly: false };
  // The heavier half: "deels in één richting" said of four months without a way through that one stays open.
  return { items, mixed: 'deels in beide richtingen', isPartly: true };
}

/** The same closures apart: when nobody gets through, and the ones that leave a direction (some of the time). */
export interface PartedRuns {
  whole: readonly ClosedStretch[];
  oneWay: readonly ClosedStretch[];
}

export function partedRuns(street: readonly ForecastItem[], mode: VehicleMode, runs: readonly ClosedStretch[]): PartedRuns {
  const views = runs.map((run) => ({ run, kind: viewOf(street, mode, run).kind }));
  const whole = views.flatMap(({ run, kind }) => {
    if (kind === 'geheel') return [run];
    return kind === 'deels' ? fullClosures(street, mode, run.start, Math.min(run.end, run.start + LONGEST_RUN_MS) - 1) : [];
  });
  return { whole, oneWay: views.filter((v) => v.kind !== 'geheel').map((v) => v.run) };
}

/** The melding with these hours, whatever its own timeline says. */
function withHours(item: ForecastItem, whole: readonly ClosedStretch[], oneWay: readonly ClosedStretch[]): ForecastItem {
  if (!item.d) return item;
  const at = (ms: number): string => (Number.isFinite(ms) ? new Date(ms).toISOString() : '');
  const rows = (runs: readonly ClosedStretch[], imp: Impact): TimelineSegment[] => runs.map((s) => [at(Math.max(s.start, 0)), at(s.end), imp]);
  const imp: Impact = whole.length > 0 ? 'dicht' : 'rijbaan';
  return { ...item, f: { ...item.f, properties: { ...item.f.properties, imp, per: true } }, d: { ...item.d, tl: [...rows(whole, 'dicht'), ...rows(oneWay, 'rijbaan')] } };
}

/**
 * Reads the meldingen of a road that each shut one direction as if one said it all: "dicht" while both
 * are shut, one way for the rest. For the hours of a window: at the Ketelbrug one direction was shut
 * all Sunday and the other from 19:30 (18 October 2026). Without its detail (the map) a melding has no
 * hours to compare, and is read as it is.
 */
export function readTogether(street: readonly ForecastItem[], mode: VehicleMode, from: number, to: number): (item: ForecastItem) => ForecastItem {
  const until = to + LONGEST_RUN_MS;
  const sides = sidesOf(closedIn(street, mode, from, until).filter((x) => x.item.d && !shutsBothWays(x.item)));
  const runsOf = (item: ForecastItem): ClosedStretch[] => closedStretches(item, mode, from, until);
  const read = new Map<ForecastItem, ForecastItem>();
  for (const side of sides) {
    const others = mergeStretches(sides.filter((s) => s !== side).flatMap((s) => s.items.flatMap((x) => runsOf(x.item))));
    for (const { item } of side.items) {
      const runs = runsOf(item);
      const own = shutsOneSide(item) ? [] : closedStretches(item, mode, from, until, 'dicht');
      const whole = mergeStretches([...own, ...sharedBy(runs, others)]);
      read.set(item, withHours(item, whole, runs.flatMap((s) => without(s, whole))));
    }
  }
  return (item) => read.get(item) ?? item;
}
