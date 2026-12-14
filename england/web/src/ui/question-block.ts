/**
 * Replaces the build's answers in `#road-questions` ("Is the M25 closed today?", "Is a road
 * closed in Otley tomorrow?") with the live ones, on road and place pages alike, and the weekend
 * answer in the line under the answer card with it.
 */
import type { Meta } from '../data/types';
import { asOfLabel } from './format';
import { renderRoadQuestions, type RoadQuestion } from './road-questions';

/** "as of Mon 20 Oct 06:41": mid-line, so lower case. */
function stampOf(meta: Meta | null, now: number): string {
  const generated = meta ? Date.parse(meta.generated) : Number.NaN;
  const label = asOfLabel(Number.isFinite(generated) ? generated : now, now);
  return label.charAt(0).toLowerCase() + label.slice(1);
}

export function updateQuestionBlock(questions: (now: number) => RoadQuestion[], meta: Meta | null): void {
  const section = document.getElementById('road-questions');
  const body = document.getElementById('road-questions-body');
  // Only where the build wrote the block: appearing late it would push the page below it down.
  if (!section || !body || section.hidden) return;
  const now = Date.now();
  const list = questions(now);
  body.innerHTML = renderRoadQuestions(list, stampOf(meta, now));
  // The same weekend answer in the line under the answer card (templates/road.html, place.html).
  const weekend = list.find((q) => q.id === 'weekend');
  const line = document.querySelector<HTMLElement>('[data-weekend-answer]');
  if (weekend && line) line.textContent = weekend.a;
}
