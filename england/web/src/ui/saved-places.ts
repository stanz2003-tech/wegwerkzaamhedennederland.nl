/**
 * "Save this place" and "Your places" in the page (data/saved-places.ts has the rules).
 *
 * The button sits in the head of road, area, place, street and region pages (templates); the row under
 * the crumbs of every text page and in the map's panel. The head's inline script already gave the
 * row its room when there were saved places (`:root[data-saved]`); this fills it, and keeps that
 * attribute right after a click. Names and links are set with textContent and a checked href.
 */
import { chipClass, isSaved, otherSaved, parseSaved, SAVED_KEY, serializeSaved, toggleSaved, type SavedPlace } from '../data/saved-places';
import { showToast } from './toast';

/** This page's address with its trailing slash ("/road/m25/"), also when it was opened as "/road/m25". */
function pagePath(): string {
  return window.location.pathname.replace(/\/?$/, '/');
}

function readSaved(): SavedPlace[] {
  try {
    return parseSaved(window.localStorage.getItem(SAVED_KEY));
  } catch {
    return [];
  }
}

function writeSaved(list: readonly SavedPlace[]): boolean {
  try {
    window.localStorage.setItem(SAVED_KEY, serializeSaved(list));
    return true;
  } catch {
    // Storage may be blocked (private window, cleared site data): nothing is saved then.
    return false;
  }
}

/** Fill "Your places" with every saved place but this page; without any, the row is hidden. */
export function renderSavedRow(list: readonly SavedPlace[] = readSaved()): void {
  const others = otherSaved(list, pagePath());
  const root = document.documentElement;
  if (others.length > 0) root.dataset.saved = String(others.length);
  else delete root.dataset.saved;
  const ul = document.querySelector<HTMLUListElement>('#saved-places [data-saved-list]');
  if (!ul) return;
  ul.replaceChildren(
    ...others.map((p) => {
      const a = document.createElement('a');
      a.className = chipClass(p);
      a.href = p.href;
      a.textContent = p.name;
      const li = document.createElement('li');
      li.append(a);
      return li;
    }),
  );
}

export const SAVE_LABEL = 'Save this place';
export const SAVED_LABEL = 'Saved';

/** The toast after a click: where the place now shows, or that it is gone. */
export function savedToast(name: string, saved: boolean): string {
  return saved ? `${name} is now in Your places, at the top of every page and on the map.` : `${name} is no longer saved.`;
}

function showState(button: HTMLButtonElement, saved: boolean): void {
  button.setAttribute('aria-pressed', saved ? 'true' : 'false');
  const label = button.querySelector('[data-save-label]');
  if (label) label.textContent = saved ? SAVED_LABEL : SAVE_LABEL;
}

/** The row on every page, and the button where the page has one. */
export function mountSavedPlaces(): void {
  renderSavedRow();
  const button = document.querySelector<HTMLButtonElement>('[data-save-place]');
  if (!button) return;
  const name = button.dataset.name ?? '';
  const place: SavedPlace = { href: pagePath(), name, ...(button.dataset.badge ? { badge: button.dataset.badge } : {}) };
  showState(button, isSaved(readSaved(), place.href));
  button.addEventListener('click', () => {
    const next = toggleSaved(readSaved(), place);
    if (!writeSaved(next)) {
      showToast("Saving doesn't work in this browser, for example in a private window.", 'error');
      return;
    }
    const saved = isSaved(next, place.href);
    showState(button, saved);
    renderSavedRow(next);
    showToast(savedToast(name, saved));
  });
}
