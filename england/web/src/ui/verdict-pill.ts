/**
 * Verdict pill (list items, legend, day strip) and the verdict banner at the top of the detail
 * view. Colours come from the `--v-*` tokens (append-only block in tokens.css).
 */
import { VERDICT_META, type Verdict, type VerdictLevel } from '../data/verdict';
import { esc } from './format';
import { ICONS } from './icons';

export interface PillOptions {
  size?: 'sm' | 'md' | 'lg';
  /** Override the label (e.g. the short legend wording). */
  label?: string;
}

/**
 * The mark before the label. "Road closed" and "Closed in one direction" are red and orange-red,
 * which look alike to many colour-blind readers, so they also differ in shape: a cross for "Road
 * closed", the barrier stripe in the dot for one direction (components.css). Decorative; the
 * label says it.
 */
export function pillMark(level: VerdictLevel): string {
  if (level === 'dicht') return `<span class="vpill__icon" aria-hidden="true">${ICONS.x}</span>`;
  return '<span class="vpill__dot" aria-hidden="true"></span>';
}

export function renderVerdictPill(v: Pick<Verdict, 'level' | 'label'>, opts: PillOptions = {}): string {
  const meta = VERDICT_META[v.level];
  const size = opts.size ?? 'md';
  return `<span class="vpill vpill--${v.level} vpill--${size}" style="--vpill-color: var(${meta.color})">${pillMark(v.level)}${esc(opts.label ?? v.label)}</span>`;
}

/**
 * "Road closed · towards Dartford · until Sat 3 Oct 10:00" as a full-width banner. `extra` lines
 * are appended after the verdict detail (the time phrase, the period pattern). `kicker` names who
 * and when the verdict is for ("For drivers · Wed 21 Oct 12:00") when that is not simply "now".
 * `meaning` is one plain sentence under it ("Only the entry slip road is closed. The M20 itself
 * is open").
 */
export function renderVerdictBanner(v: Verdict, extra: readonly string[] = [], kicker = '', meaning = ''): string {
  const meta = VERDICT_META[v.level];
  const parts = [v.detail, ...extra].filter((p): p is string => typeof p === 'string' && p.trim() !== '');
  return `<div class="vbanner vbanner--${v.level}" style="--vpill-color: var(${meta.color})" role="status">
      ${kicker ? `<p class="vbanner__kicker">${esc(kicker)}</p>` : ''}
      <p class="vbanner__label">${esc(v.label)}</p>
      ${parts.length ? `<p class="vbanner__detail">${parts.map((p) => esc(p)).join(' <span aria-hidden="true">·</span> ')}</p>` : ''}
      ${meaning ? `<p class="vbanner__meaning">${esc(meaning)}</p>` : ''}
    </div>`;
}
