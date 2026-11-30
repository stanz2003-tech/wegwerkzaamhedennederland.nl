/**
 * Replaces the build's answers in `#road-questions` ("Is de A2 vandaag dicht?", "Is er morgen een
 * weg dicht in Mildam?") with the live ones, on road and place pages alike, and the weekend answer
 * in the line under the answer card with it.
 */
import type { Meta } from '../data/types';
import { fmtDayTime } from './format';
import { renderRoadQuestions, type RoadQuestion } from './road-questions';

export function updateQuestionBlock(questions: (now: number) => RoadQuestion[], meta: Meta | null): void {
  const section = document.getElementById('road-questions');
  const body = document.getElementById('road-questions-body');
  // Only where the build wrote the block: appearing late it would push the page below it down.
  if (!section || !body || section.hidden) return;
  const now = Date.now();
  const generated = meta ? Date.parse(meta.generated) : Number.NaN;
  const stamp = `stand van ${fmtDayTime(Number.isFinite(generated) ? generated : now)}`;
  const list = questions(now);
  body.innerHTML = renderRoadQuestions(list, stamp);
  // The same weekend answer in the line under the answer card (templates/road.html, place.html).
  const weekend = list.find((q) => q.id === 'weekend');
  const line = document.querySelector<HTMLElement>('[data-weekend-answer]');
  if (weekend && line) line.textContent = weekend.a;
}
