/**
 * Page-level helpers of the map page (/), moved out of main.ts so that file stays about the
 * one question and its state: the "As of …" line, the data-failure notice over the map and the
 * "How to read the map ↓" links. Sharing a notice lives in ui/share.ts.
 */
import { toMs } from '../data/time';
import type { Meta } from '../data/types';
import { asOfLabel, esc } from './format';
import { ICONS } from './icons';

/** The id of the text section under the map (index.html) the explainer links scroll to. */
export const EXPLAINER_ID = 'about-the-map';

/**
 * "As of Mon 23 Nov 14:10." under the map. The count tiles are gone: they clashed with the
 * numbers for the chosen moment and answered nothing.
 */
export function renderUpdatedLine(m: Meta): void {
  const updated = document.querySelector<HTMLElement>('[data-home-updated]');
  const label = asOfLabel(toMs(m.generated));
  if (updated && label) updated.textContent = `${label}.`;
}

/** The notice over the map when the data could not be loaded, with a retry button. */
export function showMapNotice(el: HTMLElement, message: string, onRetry: () => void): void {
  el.hidden = false;
  el.classList.add('is-visible');
  el.setAttribute('role', 'alert');
  el.innerHTML = `<p class="map__notice-title">The data could not be loaded.</p>
    <p>${esc(message)}</p>
    <button type="button" class="btn btn--primary" data-retry>${ICONS.refreshCw}<span>Try again</span></button>`;
  el.querySelector('[data-retry]')?.addEventListener('click', onRetry);
}

export function clearMapNotice(el: HTMLElement): void {
  el.hidden = true;
  el.classList.remove('is-visible');
  el.removeAttribute('role');
  el.innerHTML = '';
}

/** Every "How to read the map ↓" link scrolls to the text section and focuses its heading. */
export function wireExplainerLinks(reducedMotion: boolean): void {
  const scrollToExplainer = (): void => {
    const target = document.getElementById(EXPLAINER_ID);
    if (!target) return;
    target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    target.querySelector<HTMLElement>('h2, h1')?.focus({ preventScroll: true });
  };
  document.querySelectorAll<HTMLElement>('[data-scroll-explainer]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      scrollToExplainer();
    });
  });
}
