/**
 * The agenda (data/agenda.ts) as HTML, under the answer card: a small heading that is the question
 * people type, and one line per row. The build writes the same markup as the page script.
 */
import { agendaRows, type AgendaRow } from '../data/agenda';
import type { AnswerSubject } from '../data/answer';
import { crossingAround } from '../data/crossing';
import type { ForecastItem } from '../data/forecast';
import { VERDICT_META, type VehicleMode } from '../data/verdict';
import { esc } from './format';

export interface AgendaInput {
  items: readonly ForecastItem[];
  mode: VehicleMode;
  subject: AnswerSubject;
  now: number;
  /** `Meta.horizon.until` in ms, when known. */
  horizonMs?: number | undefined;
  /** The bridge or tunnel of the page, with its article ("de Merwedebrug bij Gorinchem"). */
  crossing?: string | undefined;
}

const FOR_MODE: Record<VehicleMode, string> = { auto: '', vracht: ' voor vrachtverkeer', fiets: ' voor fietsers' };

export function agendaTitle(subject: AnswerSubject, mode: VehicleMode = 'auto', crossing?: string): string {
  if (crossing) return `Afsluitingen ${crossingAround(crossing)}${FOR_MODE[mode]}`;
  return subject.kind === 'road' ? `Wanneer is de ${subject.name} dicht${FOR_MODE[mode]}?` : `Wegafsluitingen in ${subject.name}${FOR_MODE[mode]}`;
}

function rowHtml(row: AgendaRow): string {
  const date = row.date ? ` <span class="agenda__date">${esc(row.date)}</span>` : '';
  const text = row.text.charAt(0).toUpperCase() + row.text.slice(1);
  return `<div class="agenda__row" style="--row-color:var(${VERDICT_META[row.level].color})"><dt>${esc(row.label)}${date}</dt><dd>${esc(text)}</dd></div>`;
}

/** '' without rows, so an empty agenda takes no room. */
export function renderAgenda(rows: readonly AgendaRow[], title: string): string {
  if (rows.length === 0) return '';
  return `<h2 class="agenda__title" id="agenda-title">${esc(title)}</h2><dl class="agenda__list">${rows.map(rowHtml).join('')}</dl>`;
}

/** The agenda of a road, a place or a crossing. A street page has none: its one closure is the card. */
export function agendaHtml({ items, mode, subject, now, horizonMs, crossing }: AgendaInput): string {
  if (subject.kind === 'straat') return '';
  return renderAgenda(agendaRows(items, mode, subject, now, horizonMs), agendaTitle(subject, mode, crossing));
}
