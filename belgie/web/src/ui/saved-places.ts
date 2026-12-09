/**
 * "Bewaar deze plek" and "Jouw plekken" in the page (data/saved-places.ts has the rules).
 *
 * The button sits in the head of road, place, bridge and tunnel pages (templates); the row under
 * the crumbs of every text page and in the map's panel. The head's inline script already gave the
 * row its room when there were saved places (`:root[data-saved]`); this fills it, and keeps that
 * attribute right after a click. Names and links are set with textContent and a checked href.
 */
import { chipClass, isSaved, otherSaved, parseSaved, SAVED_KEY, serializeSaved, toggleSaved, type SavedPlace } from '../data/saved-places';
import { showToast } from './toast';

/** This page's address with its trailing slash ("/weg/a28/"), also when it was opened as "/weg/a28". */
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

/** Fill "Jouw plekken" with every saved place but this page; without any, the row is hidden. */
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

function showState(button: HTMLButtonElement, saved: boolean): void {
  button.setAttribute('aria-pressed', saved ? 'true' : 'false');
  const label = button.querySelector('[data-save-label]');
  if (label) label.textContent = saved ? 'Bewaard' : 'Bewaar deze plek';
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
      showToast('Bewaren lukt niet in deze browser, bijvoorbeeld in een privévenster.', 'error');
      return;
    }
    const saved = isSaved(next, place.href);
    showState(button, saved);
    renderSavedRow(next);
    showToast(saved ? `${name} staat nu bij Jouw plekken, bovenaan elke pagina en op de kaart.` : `${name} is niet meer bewaard.`);
  });
}
