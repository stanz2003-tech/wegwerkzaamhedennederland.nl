/**
 * The question block of a road page: "Is de A2 vandaag dicht? / vannacht? / dit weekend? / hoe
 * lang nog?", one sentence each, for cars; place pages ask today, tomorrow, the weekend and the
 * next closure (`placeQuestions`). These are the questions people type into Google
 * ("Mensen vragen ook", docs/groei-onderzoek-2026-10.md 4.8). The build writes the answers into
 * the HTML from the morning's data; the page script replaces them with the live answers.
 *
 * The sentences come from the same `answerFor` as the answer card, so the block never says
 * "open" next to a card that says "dicht". Pure, no DOM.
 */
import { answerFor, type Answer, type AnswerSubject } from '../data/answer';
import type { ForecastItem, When } from '../data/forecast';
import { MS, timeWindowRange, zonedParts, zonedToMs } from '../data/time';
import { esc } from './format';

export interface RoadQuestion {
  /** "vandaag" | "vannacht" | "weekend" | "hoelang": stable hook for tests and styling. */
  id: string;
  q: string;
  a: string;
}

/** "Vannacht" runs from 21:00 to 06:00: most night closures fall inside it. */
export const NIGHT_START_HOUR = 21;
export const NIGHT_END_HOUR = 6;
const LOOKAHEAD_DAYS = 30;

/** The night ahead (or the one in progress before 06:00), from `now` on. */
export function nightWindow(now: number): { from: number; to: number } {
  const p = zonedParts(now);
  if (p.hour < NIGHT_END_HOUR) return { from: now, to: zonedToMs(p.year, p.month, p.day, NIGHT_END_HOUR) - 1 };
  const from = zonedToMs(p.year, p.month, p.day, NIGHT_START_HOUR);
  return { from: Math.max(from, now), to: zonedToMs(p.year, p.month, p.day + 1, NIGHT_END_HOUR) - 1 };
}

function isClosure(a: Answer): boolean {
  return a.level === 'dicht' || a.level === 'rijbaan';
}

/** "Ja. Rijbaan dicht bij Gorinchem, richting Utrecht (tot za 3 okt 10:00)." */
function closedSentence(a: Answer): string {
  return `Ja. ${a.headline}${a.timePhrase ? ` (${a.timePhrase})` : ''}.`;
}

/** `named`: the road or street as it reads in a sentence, "de A2", "het Koningsplein". */
function windowSentence(a: Answer, named: string, when: string): string {
  if (isClosure(a)) return closedSentence(a);
  if (a.level === 'onbekend' && a.items.length === 0) return `${a.headline}.`;
  if (a.level === 'hinder') return `Nee, ${named} is ${when} niet dicht, maar er is wel hinder gemeld.`;
  return `Nee, voor ${when} is op ${named} geen afsluiting gemeld.`;
}

function howLongSentence(items: readonly ForecastItem[], subject: AnswerSubject, named: string, now: number, horizonMs?: number): string {
  const current = answerFor(items, 'auto', { kind: 'moment', at: now }, subject, now, horizonMs);
  if (isClosure(current)) {
    return `${current.headline}: ${current.timePhrase || 'einde niet opgegeven'}.`;
  }
  const ahead: When = { kind: 'window', from: now, to: now + LOOKAHEAD_DAYS * MS.day };
  const next = answerFor(items, 'auto', ahead, subject, now, horizonMs);
  if (isClosure(next)) {
    return `Nu is ${named} niet dicht. Eerstvolgende afsluiting: ${next.headline}${next.timePhrase ? ` (${next.timePhrase})` : ''}.`;
  }
  return `Nu is ${named} niet dicht, en voor de komende ${LOOKAHEAD_DAYS} dagen is geen afsluiting gemeld.`;
}

/**
 * The closure of today again, said once: "Ja, dezelfde afsluiting als vandaag (tot do 10 sep
 * 04:00)." with only the time when it differs; null when `a` is another answer. On 2026-12-21 the
 * same closure sentence stood six times on one page (card, weekend line, four answers).
 */
function sameAsToday(a: Answer, today: Answer): string | null {
  if (!isClosure(a) || !isClosure(today) || a.headline !== today.headline) return null;
  const time = a.timePhrase && a.timePhrase !== today.timePhrase ? ` (${a.timePhrase})` : '';
  return `Ja, dezelfde afsluiting als vandaag${time}.`;
}

function throughQuestions(items: readonly ForecastItem[], subject: AnswerSubject, named: string, now: number, horizonMs?: number): RoadQuestion[] {
  const ask = (w: { from: number; to: number }): Answer => answerFor(items, 'auto', { kind: 'window', ...w }, subject, now, horizonMs);
  const today = ask(timeWindowRange('vandaag', now));
  const say = (a: Answer, when: string): string => sameAsToday(a, today) ?? windowSentence(a, named, when);
  return [
    { id: 'vandaag', q: `Is ${named} vandaag dicht?`, a: windowSentence(today, named, 'vandaag') },
    { id: 'vannacht', q: `Is ${named} vannacht dicht?`, a: say(ask(nightWindow(now)), 'vannacht') },
    { id: 'weekend', q: `Is ${named} dit weekend dicht?`, a: say(ask(timeWindowRange('weekend', now)), 'dit weekend') },
    { id: 'hoelang', q: `Hoe lang is ${named} nog dicht?`, a: howLongSentence(items, subject, named, now, horizonMs) },
  ];
}

export function roadQuestions(items: readonly ForecastItem[], road: string, now: number, horizonMs?: number): RoadQuestion[] {
  return throughQuestions(items, { kind: 'road', name: road }, `de ${road}`, now, horizonMs);
}

/**
 * The same four questions for one street (pages/street.ts): "Is de Nedereindseweg vandaag dicht?".
 * `named` is the street with its article and place, as data/street.ts `streetWithArticle` gives it.
 */
export function streetQuestions(items: readonly ForecastItem[], street: string, named: string, now: number, horizonMs?: number): RoadQuestion[] {
  return throughQuestions(items, { kind: 'straat', name: street }, named, now, horizonMs);
}

/** "in Mildam" / "in de gemeente Utrecht". */
function placeWhere(subject: AnswerSubject): string {
  return subject.kind === 'gemeente' ? `in de gemeente ${subject.name}` : `in ${subject.name}`;
}

function placeWindowSentence(a: Answer, where: string, when: string): string {
  if (isClosure(a)) return closedSentence(a);
  if (a.level === 'onbekend' && a.items.length === 0) return `${a.headline}.`;
  if (a.level === 'hinder') return `Nee, ${where} is ${when} geen weg dicht, maar er is wel hinder gemeld.`;
  return `Nee, voor ${when} is ${where} geen afsluiting gemeld.`;
}

/**
 * The next closure: when one runs now, the first one that starts after it, so the answer adds what
 * "vandaag" did not say instead of repeating it.
 */
function nextClosureSentence(items: readonly ForecastItem[], subject: AnswerSubject, now: number, horizonMs?: number): string {
  const current = answerFor(items, 'auto', { kind: 'moment', at: now }, subject, now, horizonMs);
  const tail = (a: Answer): string => `${a.headline}${a.timePhrase ? ` (${a.timePhrase})` : ''}.`;
  const ahead: When = { kind: 'window', from: now, to: now + LOOKAHEAD_DAYS * MS.day };
  if (isClosure(current)) {
    const later = items.filter((x) => Date.parse(x.f.properties.start ?? '') > now);
    const next = answerFor(later, 'auto', ahead, subject, now, horizonMs);
    return isClosure(next)
      ? `Er is nu al een afsluiting (zie vandaag). Daarna: ${tail(next)}`
      : `Er is nu al een afsluiting (zie vandaag); voor de komende ${LOOKAHEAD_DAYS} dagen is daarna geen nieuwe gemeld.`;
  }
  const next = answerFor(items, 'auto', ahead, subject, now, horizonMs);
  if (isClosure(next)) return tail(next);
  return `Voor de komende ${LOOKAHEAD_DAYS} dagen is ${placeWhere(subject)} geen afsluiting gemeld.`;
}

/**
 * The question block of a gemeente or woonplaats page: what people check before they leave —
 * today, tomorrow, the weekend, and when the next closure starts. Same answers as the card.
 */
export function placeQuestions(items: readonly ForecastItem[], subject: AnswerSubject, now: number, horizonMs?: number): RoadQuestion[] {
  const where = placeWhere(subject);
  const ask = (w: { from: number; to: number }): Answer => answerFor(items, 'auto', { kind: 'window', ...w }, subject, now, horizonMs);
  const today = ask(timeWindowRange('vandaag', now));
  const say = (a: Answer, when: string): string => sameAsToday(a, today) ?? placeWindowSentence(a, where, when);
  return [
    { id: 'vandaag', q: `Is er vandaag een weg dicht ${where}?`, a: placeWindowSentence(today, where, 'vandaag') },
    { id: 'morgen', q: `Is er morgen een weg dicht ${where}?`, a: say(ask(timeWindowRange('morgen', now)), 'morgen') },
    { id: 'weekend', q: `Is er dit weekend een weg dicht ${where}?`, a: say(ask(timeWindowRange('weekend', now)), 'dit weekend') },
    { id: 'volgende', q: `Wanneer is de eerstvolgende afsluiting ${where}?`, a: nextClosureSentence(items, subject, now, horizonMs) },
  ];
}

/** Inner HTML of `#road-questions`; `stamp` says which data it describes ("stand van ma 20 okt 06:41"). */
export function renderRoadQuestions(questions: readonly RoadQuestion[], stamp: string): string {
  const rows = questions
    .map((x) => `<div class="road-questions__item" data-q="${esc(x.id)}"><dt>${esc(x.q)}</dt><dd>${esc(x.a)}</dd></div>`)
    .join('');
  return `<dl class="road-questions__list">${rows}</dl><p class="road-questions__meta">Voor auto's · ${esc(stamp)}</p>`;
}
