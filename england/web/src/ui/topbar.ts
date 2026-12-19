/**
 * Top bar: theme toggle, mobile menu and live pill.
 * Used by main.ts and every generated page (`mountTopbar()` + `hydrateLivePill()`).
 *
 * It once carried category counters: a coloured dot and a bare number, meaningless without
 * colour and read by a screen reader as links named after the number. A count answers nobody's
 * "Can I get through?", so they are gone.
 */
import { loadMeta } from '../data/load';
import { ageMinutes, startOfDay, toMs } from '../data/time';
import type { Meta } from '../data/types';
import { asOfLabel, esc, fmtDay, fmtDayTime, fmtTime } from './format';
import { ICONS } from './icons';
import { currentTheme, onThemeChange, toggleTheme } from './theme';

export type LiveStatus =
  | { kind: 'loading' }
  | { kind: 'ok'; generated: string }
  | { kind: 'stale'; generated: string }
  | { kind: 'error' };

/**
 * The pipeline publishes every 20 minutes (Data England, docs/spec.md): one late run is a hiccup,
 * data older than half an hour is worth a warning.
 */
export const STALE_AFTER_MINUTES = 30;

/**
 * When the data on screen is from: the run that wrote it (`meta.generated`). A source that failed
 * in that run (`meta.sources.*.ok === false`) does not make the data look old: the run kept that
 * source's last good items, and the source notes say so where it matters.
 */
export function liveDataTime(meta: Meta): string {
  return meta.generated;
}

export function liveStatusFromMeta(meta: Meta, now = Date.now()): LiveStatus {
  const generated = liveDataTime(meta);
  const age = ageMinutes(generated, now);
  if (Number.isNaN(age)) return { kind: 'error' };
  return age > STALE_AFTER_MINUTES ? { kind: 'stale', generated } : { kind: 'ok', generated };
}

/**
 * When the data is from: "20:17" today, "Wed 23 Sep 21:31" otherwise. A bare clock time for data
 * from five days ago read as "a few minutes late".
 */
export function liveTimeLabel(ms: number, now = Date.now()): string {
  return startOfDay(ms) === startOfDay(now) ? fmtTime(ms) : fmtDayTime(ms);
}

/** The "data from …" label for the answer card while the data is stale; undefined otherwise. */
export function staleDataLabel(status: LiveStatus, now = Date.now()): string | undefined {
  return status.kind === 'stale' ? liveTimeLabel(toMs(status.generated), now) : undefined;
}

export interface Topbar {
  root: HTMLElement;
  setLive(status: LiveStatus): void;
}

/**
 * The pill: full text on wide screens, and on phones a short visible text for the two states a
 * driver must notice (stale, error) — a coloured dot alone told nobody anything on a touch screen
 * and nothing at all to colour-blind readers. Those states also swap the dot for an alert icon.
 * The full text stays in the DOM (visually hidden on phones), so a screen reader reads it once;
 * the short text is aria-hidden. The pill is not a live region: the warning banner above the
 * answer (ui/stale-banner.ts) is the one place a stale state is announced.
 */
function renderLive(el: HTMLElement, status: LiveStatus): void {
  el.hidden = false;
  el.dataset.state = status.kind;
  let text: string;
  let short = '';
  let shortTime = '';
  let title: string;
  switch (status.kind) {
    case 'loading':
      text = 'Loading…';
      title = 'Loading the latest data';
      break;
    case 'ok': {
      const ms = toMs(status.generated);
      text = `Updated ${liveTimeLabel(ms)}`;
      title = asOfLabel(ms);
      break;
    }
    case 'stale': {
      const ms = toMs(status.generated);
      const now = Date.now();
      text = `Data from ${liveTimeLabel(ms, now)}`;
      // "Old · 20:17": the phone topbar has ~100 px for the pill next to brand, theme and menu.
      // Below 375 px only "Old" and the icon remain (chrome.css); the banner above the answer
      // says it in full.
      short = 'Old';
      shortTime = startOfDay(ms) === startOfDay(now) ? fmtTime(ms) : fmtDay(ms).replace(/^\S+\s/, '');
      title = `${asOfLabel(ms, now)}. Nothing newer has come in since, so what you see may be out of date.`;
      break;
    }
    case 'error':
      text = 'Data unavailable right now';
      short = 'No data';
      title = 'The data could not be loaded';
      break;
  }
  const alert = status.kind === 'stale' || status.kind === 'error';
  const mark = alert ? `<span class="live__icon" aria-hidden="true">${ICONS.circleAlert}</span>` : '<span class="live__dot" aria-hidden="true"></span>';
  el.innerHTML = `${mark}<span class="live__text">${esc(text)}</span>${short ? `<span class="live__short" aria-hidden="true">${esc(short)}${shortTime ? `<span class="live__short-time"> · ${esc(shortTime)}</span>` : ''}</span>` : ''}`;
  el.title = title;
  el.removeAttribute('role');
}

function wireThemeToggle(root: HTMLElement): void {
  const btn = root.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  if (!btn) return;
  const render = (): void => {
    const theme = currentTheme();
    btn.innerHTML = theme === 'dark' ? ICONS.sun : ICONS.moon;
    btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    btn.title = btn.getAttribute('aria-label') ?? '';
    btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
  };
  btn.addEventListener('click', () => {
    toggleTheme();
  });
  onThemeChange(render);
  render();
}

function wireMenu(root: HTMLElement): void {
  const btn = root.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const nav = root.querySelector<HTMLElement>('[data-nav]');
  if (!btn || !nav) return;
  btn.innerHTML = ICONS.menu;
  const close = (): void => {
    root.classList.remove('is-menu-open');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = ICONS.menu;
  };
  btn.addEventListener('click', () => {
    const open = root.classList.toggle('is-menu-open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.innerHTML = open ? ICONS.x : ICONS.menu;
    if (open) nav.querySelector<HTMLAnchorElement>('a')?.focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root.classList.contains('is-menu-open')) {
      close();
      btn.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (root.classList.contains('is-menu-open') && e.target instanceof Node && !root.contains(e.target)) close();
  });
}

function markCurrentNav(root: HTMLElement): void {
  const path = window.location.pathname.replace(/index\.html$/, '');
  root.querySelectorAll<HTMLAnchorElement>('[data-nav] a').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    const isCurrent = href === '/' ? path === '/' : path.startsWith(href);
    if (isCurrent) a.setAttribute('aria-current', 'page');
  });
}

export function mountTopbar(): Topbar {
  const root = document.querySelector<HTMLElement>('[data-topbar]');
  if (!root) throw new Error('Topbar markup ([data-topbar]) is missing');
  wireThemeToggle(root);
  wireMenu(root);
  markCurrentNav(root);
  const live = root.querySelector<HTMLElement>('[data-live]');

  return {
    root,
    setLive(status) {
      if (live) renderLive(live, status);
    },
  };
}

/** For generated pages: fetch meta.json and fill the live pill; never throws. */
export async function hydrateLivePill(topbar: Topbar): Promise<Meta | null> {
  topbar.setLive({ kind: 'loading' });
  try {
    const meta = await loadMeta();
    topbar.setLive(liveStatusFromMeta(meta));
    return meta;
  } catch {
    topbar.setLive({ kind: 'error' });
    return null;
  }
}
