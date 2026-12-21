/**
 * What the embed counter accepts (infra/embeds/worker.mjs). A page of the site shown inside another
 * site's page sends `{ host, page }` (web/src/ui/frame.ts `embedPing`): the host of the site around
 * the frame, or "onbekend", and the path of our page. Anything else is refused, so the table only
 * ever holds short, plain values. No IP address, cookie or reader detail is read or kept.
 */

/** Our own pages send the ping; the browser puts their origin on every POST. */
export const ALLOWED_ORIGINS = ['https://www.wegwerkzaamhedennederland.nl'];

/** Reported by a frame whose browser does not name the site around it (ui/frame.ts UNKNOWN_HOST). */
export const UNKNOWN_HOST = 'onbekend';

const HOST_RE = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::\d{1,5})?$/;
const MAX_PAGE = 200;
const OWN_HOST_RE = /(^|\.)wegwerkzaamhedennederland\.nl(:\d+)?$/;

/** `{ host, page }` from a ping, or null when it is not one we count. */
export function parsePing(text, origin) {
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data.host !== 'string' || typeof data.page !== 'string') return null;
  const host = data.host.trim().toLowerCase();
  const page = data.page;
  const hostOk = host === UNKNOWN_HOST || (HOST_RE.test(host) && !OWN_HOST_RE.test(host));
  const pageOk = page.startsWith('/') && page.length <= MAX_PAGE && !/[?#\s]/.test(page);
  return hostOk && pageOk ? { host, page } : null;
}

/** The UTC day a count belongs to, `2026-12-21`. */
export function utcDay(date) {
  return date.toISOString().slice(0, 10);
}
