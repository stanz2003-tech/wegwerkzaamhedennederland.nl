/**
 * The time parts of the detail view, all relative to the moment the reader chose (`at`), not to
 * "now":
 *   - the "When" block: "On Wed 21 Oct at 12:00: in progress (until the end of Thu 29 Oct)", the
 *     working-time pattern, and for a Street Manager permit "Working hours are not published.";
 *   - "What happens when": one row per stretch of the timeline (rare in England), starting at the
 *     chosen moment;
 *   - the nights of a National Highways closure: "Tonight 20:00 to 06:00", then every night;
 *   - the start–end bar with a marker at the chosen moment ("21 OCT") and a faint NOW tick.
 * Every label comes from `itemVerdict` and ui/format.ts, so no verdict rule is added here.
 */
import { itemVerdict, type ForecastItem } from '../data/forecast';
import { parsePeriods, summarizePeriods, type Period } from '../data/periods';
import { itemInterval, timeWindowBounds, toMs, zonedParts } from '../data/time';
import { parseTimeline, periodsFromTimeline } from '../data/timeline';
import type { ItemDetail, ItemProperties } from '../data/types';
import type { Verdict, VehicleMode } from '../data/verdict';
import { MONTHS_SHORT, clockLabel, dayLabel, endDayLabel, isLondonMidnight, plural } from '../data/words';
import { durationLabel, esc, fmtDayTime, fmtDayTimeYear, fmtPeriodMs, statusAt } from './format';
import { ICONS } from './icons';
import { renderVerdictPill } from './verdict-pill';

/** Rows of "What happens when" shown before "More time slots". */
export const PHASE_ROWS = 6;

/** Nights of a National Highways closure listed before "+ N more". */
export const NIGHT_ROWS = 8;

/** Said for every Street Manager permit: the open data carries no working hours. */
export const NO_HOURS = 'Working hours are not published.';

/** Within a minute counts as the same moment (the panel passes `at = now` for "Now"). */
const SAME_MS = 60_000;

export function isNow(at: number, now: number): boolean {
  return Math.abs(at - now) < SAME_MS;
}

/** "21 OCT": the marker of the chosen moment on the timeline bar. */
function markerDate(ms: number): string {
  const p = zonedParts(ms);
  return `${p.day} ${MONTHS_SHORT[p.month - 1] ?? ''}`.toUpperCase();
}

/** The pattern of the working times, "Mon–Fri 22:00–05:00", from the periods or the timeline. */
function periodPairs(d: ItemDetail | null): readonly (readonly [string, string])[] | undefined {
  if (!d) return undefined;
  const segments = parseTimeline(d.tl);
  return segments.length > 0 ? periodsFromTimeline(segments) : d.periods;
}

/** A Street Manager permit: no working hours in the open data, so it counts for its whole period. */
function hoursNote(p: ItemProperties): string {
  if (!p.id.startsWith('SM-')) return '';
  const what = p.imp === 'dicht' || p.imp === 'rijbaan' ? 'The closure counts' : 'The works count';
  return `<p class="detail__hours">${ICONS.clock}<span>${NO_HOURS} ${what} for the whole period.</span></p>`;
}

/** "When": the status at the chosen moment and, when regular, the working-time pattern. */
export function whenBlock(p: ItemProperties, d: ItemDetail | null, now: number, at: number): string {
  const status = statusAt(p, now, at, d);
  const summary = summarizePeriods(periodPairs(d), at);
  const pattern =
    summary.kind === 'pattern'
      ? `<p class="detail__pattern">${ICONS.clock}<span><strong>${esc(summary.days)} ${esc(summary.from)}–${esc(summary.to)}</strong><br>${esc(plural(summary.count, 'time'))}, from ${esc(fmtDayTime(summary.first))} to ${esc(fmtDayTime(summary.last))}</span></p>`
      : '';
  return `<section class="detail__section detail__when" aria-labelledby="detail-when-h">
      <h3 class="detail__h" id="detail-when-h">When</h3>
      <p class="detail__status detail__status--${status.kind}">${esc(status.text)}</p>
      ${pattern}
      ${hoursNote(p)}
    </section>`;
}

export interface PhaseRow {
  start: number;
  end: number;
  /** null for a gap: no measure in that stretch. */
  verdict: Verdict | null;
}

/** The timeline as rows: back-to-back stretches with the same verdict merged, gaps named. */
export function phaseRows(item: ForecastItem, mode: VehicleMode): PhaseRow[] {
  const rows: PhaseRow[] = [];
  for (const seg of parseTimeline(item.d?.tl)) {
    // +1 ms: the verdict of the stretch itself, not of whatever ends exactly at its start.
    const verdict = itemVerdict(item, mode, seg.start + 1);
    const last = rows[rows.length - 1];
    if (last && last.verdict && Math.abs(seg.start - last.end) < SAME_MS && last.verdict.level === verdict.level && last.verdict.label === verdict.label) {
      last.end = Math.max(last.end, seg.end);
      continue;
    }
    if (last && seg.start - last.end >= SAME_MS) rows.push({ start: last.end, end: seg.start, verdict: null });
    rows.push({ start: seg.start, end: seg.end, verdict });
  }
  return rows;
}

/** "now" or "chosen time", next to the row that holds the chosen moment. */
function chosenMark(at: number, now: number): string {
  return `<span class="phase__mark">${isNow(at, now) ? 'now' : 'chosen time'}</span>`;
}

function phaseRow(r: PhaseRow, at: number, now: number): string {
  const here = r.start <= at && at < r.end;
  const what = r.verdict ? renderVerdictPill(r.verdict, { size: 'sm' }) : '<span class="phase__gap">no measure</span>';
  const mark = here ? chosenMark(at, now) : '';
  return `<li class="phase${here ? ' is-chosen' : ''}"${here ? ' aria-current="true"' : ''}><time datetime="${new Date(r.start).toISOString()}">${esc(fmtPeriodMs(r.start, r.end))}</time><span class="phase__what">${what}${mark}</span></li>`;
}

/**
 * "What happens when": what the measure does when, from the stretch that contains or follows the
 * chosen moment. '' without a timeline.
 */
export function phasesBlock(item: ForecastItem, mode: VehicleMode, now: number, at: number): string {
  const rows = phaseRows(item, mode);
  if (rows.length === 0) return '';
  const from = rows.findIndex((r) => r.end > at);
  const knownUntil = toMs(item.d?.tlTo ?? null);
  const tail = Number.isFinite(knownUntil) ? `<p class="detail__more">After ${esc(fmtDayTime(knownUntil))}: working hours not known yet</p>` : '';
  if (from < 0) {
    return `<section class="detail__section"><h3 class="detail__h">What happens when</h3><p class="detail__more">No more time slots after the chosen time.</p>${tail}</section>`;
  }
  const visible = rows.slice(from);
  const first = visible.slice(0, PHASE_ROWS).map((r) => phaseRow(r, at, now)).join('');
  const rest = visible.slice(PHASE_ROWS);
  const more = rest.length
    ? `<details class="phases__more"><summary>More time slots (${rest.length})</summary><ul class="phases">${rest.map((r) => phaseRow(r, at, now)).join('')}</ul></details>`
    : '';
  return `<section class="detail__section" aria-labelledby="detail-phases-h">
      <h3 class="detail__h" id="detail-phases-h">What happens when</h3>
      <ul class="phases">${first}</ul>
      ${more}
      ${tail}
    </section>`;
}

/** The night of the list that falls in tonight (18:00 to 06:00 London, from `now`), if any. */
export function tonightPeriod(list: readonly Period[], now: number): Period | null {
  const night = timeWindowBounds('tonight', now);
  return list.find((p) => p.start < night.to && p.end > Math.max(night.from, now)) ?? null;
}

/** "Tonight 20:00 to 06:00": the first line about a closure that has a night tonight. */
export function tonightLine(p: Period): string {
  const end = Number.isFinite(p.end) ? clockLabel(p.end) : 'no end time given';
  return `Tonight ${clockLabel(p.start)} to ${end}`;
}

/**
 * The blocks in which the measure applies (National Highways: one per night), from the one around
 * the chosen moment: "Tonight 20:00 to 06:00" first when tonight is one of them, then the nights.
 */
export function periodsBlock(d: ItemDetail, now: number, at: number): string {
  if (parseTimeline(d.tl).length > 0) return '';
  const all = parsePeriods(d.periods);
  const coming = all.filter((p) => p.end > Math.min(at, now));
  if (coming.length === 0) return '';
  const tonight = tonightPeriod(coming, now);
  const shown = coming.slice(0, NIGHT_ROWS);
  const items = shown
    .map((it) => {
      const here = it.start <= at && at < it.end;
      return `<li${here ? ' class="is-chosen" aria-current="true"' : ''}><time datetime="${new Date(it.start).toISOString()}">${esc(fmtPeriodMs(it.start, it.end))}</time>${here ? ` ${chosenMark(at, now)}` : ''}</li>`;
    })
    .join('');
  const more = coming.length - shown.length;
  return `<section class="detail__section detail__nights" aria-labelledby="detail-nights-h">
      <h3 class="detail__h" id="detail-nights-h">Times</h3>
      ${tonight ? `<p class="detail__tonight">${ICONS.clock}<strong>${esc(tonightLine(tonight))}</strong></p>` : ''}
      <ul class="detail__periods">${items}</ul>
      ${more > 0 ? `<p class="detail__more">+ ${more} more</p>` : ''}
    </section>`;
}

function pct(t: number, start: number, end: number): number {
  if (!Number.isFinite(end)) return t >= start ? 100 : 0;
  return Math.round(Math.max(0, Math.min(1, (t - start) / Math.max(end - start, 1))) * 1000) / 10;
}

/** A start on the bar: "Sat 12 Sep 22:00", or "Sat 12 Sep" for a date without a time. */
function barStart(ms: number, now: number): string {
  return isLondonMidnight(ms) ? dayLabel(ms, now) : fmtDayTimeYear(ms, now);
}

/** An end on the bar: "Sat 12 Sep 22:00", or "end of Fri 11 Dec" for a date-only end (never 00:00). */
function barEnd(ms: number, now: number): string {
  return isLondonMidnight(ms) ? `end of ${endDayLabel(ms, now)}` : fmtDayTimeYear(ms, now);
}

/**
 * The start–end bar. The shading runs to now; the marker sits at the chosen moment, labelled with
 * its date ("21 OCT"), and a faint NOW tick keeps today in view. At "Now" it is the one NOW marker.
 */
export function timelineBar(p: ItemProperties, now: number, at: number): string {
  const { start, end } = itemInterval(p);
  const open = !Number.isFinite(end);
  const nowPct = now < start ? 0 : pct(now, start, end);
  // Same wording as the list line: never "5 years" next to "Long-term measure".
  const duration = durationLabel(p, now);
  const state = now < start ? 'upcoming' : !open && now > end ? 'past' : 'active';
  const startLabel = barStart(start, now);
  // An open end is said once, in the status line of "When": the bar shows a dash.
  const endLabel = open ? '–' : barEnd(end, now);
  const chosenInSpan = at >= start && (open || at <= end);
  let markers = '';
  let spoken = '';
  if (isNow(at, now)) {
    if (state === 'active') markers = `<span class="timeline__now" style="left:${nowPct}%"><span>NOW</span></span>`;
  } else {
    const atPct = pct(at, start, end);
    if (state === 'active' && !(open && chosenInSpan)) markers += `<span class="timeline__tick" style="left:${nowPct}%" aria-hidden="true"><span>NOW</span></span>`;
    if (chosenInSpan) {
      markers += `<span class="timeline__now timeline__chosen" style="left:${atPct}%"><span>${esc(markerDate(at))}</span></span>`;
      spoken = `, chosen time ${fmtDayTime(at)}`;
    }
  }
  return `<div class="timeline timeline--${state}" role="img" aria-label="From ${esc(startLabel)}${open ? ', no end date given' : ` to ${esc(endLabel)}`}${esc(spoken)}">
      <div class="timeline__bar"><span class="timeline__elapsed" style="width:${nowPct}%"></span>
        ${markers}
      </div>
      <div class="timeline__labels">
        <span><span class="timeline__k">Start</span><time datetime="${esc(p.start)}">${esc(startLabel)}</time></span>
        <span class="timeline__dur">${esc(duration)}</span>
        <span><span class="timeline__k">End</span>${open ? '<span>–</span>' : `<time datetime="${esc(p.end ?? '')}">${esc(endLabel)}</time>`}</span>
      </div>
    </div>`;
}
