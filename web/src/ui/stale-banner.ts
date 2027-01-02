/**
 * The warning above the answer when the data is not current ("stale" = older than
 * STALE_AFTER_MINUTES, or no data at all). The topbar pill alone was a coloured dot on a phone,
 * while the answer card kept saying "nu" over data that could be hours old: a closure that started
 * since then was simply missing. This banner says what that means for the driver.
 *
 * It is the one `role="status"` for the data state (the pill is not a live region), so a screen
 * reader hears it once. Used by the map panel (main.ts) and the pages (page-boot.ts).
 */
import { toMs } from '../data/time';
import { esc } from './format';
import { ICONS } from './icons';
import { liveTimeLabel, STALE_AFTER_MINUTES, type LiveStatus } from './topbar';

/** What a page shows of this moment: the answer, a list, or the openings of a bridge in a street. The warning goes above the first. */
export const BLOCKS_OF_NOW = '#entity-forecast, .list-page, .entity-live';

/** Without any data a list and the openings of a bridge say so themselves, in the place of their rows; only the answer needs it above. */
export function blocksToWarn(kind: LiveStatus['kind']): string {
  return kind === 'error' ? '#entity-forecast' : BLOCKS_OF_NOW;
}

/** The banner sentence for a status, or null when there is nothing to warn about. */
export function staleBannerText(status: LiveStatus, now = Date.now()): string | null {
  if (status.kind === 'stale') {
    return `We krijgen sinds ${liveTimeLabel(toMs(status.generated), now)} geen nieuwe gegevens. Files en ongelukken van nu zie je misschien niet. Let op de borden langs de weg.`;
  }
  if (status.kind === 'error') {
    return 'We krijgen nu geen gegevens binnen. Files, ongelukken en afsluitingen van nu zie je misschien niet. Let op de borden langs de weg.';
  }
  return null;
}

/**
 * What a page says that was left open and is looked at again: its answer ("nu") and its list are of the
 * moment it was opened. Not "geen nieuwe gegevens", because the site has them; null while it is fresh.
 */
export function oldPageText(generated: string | null | undefined, openedAt: number, now = Date.now()): string | null {
  if (now - openedAt < STALE_AFTER_MINUTES * 60_000) return null;
  const from = toMs(generated);
  return `Deze pagina is van ${liveTimeLabel(Number.isFinite(from) ? from : openedAt, now)}. Wat er daarna is veranderd, zie je nog niet.`;
}

/**
 * Shows that in `host`, with a button that loads the page again. The reader does that: a page that
 * loads itself again would ask for new ads that nobody asked for.
 */
export function renderOldPage(host: HTMLElement, text: string, renew: () => void): void {
  host.hidden = false;
  if (host.dataset.staleText === text) return;
  host.dataset.staleText = text;
  host.innerHTML = `<div class="banner banner--warn stale-banner" role="status">${ICONS.circleAlert}<p class="banner__title">${esc(text)}</p><button type="button" class="btn btn--secondary" data-renew>Vernieuwen</button></div>`;
  host.querySelector<HTMLButtonElement>('[data-renew]')?.addEventListener('click', renew);
}

/** Shows the banner in `host` for stale / error and hides the host otherwise. */
export function renderStaleBanner(host: HTMLElement, status: LiveStatus, now = Date.now()): void {
  const text = staleBannerText(status, now);
  if (text === null) {
    host.hidden = true;
    host.replaceChildren();
    delete host.dataset.staleText;
    return;
  }
  host.hidden = false;
  // Rewrite only on change: replacing an identical live region would announce it again on every
  // 90-second refresh.
  if (host.dataset.staleText === text) return;
  host.dataset.staleText = text;
  host.innerHTML = `<div class="banner banner--warn stale-banner" role="status">${ICONS.circleAlert}<p class="banner__title">${esc(text)}</p></div>`;
}
