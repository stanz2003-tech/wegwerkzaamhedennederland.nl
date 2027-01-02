/**
 * The rows for today, tomorrow and the weekend (data/agenda.ts): which roads are shut then, and when.
 * Days that say the same are one row, but only when the days between them do so too. Pure;
 * unit-tested in web/test/agenda-days.test.mjs.
 */
import { answerIn, MAX_NAMES, names, type AgendaRow, type Question } from './agenda-question';
import { isClosed } from './answer';
import { byName, closedPlaces, namedFor, placeName, type ClosedPlace, type NamedPlace } from './closed-names';
import { placeKey } from './closed-ways';
import type { AnsweredItem } from './forecast';
import { slotHours, type SlotHours, type Span } from './slot-hours';
import { MS, startOfDay, timeWindowBounds, zonedParts } from './time';
import { dayRangeLabel, type ClosedStretch } from './time-phrase';
import { sideClosureLabel, type VerdictLevel } from './verdict';

interface Slot {
  id: 'vandaag' | 'morgen' | 'weekend';
  /** The calendar days in its label, by the midnight at which they start. */
  firstDay: number;
  lastDay: number;
  /** What it is judged on: today from now on. A road that is shut from Monday 05:00 is not shut "dit weekend". */
  judged: Span;
  /** Where the hours are told: the weekend from Friday evening to Monday morning. */
  told: Span;
}

const SLOT_NAME: Record<Slot['id'], string> = { vandaag: 'Vandaag', morgen: 'Morgen', weekend: 'Dit weekend' };
const [SUNDAY, FRIDAY, SATURDAY] = [0, 5, 6];

function daySlot(id: 'vandaag' | 'morgen', now: number, offset: number): Slot {
  const firstDay = startOfDay(now, offset);
  const judged = { from: Math.max(now, firstDay), to: startOfDay(now, offset + 1) - 1 };
  return { id, firstDay, lastDay: firstDay, judged, told: judged };
}

/** On Friday "morgen" is the weekend; on Saturday and Sunday the weekend is today and tomorrow. */
function slotsFrom(now: number): Slot[] {
  const { weekday } = zonedParts(now);
  const [today, tomorrow] = [daySlot('vandaag', now, 0), daySlot('morgen', now, 1)];
  if (weekday === SATURDAY || weekday === SUNDAY) return [today, tomorrow];
  const [saturday, sunday, monday] = [1, 2, 3].map((days) => startOfDay(now, FRIDAY - weekday + days)) as [number, number, number];
  // Asked about noon: before 06:00 on Monday the weekend in progress is the one that just was.
  const { from, to } = timeWindowBounds('weekend', startOfDay(now) + 12 * MS.hour);
  const weekend: Slot = { id: 'weekend', firstDay: saturday, lastDay: sunday, judged: { from: saturday, to: monday - 1 }, told: { from: Math.max(from, now), to } };
  return weekday === FRIDAY ? [today, weekend] : [today, tomorrow, weekend];
}

/* ----------------------------------- texts ----------------------------------- */

/**
 * "geen afsluiting gemeld", and what is reported beside it: never "je kunt erdoor". `since` says from
 * when that is, in the one row for all the days.
 */
export function noClosureText(items: readonly AnsweredItem[], since: (items: readonly AnsweredItem[]) => string = () => ''): string {
  const none = 'geen afsluiting gemeld';
  const hinder = items.filter((x) => x.verdict.level === 'hinder');
  const ramps = hinder.filter((x) => sideClosureLabel(x.item.f.properties.sub) !== null);
  if (ramps.length > 0) return `${none}, wel een op- of afrit dicht${since(ramps)}`;
  if (hinder.length > 0) return `${none}, wel hinder${since(hinder)}`;
  const unclear = items.filter((x) => x.verdict.level === 'onbekend');
  return unclear.length > 0 ? `${none}, wel werk met onbekende gevolgen${since(unclear)}` : none;
}

interface SlotPlace {
  /** Named for the closures of this slot: another day it can be shut the other way. */
  place: ClosedPlace;
  hours: SlotHours;
}

function placeIn(place: NamedPlace, slot: Slot, q: Question): SlotPlace {
  const hours = slotHours(q.streetOf(place), q.mode, { ...slot, isWeekend: slot.id === 'weekend' });
  return { place: namedFor(place, hours.way, q.subject), hours };
}

/**
 * "Banneweg en Eind (07:00–16:00)"; with different hours each name has its own, also "hele dag". Many
 * places have their hours in common or none, but that they are shut only at night is said: "morgen:
 * Batadorp–Ekkersweijer en 6 andere plekken" read as a whole day (the A2, 23 September 2026).
 */
function namesWithHours(places: readonly NamedPlace[], slot: Slot, q: Question): string {
  const shut = places.map((place) => placeIn(place, slot, q));
  const named = names(shut.map((x) => x.place), q.subject);
  const inCommon = (textOf: (hours: SlotHours) => string): string | null => {
    const [first = '', ...others] = shut.map((x) => textOf(x.hours));
    return others.every((text) => text === first) ? first : null;
  };
  const common = inCommon((h) => h.text) ?? inCommon((h) => h.short);
  if (common !== null) return common ? `${named} (${common})` : named;
  if (places.length > MAX_NAMES) return shut.every((x) => x.hours.isAtNight) ? `${named} ('s nachts)` : named;
  return shut.map(({ place, hours }) => `${placeName(place)} (${hours.text || hours.whole})`).join(' en ');
}

/** A few closures by name, many by their number; `seen` holds the places of the rows above. */
function closedText(places: readonly ClosedPlace[], seen: ReadonlySet<string>, slot: Slot, q: Question): string {
  const named = byName(places);
  if (named.length <= MAX_NAMES || q.subject.kind === 'road') return namesWithHours(named, slot, q);
  const total = `${places.length} wegen dicht`;
  const fresh = seen.size > 0 ? named.filter((p) => !p.keys.some((key) => seen.has(key))) : [];
  if (fresh.length === 0) return total;
  return fresh.length <= MAX_NAMES ? `${total}, nieuw: ${namesWithHours(fresh, slot, q)}` : `${total}, waarvan ${fresh.length} nieuw`;
}

/* ----------------------------------- rows ------------------------------------ */

export interface DayView {
  slots: readonly [Slot, ...Slot[]];
  level: VerdictLevel;
  text: string;
  /** Keys of the closed places. */
  places: ReadonlySet<string>;
}

function lastSlot({ slots }: DayView): Slot {
  return slots[slots.length - 1] ?? slots[0];
}

function viewOf(slot: Slot, seen: ReadonlySet<string>, q: Question): DayView {
  const answer = answerIn(q, slot.judged.from, slot.judged.to);
  const places = closedPlaces(answer.items.filter(isClosed), q.subject);
  return {
    slots: [slot],
    level: answer.items.length > 0 ? (answer.level ?? 'geen') : 'geen',
    text: places.length > 0 ? closedText(places, seen, slot, q) : noClosureText(answer.items),
    places: new Set(places.map((p) => p.key)),
  };
}

function isSameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((key) => b.has(key));
}

/** The same places are shut, as heavily, on every day between the two ("t/m zondag" on a Monday). */
function isSameBetween(a: DayView, b: DayView, q: Question): boolean {
  const { lastDay } = lastSlot(a);
  const between = Math.round((b.slots[0].firstDay - lastDay) / MS.day) - 1;
  return Array.from({ length: Math.max(0, between) }, (_, i) => answerIn(q, startOfDay(lastDay, i + 1), startOfDay(lastDay, i + 2) - 1)).every((answer) => {
    const keys = new Set(answer.items.filter(isClosed).map((x) => placeKey(x.item, q.subject)));
    return isSameSet(keys, a.places) && (keys.size === 0 || answer.level === a.level);
  });
}

function isSameDay(a: DayView, b: DayView): boolean {
  return a.text === b.text && a.level === b.level && isSameSet(a.places, b.places);
}

/** `later` is the question without what is about this hour only. */
export function dayViews(today: Question, later: Question): DayView[] {
  return slotsFrom(today.now).reduce<DayView[]>((views, slot) => {
    const seen = new Set(views.flatMap((v) => [...v.places]));
    const view = viewOf(slot, seen, slot.id === 'vandaag' ? today : later);
    const last = views[views.length - 1];
    if (!last || !isSameDay(last, view) || !isSameBetween(last, view, later)) return [...views, view];
    return [...views.slice(0, -1), { ...last, slots: [...last.slots, slot] }];
  }, []);
}

/** "Vandaag t/m zondag" "vr 25 – zo 27 dec": also right for who reads the page tomorrow. */
export function dayRow(view: DayView): AgendaRow {
  const { slots, level, text } = view;
  const [first] = slots;
  const last = lastSlot(view);
  const until = first.id === 'vandaag' && last.id === 'weekend' ? ' t/m zondag' : ` en ${SLOT_NAME[last.id].toLowerCase()}`;
  return { id: first.id, label: `${SLOT_NAME[first.id]}${first === last ? '' : until}`, date: dayRangeLabel(first.firstDay, last.lastDay), level, text };
}

/** When the days of these rows are over. */
export function endOf(views: readonly DayView[]): number {
  return Math.max(...views.map((v) => lastSlot(v).judged.to));
}

/** Which closures these rows tell about: what runs now, and what starts in the days of a row, also between its slots. */
export function toldBy(views: readonly DayView[], now: number): (run: ClosedStretch) => boolean {
  const rows = views.map((v) => ({ told: Math.min(...v.slots.map((s) => s.told.from)), from: v.slots[0].judged.from, to: lastSlot(v).judged.to }));
  return ({ start, end }) => start <= now || rows.some(({ told, from, to }) => start >= told && start <= to && end > from);
}
