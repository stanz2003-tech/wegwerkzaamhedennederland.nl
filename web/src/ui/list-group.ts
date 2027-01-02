/**
 * Folds the rows of a list that say the same thing into one row (overzicht-3):
 *   - a series: the same stretch, direction and verdict at the same clock times on several days
 *     ("Houten | start ma 28 sep 20:00", di 29, wo 30, do 1 okt → one row "ma 28 sep – do 1 okt,
 *     4 nachten · 20:00–05:00");
 *   - parts: one street published in pieces with the same title, verdict and end, that shut on the
 *     same day and lie next to each other ("Olivier van Noortweg, Venlo" three times → "3 delen van
 *     deze straat"); the part that is shut longest is the row;
 *   - sections: one closure of a numbered road published per stretch, with the same direction,
 *     begin and end (the A27 of 15–18 Jan 2027 came as ten meldingen → "4 wegvakken"). The row
 *     keeps the name of its first stretch; nobody said the road is shut "from X to Y".
 *
 * Pure (no DOM). Safety rules, pinned by web/test/list-group.test.mjs:
 *   - what the pill says for the current mode and moment is part of every key, so rows with a
 *     different verdict, or an entrance and an exit, are never folded together;
 *   - a series never mixes clock windows, and lists its real dates instead of "elke nacht", so a
 *     night without work is not implied;
 *   - every member stays in the group (`members`), in input order, so every id stays reachable.
 */
import { haversineKm } from '../data/filter';
import { MS, toMs, wallClockKey, zonedParts } from '../data/time';
import { VERDICT_SEVERITY, sideClosureLabel, type VerdictLevel } from '../data/verdict';
import { fmtDay } from './format';

/** The fields grouping looks at; callers map their own row type onto it. */
export interface GroupFields {
  id: string;
  road: string | null;
  /** Names the closed part when that is only a ramp or a connector (`SIDE_CLOSURE_SUBS`). */
  sub?: string | null | undefined;
  title: string;
  start: string;
  end: string | null;
  /** Section from the detail, when known: "Lunetten" → "Nieuwegein". */
  from?: string | undefined;
  to?: string | undefined;
  /** Direction of travel on a numbered road ('positive', 'negative', 'both'), when published. */
  dir?: string | undefined;
  /** Representative point [lon, lat], when known. Rows without one are never folded as parts. */
  pos?: readonly [number, number] | null | undefined;
}

/** The closure that a row is about. */
export interface RowClosure {
  /** When it starts; 0 when it runs at the asked moment, or when nothing is shut. */
  from: number;
  /** When it ends; 0 when nothing is shut. */
  until: number;
}

export type ListGroupKind = 'single' | 'series' | 'parts' | 'sections';

export interface ListGroup<T> {
  kind: ListGroupKind;
  /** Every member, in input order; a single row has one. */
  members: T[];
  /** The worst verdict level among the members. */
  level: VerdictLevel;
  /** The member with that level whose row the group shows (`leadOf`). */
  lead: T;
}

/** Parts of one street further apart than this are two places, not one street in pieces. */
export const PARTS_KM = 1.5;
/** A series member is one working block: shorter than a day, with a known end. */
const MAX_BLOCK_MS = MS.day;
/** Up to this many dates are listed one by one when a series has a gap. */
const MAX_LISTED_DATES = 5;

function worst(levels: readonly VerdictLevel[]): VerdictLevel {
  return levels.reduce((a, b) => (VERDICT_SEVERITY.indexOf(b) < VERDICT_SEVERITY.indexOf(a) ? b : a));
}

/** "Lunetten → Nieuwegein" from the detail, else the title without its "A27 · " prefix. */
function sectionKey(f: GroupFields): string {
  if (f.from && f.to) return `${f.from}→${f.to}`;
  if (f.road) {
    const prefix = `${f.road} · `.toLowerCase();
    if (f.title.toLowerCase().startsWith(prefix)) return f.title.slice(prefix.length).trim().toLowerCase();
  }
  return f.title.trim().toLowerCase();
}

/** Calendar day number of a moment in Europe/Amsterdam (consecutive days differ by 1). */
function dayNumber(ms: number): number {
  const p = zonedParts(ms);
  return Math.round(Date.UTC(p.year, p.month - 1, p.day) / MS.day);
}

/** What the pill says: its level, and which ramp is shut ("Oprit dicht" and "Afrit dicht" are both `hinder`). */
function pillKey(f: GroupFields, level: VerdictLevel): string {
  return level === 'hinder' ? `${level} ${sideClosureLabel(f.sub) ?? ''}` : level;
}

/** The series key, or null when the row is not one short block with a known end. */
function seriesKey(f: GroupFields, level: VerdictLevel): string | null {
  const start = toMs(f.start);
  const end = toMs(f.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start >= MAX_BLOCK_MS) return null;
  return [(f.road ?? '').toUpperCase(), sectionKey(f), f.to ?? '', pillKey(f, level), `${wallClockKey(start)}-${wallClockKey(end)}`].join('|');
}

function partsKey(f: GroupFields, level: VerdictLevel, from: number): string | null {
  if (!f.pos) return null;
  // The direction is part of the key: two directions are two carriageways, not one street in pieces.
  // So is the day on which it shuts: the row has one set of dates, and of two weeks it hid the first.
  return [f.title.trim().toLowerCase(), f.to ?? '', pillKey(f, level), f.end ?? '', from > 0 ? dayNumber(from) : ''].join('|');
}

/** The key of one closure on a numbered road, or null for anything else. */
function closureKey(f: GroupFields, level: VerdictLevel): string | null {
  // Two ramps or two lane closures at the same time are two pieces of news; and without a
  // direction two stretches may be the two sides of the road.
  if (!f.road || !f.dir || (level !== 'dicht' && level !== 'rijbaan')) return null;
  return [f.road.toUpperCase(), f.dir, level, f.start, f.end ?? ''].join('|');
}

/** Single-link clusters of points within PARTS_KM of each other ("adjacent or overlapping"). */
function clusters(indices: readonly number[], posOf: (i: number) => readonly [number, number]): number[][] {
  const out: number[][] = [];
  const seen = new Set<number>();
  for (const i of indices) {
    if (seen.has(i)) continue;
    const cluster = [i];
    seen.add(i);
    for (let k = 0; k < cluster.length; k++) {
      const a = posOf(cluster[k] as number);
      for (const j of indices) {
        if (seen.has(j)) continue;
        const b = posOf(j);
        if (haversineKm([a[0], a[1]], [b[0], b[1]]) <= PARTS_KM) {
          seen.add(j);
          cluster.push(j);
        }
      }
    }
    out.push(cluster.sort((x, y) => x - y));
  }
  return out;
}

/** Buckets of row indices by key, in order of first appearance. */
function bucket(indices: readonly number[], keyOf: (i: number) => string | null): number[][] {
  const map = new Map<string, number[]>();
  for (const i of indices) {
    const key = keyOf(i);
    if (key === null) continue;
    const list = map.get(key);
    if (list) list.push(i);
    else map.set(key, [i]);
  }
  return [...map.values()];
}

/**
 * Whose row the group shows. The parts of one street can open at different times, and "tot vr 25
 * dec 16:00" must not be the end of the first one while another stays shut until March: the one
 * that is shut longest. A series starts with its first night.
 */
function leadOf<T>(members: readonly T[], kind: ListGroupKind, closureOf: (row: T) => RowClosure): T {
  const [first, ...others] = members.map((row) => ({ row, until: kind === 'series' ? 0 : closureOf(row).until }));
  return others.reduce((best, m) => (m.until > best.until ? m : best), first as { row: T; until: number }).row;
}

/** The rows that are found to belong together: where each of them is, and what kind of group it is. */
interface Grouping {
  groupOf: readonly (number[] | null)[];
  kindOf: ReadonlyMap<number[], ListGroupKind>;
}

/** Every row or group once, where its first member stood. */
function inOrder<T>(rows: readonly T[], levels: readonly VerdictLevel[], { groupOf, kindOf }: Grouping, closureOf: (row: T) => RowClosure): ListGroup<T>[] {
  const emitted = new Set<number[]>();
  return rows.flatMap((row, i): ListGroup<T>[] => {
    const members = groupOf[i];
    if (!members) return [{ kind: 'single', members: [row], level: levels[i] as VerdictLevel, lead: row }];
    if (emitted.has(members)) return [];
    emitted.add(members);
    const level = worst(members.map((m) => levels[m] as VerdictLevel));
    const kind = kindOf.get(members) ?? 'single';
    const lead = leadOf(members.filter((m) => levels[m] === level).map((m) => rows[m] as T), kind, closureOf);
    return [{ kind, members: members.map((m) => rows[m] as T), level, lead }];
  });
}

/**
 * Groups `rows` (kept in their order: a group stands where its first member stood).
 * @param verdictOf  The level the row's pill shows for the current mode and moment.
 * @param fieldsOf   Maps a row onto the fields grouping reads.
 * @param closureOf  The closure that a row is about; without it the first part of a street leads.
 */
export function groupSeries<T>(
  rows: readonly T[],
  verdictOf: (row: T) => VerdictLevel,
  fieldsOf: (row: T) => GroupFields,
  closureOf: (row: T) => RowClosure = () => ({ from: 0, until: 0 }),
): ListGroup<T>[] {
  const fields = rows.map(fieldsOf);
  const levels = rows.map(verdictOf);
  const groupOf = new Array<number[] | null>(rows.length).fill(null);
  const kindOf = new Map<number[], ListGroupKind>();
  const all = rows.map((_, i) => i);

  for (const members of bucket(all, (i) => seriesKey(fields[i] as GroupFields, levels[i] as VerdictLevel))) {
    if (members.length < 2) continue;
    // Two blocks on the same day are two places or two directions, not a series: leave them.
    const days = new Set(members.map((i) => dayNumber(toMs((fields[i] as GroupFields).start))));
    if (days.size !== members.length) continue;
    kindOf.set(members, 'series');
    for (const i of members) groupOf[i] = members;
  }

  for (const members of bucket(all.filter((i) => groupOf[i] === null), (i) => closureKey(fields[i] as GroupFields, levels[i] as VerdictLevel))) {
    if (members.length < 2) continue;
    kindOf.set(members, 'sections');
    for (const i of members) groupOf[i] = members;
  }

  const rest = all.filter((i) => groupOf[i] === null);
  for (const candidates of bucket(rest, (i) => partsKey(fields[i] as GroupFields, levels[i] as VerdictLevel, closureOf(rows[i] as T).from))) {
    if (candidates.length < 2) continue;
    for (const members of clusters(candidates, (i) => (fields[i] as GroupFields).pos as readonly [number, number])) {
      if (members.length < 2) continue;
      kindOf.set(members, 'parts');
      for (const i of members) groupOf[i] = members;
    }
  }

  return inOrder(rows, levels, { groupOf, kindOf }, closureOf);
}

/** Number of rows a list of groups holds (all members). */
export function memberCount<T>(groups: readonly ListGroup<T>[]): number {
  return groups.reduce((n, g) => n + g.members.length, 0);
}

/* --------------------------------- wording --------------------------------- */

/** True when the block runs past midnight: "20:00–05:00". */
function isNight(start: number, end: number): boolean {
  return wallClockKey(end) < wallClockKey(start);
}

/** "ma 28, di 29 sep, do 1 okt": the month only where it changes and at the end. */
function dateList(starts: readonly number[]): string {
  const labels = starts.map((ms) => fmtDay(ms));
  return labels
    .map((label, i) => {
      const month = label.split(' ').pop() ?? '';
      const nextMonth = (labels[i + 1] ?? '').split(' ').pop();
      return i < labels.length - 1 && nextMonth === month ? label.slice(0, label.length - month.length).trim() : label;
    })
    .join(', ');
}

/**
 * The when text of a series row. Consecutive days: "ma 28 sep – do 1 okt, 4 nachten · 20:00–05:00".
 * With a gap the real dates ("ma 28, di 29 sep, do 1 okt · nachts 20:00–05:00"), or for a long
 * series "…, 12 nachten, niet elke nacht · …": a night off is never hidden behind "elke nacht".
 */
export function seriesWhen(spans: readonly { start: string; end: string | null }[]): string {
  const blocks = spans
    .map((s) => ({ start: toMs(s.start), end: toMs(s.end) }))
    .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end))
    .sort((a, b) => a.start - b.start);
  const first = blocks[0];
  const last = blocks[blocks.length - 1];
  if (!first || !last) return '';
  const night = isNight(first.start, first.end);
  const clock = `${wallClockKey(first.start)}–${wallClockKey(first.end)}`;
  const n = blocks.length;
  const noun = night ? (n === 1 ? 'nacht' : 'nachten') : n === 1 ? 'dag' : 'dagen';
  const days = blocks.map((b) => dayNumber(b.start));
  const consecutive = days.every((d, i) => i === 0 || d === (days[i - 1] as number) + 1);
  if (consecutive) return `${fmtDay(first.start)} – ${fmtDay(last.start)}, ${n} ${noun} · ${clock}`;
  const at = `${night ? 'nachts ' : ''}${clock}`;
  if (n <= MAX_LISTED_DATES) return `${dateList(blocks.map((b) => b.start))} · ${at}`;
  return `${fmtDay(first.start)} – ${fmtDay(last.start)}, ${n} ${noun}, niet elke ${night ? 'nacht' : 'dag'} · ${at}`;
}

/** The summary of the disclosure under a group row: "Alle 4 nachten" / "Alle 3 delen" / "Alle 4 wegvakken". */
export function groupToggleLabel<T>(group: ListGroup<T>, spanOf: (row: T) => { start: string; end: string | null }): string {
  const n = group.members.length;
  if (group.kind === 'parts') return `Alle ${n} delen`;
  if (group.kind === 'sections') return `Alle ${n} wegvakken`;
  const s = spanOf(group.lead);
  const start = toMs(s.start);
  const end = toMs(s.end);
  return `Alle ${n} ${Number.isFinite(start) && Number.isFinite(end) && isNight(start, end) ? 'nachten' : 'dagen'}`;
}

/** The note on a parts row: "3 delen van deze straat" (or "weg" when it has a road number). */
export function partsNote(n: number, hasRoad: boolean): string {
  return `${n} delen van deze ${hasRoad ? 'weg' : 'straat'}`;
}

/** The note on the row of a group; '' for a single row and a series, which words its dates instead. */
export function groupNote<T extends { road: string | null }>(group: ListGroup<T>): string {
  const n = group.members.length;
  if (group.kind === 'sections') return `${n} wegvakken`;
  return group.kind === 'parts' ? partsNote(n, group.lead.road !== null) : '';
}
