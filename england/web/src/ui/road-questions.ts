/**
 * The question block of a road page: "Is the M25 closed today? / tonight? / this weekend? / How
 * long is the M25 closed?", one sentence each, for drivers; place pages ask today, tomorrow, this
 * weekend and the next closure (`placeQuestions`), street pages the road questions for one street
 * (`streetQuestions`). These are the questions people type into a search engine. The build writes
 * the answers into the HTML from the morning's data; the page script replaces them with the live
 * answers (ui/question-block.ts).
 *
 * The sentences come from the same `answerFor` as the answer card, so the block never says
 * "open" next to a card that says "closed". Pure, no DOM.
 */
import { answerFor, type Answer, type AnswerSubject } from '../data/answer';
import type { ForecastItem, When } from '../data/forecast';
import { MS, TONIGHT_END_HOUR, TONIGHT_START_HOUR, timeWindowRange } from '../data/time';
import { DEFAULT_VEHICLE_MODE } from '../data/verdict';
import { esc } from './format';

export interface RoadQuestion {
  /** Road and street: "today" | "tonight" | "weekend" | "howlong"; place: "today" | "tomorrow" | "weekend" | "next". Stable hook for the build, tests and styling. */
  id: string;
  q: string;
  a: string;
}

/** "Tonight" is the same 18:00–06:00 as the /tonight/ page and the map's Tonight chip. */
export const NIGHT_START_HOUR = TONIGHT_START_HOUR;
export const NIGHT_END_HOUR = TONIGHT_END_HOUR;
const LOOKAHEAD_DAYS = 30;

/** The night ahead (or the one in progress before 06:00), from `now` on. */
export function nightWindow(now: number): { from: number; to: number } {
  return timeWindowRange('tonight', now);
}

function isClosure(a: Answer): boolean {
  return a.level === 'dicht' || a.level === 'rijbaan';
}

/** "Closed clockwise between Jct 2 and Jct 3 (Wed 9 Sep 20:00–06:00)." */
function closureTail(a: Answer): string {
  return `${a.headline}${a.timePhrase ? ` (${a.timePhrase})` : ''}.`;
}

/** "The M25" from "the M25"; a street name stays as it is. */
function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The card's answer for a window, for cars. */
function askWindow(items: readonly ForecastItem[], subject: AnswerSubject, w: { from: number; to: number }, now: number, horizonMs?: number): Answer {
  return answerFor(items, DEFAULT_VEHICLE_MODE, { kind: 'window', ...w }, subject, now, horizonMs);
}

/** The card's answer for now and, failing a closure, for the next 30 days. */
function currentAndNext(items: readonly ForecastItem[], subject: AnswerSubject, now: number, horizonMs?: number): { current: Answer; next: () => Answer } {
  const current = answerFor(items, DEFAULT_VEHICLE_MODE, { kind: 'moment', at: now }, subject, now, horizonMs);
  const ahead: When = { kind: 'window', from: now, to: now + LOOKAHEAD_DAYS * MS.day };
  return { current, next: () => answerFor(items, DEFAULT_VEHICLE_MODE, ahead, subject, now, horizonMs) };
}

/** `named`: the road or street as it reads in a sentence, "the M25", "Wyle Cop". */
function windowSentence(a: Answer, named: string, when: string): string {
  if (isClosure(a)) return `Yes. ${closureTail(a)}`;
  if (a.level === 'onbekend' && a.items.length === 0) return `${a.headline}.`;
  if (a.level === 'hinder') return `No, ${named} isn't closed ${when}, but delays are possible.`;
  return `No, nothing is listed that closes ${named} ${when}.`;
}

function howLongSentence(items: readonly ForecastItem[], subject: AnswerSubject, named: string, now: number, horizonMs?: number): string {
  const { current, next } = currentAndNext(items, subject, now, horizonMs);
  if (isClosure(current)) return `${current.headline}: ${current.timePhrase || 'no end date given'}.`;
  const coming = next();
  if (isClosure(coming)) return `${capitalised(named)} isn't closed now. Next closure: ${closureTail(coming)}`;
  return `${capitalised(named)} isn't closed now, and no closure is listed for the next ${LOOKAHEAD_DAYS} days.`;
}

function throughQuestions(items: readonly ForecastItem[], subject: AnswerSubject, named: string, now: number, horizonMs?: number): RoadQuestion[] {
  const ask = (w: { from: number; to: number }): Answer => askWindow(items, subject, w, now, horizonMs);
  return [
    { id: 'today', q: `Is ${named} closed today?`, a: windowSentence(ask(timeWindowRange('today', now)), named, 'today') },
    { id: 'tonight', q: `Is ${named} closed tonight?`, a: windowSentence(ask(nightWindow(now)), named, 'tonight') },
    { id: 'weekend', q: `Is ${named} closed this weekend?`, a: windowSentence(ask(timeWindowRange('weekend', now)), named, 'this weekend') },
    { id: 'howlong', q: `How long is ${named} closed?`, a: howLongSentence(items, subject, named, now, horizonMs) },
  ];
}

export function roadQuestions(items: readonly ForecastItem[], road: string, now: number, horizonMs?: number): RoadQuestion[] {
  return throughQuestions(items, { kind: 'road', name: road }, `the ${road}`, now, horizonMs);
}

/**
 * The same four questions for one street (pages/street.ts): "Is Wyle Cop closed today?".
 * `named` is the street as it reads in a sentence, as data/street.ts `streetWithArticle` gives it.
 */
export function streetQuestions(items: readonly ForecastItem[], street: string, named: string, now: number, horizonMs?: number): RoadQuestion[] {
  return throughQuestions(items, { kind: 'street', name: street }, named, now, horizonMs);
}

/** "in Shrewsbury" / "in Kent". */
function placeWhere(subject: AnswerSubject): string {
  return `in ${subject.name}`;
}

function placeWindowSentence(a: Answer, where: string, when: string): string {
  if (isClosure(a)) return `Yes. ${closureTail(a)}`;
  if (a.level === 'onbekend' && a.items.length === 0) return `${a.headline}.`;
  if (a.level === 'hinder') return `No, none are listed ${where} for ${when}, but delays are possible.`;
  return `No, none are listed ${where} for ${when}.`;
}

function nextClosureSentence(items: readonly ForecastItem[], subject: AnswerSubject, now: number, horizonMs?: number): string {
  const { current, next } = currentAndNext(items, subject, now, horizonMs);
  if (isClosure(current)) return `One is in place now: ${closureTail(current)}`;
  const coming = next();
  if (isClosure(coming)) return closureTail(coming);
  return `None is listed ${placeWhere(subject)} for the next ${LOOKAHEAD_DAYS} days.`;
}

/**
 * The question block of an area or place page: what people check before they leave — today,
 * tomorrow, this weekend, and when the next closure starts. Same answers as the card.
 */
export function placeQuestions(items: readonly ForecastItem[], subject: AnswerSubject, now: number, horizonMs?: number): RoadQuestion[] {
  const where = placeWhere(subject);
  const ask = (w: { from: number; to: number }): Answer => askWindow(items, subject, w, now, horizonMs);
  return [
    { id: 'today', q: `Are any roads closed ${where} today?`, a: placeWindowSentence(ask(timeWindowRange('today', now)), where, 'today') },
    { id: 'tomorrow', q: `Are any roads closed ${where} tomorrow?`, a: placeWindowSentence(ask(timeWindowRange('tomorrow', now)), where, 'tomorrow') },
    { id: 'weekend', q: `Are any roads closed ${where} this weekend?`, a: placeWindowSentence(ask(timeWindowRange('weekend', now)), where, 'this weekend') },
    { id: 'next', q: `When is the next road closure ${where}?`, a: nextClosureSentence(items, subject, now, horizonMs) },
  ];
}

/** Inner HTML of `#road-questions`; `stamp` says which data it describes ("as of Mon 20 Oct 06:41"). */
export function renderRoadQuestions(questions: readonly RoadQuestion[], stamp: string): string {
  const rows = questions
    .map((x) => `<div class="road-questions__item" data-q="${esc(x.id)}"><dt>${esc(x.q)}</dt><dd>${esc(x.a)}</dd></div>`)
    .join('');
  return `<dl class="road-questions__list">${rows}</dl><p class="road-questions__meta">For drivers · ${esc(stamp)}</p>`;
}
