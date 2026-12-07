/**
 * The small card under the map on place and road pages: "Stroom is vannacht het goedkoopst van
 * 03:00 tot 04:00: € 0,17 per kWh", linking to Stan's other site, stroomprijzenperuur.nl
 * (added 2026-12-07 to send that site visitors).
 *
 * The HTML (templates/partials/stroom-tip.html) holds a complete card without numbers. After the
 * page is idle this module reads the other site's open feed and fills in the hour and the price.
 * When the feed is late, missing or malformed nothing changes: the static text stays true.
 */
import { localDateKey, zonedParts } from '../data/time';
import { fmtTime } from './format';

export const STROOM_SITE = 'https://www.stroomprijzenperuur.nl';
export const STROOM_FEED = `${STROOM_SITE}/api/v1/prices-hourly.json`;

/** The feed is small (~6 kB); a slow answer is not worth waiting for. */
const FEED_TIMEOUT_MS = 5000;
/** All-in prices outside this band (EUR/kWh) are a broken feed, not a price to show. */
const MIN_PRICE = -2;
const MAX_PRICE = 5;
/** An hour of tomorrow that starts before this local hour is "vannacht". */
const NIGHT_END_HOUR = 6;
/** From this local hour on, the coming night is "vannacht". */
const TONIGHT_FROM_HOUR = 12;

interface Slot {
  start: number;
  end: number;
  price: number;
}

export interface Tip {
  headline: string;
  href: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The hours of one day of the feed, or null when anything in them is not as documented. */
function daySlots(day: unknown, markup: number): Slot[] | null {
  if (day === null || day === undefined) return [];
  if (!isRecord(day) || !Array.isArray(day.prices)) return null;
  const slots: Slot[] = [];
  for (const p of day.prices) {
    if (!isRecord(p) || typeof p.allIn !== 'number' || typeof p.start !== 'string' || typeof p.end !== 'string') return null;
    const start = Date.parse(p.start);
    const end = Date.parse(p.end);
    if (!Number.isFinite(start) || !(end > start) || !(p.allIn >= MIN_PRICE && p.allIn <= MAX_PRICE)) return null;
    slots.push({ start, end, price: p.allIn + markup });
  }
  return slots;
}

/**
 * The average markup of the suppliers in the feed, the price basis stroomprijzenperuur.nl shows
 * by default, so the card and the page it links to name the same price. 0 when none are listed.
 */
function averageMarkup(suppliers: unknown): number {
  if (!Array.isArray(suppliers)) return 0;
  const markups = suppliers.map((s) => (isRecord(s) ? s.markupInclVat : undefined)).filter((m): m is number => typeof m === 'number' && m >= 0 && m < 1);
  return markups.length ? markups.reduce((a, b) => a + b, 0) / markups.length : 0;
}

/** Cheapest hour that is not over yet; the earliest one on a tie. */
function cheapest(slots: readonly Slot[], now: number): Slot | null {
  let best: Slot | null = null;
  for (const s of slots) {
    if (s.end <= now) continue;
    if (!best || s.price < best.price || (s.price === best.price && s.start < best.start)) best = s;
  }
  return best;
}

/**
 * "nu", "vannacht", "vandaag", "morgennacht" or "morgen". A night hour of the next date is
 * "vannacht" only from the afternoon on (tomorrow's prices come out around 13:00): seen from
 * 01:00 it is a day away, "morgennacht" (review 2026-12-07).
 */
function whenWord(slot: Slot, now: number): string {
  if (slot.start <= now) return 'nu';
  const sameDay = localDateKey(slot.start) === localDateKey(now);
  const night = zonedParts(slot.start).hour < NIGHT_END_HOUR;
  const nowHour = zonedParts(now).hour;
  if (sameDay) return night && nowHour < NIGHT_END_HOUR ? 'vannacht' : 'vandaag';
  if (!night) return 'morgen';
  return nowHour >= TONIGHT_FROM_HOUR ? 'vannacht' : 'morgennacht';
}

/** "€ 0,17" and "€ -0,04" */
function euro(price: number): string {
  const rounded = Math.round(price * 100) / 100;
  return `€ ${rounded.toFixed(2).replace('.', ',').replace(/^-0,00$/, '0,00')}`;
}

/** The card's headline and link for this moment, or null when the feed cannot be trusted. */
export function tipFor(feed: unknown, now: number): Tip | null {
  if (!isRecord(feed)) return null;
  const markup = averageMarkup(feed.suppliers);
  const today = daySlots(feed.today, markup);
  const tomorrow = daySlots(feed.tomorrow, markup);
  if (!today || !tomorrow) return null;
  const slot = cheapest([...today, ...tomorrow], now);
  if (!slot) return null;
  const isTomorrow = localDateKey(slot.start) !== localDateKey(now);
  return {
    headline: `Stroom is ${whenWord(slot, now)} het goedkoopst van ${fmtTime(slot.start)} tot ${fmtTime(slot.end)}: ${euro(slot.price)} per kWh`,
    href: `${STROOM_SITE}/${isTomorrow ? 'morgen/' : ''}`,
  };
}

/** Puts the tip into the card. The card keeps its size: only the headline text changes. */
export function applyTip(card: HTMLAnchorElement, tip: Tip): void {
  const headline = card.querySelector('[data-stroom-tip-headline]');
  if (!headline) return;
  headline.textContent = tip.headline;
  card.href = tip.href;
}

async function loadFeed(): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  try {
    // No cookies and no referrer: the other site learns nothing about which page is being read.
    const res = await fetch(STROOM_FEED, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

/** Runs `job` once the page has loaded and the browser is idle: the card never competes with the answer. */
function whenIdle(job: () => void): void {
  const idle = (): void => {
    // Safari had no requestIdleCallback until recently: fall back to a short timer there.
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(job, { timeout: 4000 });
    else globalThis.setTimeout(job, 1500);
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}

/** Fills in the card on this page, if it has one. Failures only log: the static card stays. */
export function mountStroomTip(): void {
  const card = document.querySelector<HTMLAnchorElement>('[data-stroom-tip]');
  if (!card) return;
  whenIdle(() => {
    loadFeed()
      .then((feed) => {
        const tip = tipFor(feed, Date.now());
        if (tip) applyTip(card, tip);
        else console.warn('[wegwerk] stroomtip: geen bruikbare prijzen in de feed');
      })
      .catch((err: unknown) => {
        console.warn('[wegwerk] stroomtip niet geladen:', err instanceof Error ? err.message : String(err));
      });
  });
}
