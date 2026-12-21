/**
 * A page shown inside another site's page (ui/frame.ts) gets one slim line at the top that invites
 * the company to ask for a version for its own area, and tells the counter (infra/embeds) which
 * site it stands in. Nothing else changes: the page itself works as always, without ads
 * (ui/ads.ts asks ui/frame.ts too). The line stands in the flow above the top bar; on the map its
 * height is taken off the map stage (`--embed-bar-h`, app.css) so the map still fits the frame.
 */
import site from '../../site.config.json';
import { embedPing, readFrame } from './frame';

/** The counter: a Cloudflare Worker on this path of the www host (infra/embeds/wrangler.toml). */
export const EMBED_PING_PATH = '/api/ingesloten';
const BAR_VAR = '--embed-bar-h';

/** Sends the report without delaying anything; a failure only costs one count. */
export function sendEmbedPing(body: string): void {
  try {
    if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(EMBED_PING_PATH, body)) return;
    void fetch(EMBED_PING_PATH, { method: 'POST', body, keepalive: true }).catch(() => undefined);
  } catch {
    // Counting is a nicety: the page must work without it.
  }
}

function buildBar(): HTMLElement {
  const bar = document.createElement('aside');
  bar.className = 'embed-bar';
  bar.setAttribute('aria-label', 'Over deze kaart');
  const text = document.createElement('span');
  text.textContent = 'Staat dit op jullie intranet of site? Wij maken graag een versie voor jullie werkgebied: ';
  const mail = document.createElement('a');
  mail.href = `mailto:${site.contactEmail}?subject=${encodeURIComponent('Wegwerkzaamheden voor ons werkgebied')}`;
  mail.textContent = site.contactEmail;
  mail.target = '_blank';
  mail.rel = 'noopener';
  bar.append(text, mail);
  return bar;
}

/** Keeps `--embed-bar-h` equal to the line's height, which grows when the text wraps in a narrow frame. */
function publishHeight(bar: HTMLElement): void {
  const root = document.documentElement;
  const update = (): void => root.style.setProperty(BAR_VAR, `${bar.offsetHeight}px`);
  update();
  if (typeof ResizeObserver === 'function') new ResizeObserver(update).observe(bar);
}

/** Call once per page, early in the boot. Does nothing outside a frame or in Google's ad preview. */
export function mountEmbed(): void {
  try {
    const ping = embedPing(readFrame(window), window.location.pathname);
    if (!ping) return;
    document.documentElement.classList.add('is-embedded');
    const bar = buildBar();
    document.body.prepend(bar);
    publishHeight(bar);
    sendEmbedPing(ping);
  } catch (err) {
    console.warn('[wegwerk] insluitregel niet getoond:', err instanceof Error ? err.message : String(err));
  }
}
