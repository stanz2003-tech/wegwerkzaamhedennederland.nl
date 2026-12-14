/**
 * "Plan a route": From and To, a swap button, "My location" and one submit. Typed text without
 * a picked suggestion is resolved to the first postcodes.io hit on submit, as a route planner is
 * expected to do. There is no vehicle choice: routes are planned for a car. The form only collects two stops; ui/route-controller.ts does everything after that.
 */
import type { Stop } from '../data/routing';
import { inStopBounds, type RouteStops } from '../data/url-state';
import { ICONS } from './icons';
import { mountStopInput } from './stop-input';

const GEO_TIMEOUT_MS = 10_000;
const MY_LOCATION = 'My location';
/** "My location" goes into the address bar: about 100 m is enough to start a route, and less precise to share. */
const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export interface RouteForm {
  root: HTMLElement;
  /** Fills the fields (editing a route that is on screen) or clears them. */
  set(stops: RouteStops | null): void;
  focus(): void;
}

export interface RouteFormCallbacks {
  onSubmit(stops: RouteStops): void;
  onCancel(): void;
}

export function mountRouteForm(root: HTMLElement, cb: RouteFormCallbacks): RouteForm {
  root.innerHTML = `<form class="route-form" novalidate aria-labelledby="route-form-title">
      <div class="route-form__head">
        <h2 class="route-form__title" id="route-form-title">${ICONS.route}<span>Plan a route</span></h2>
        <button type="button" class="btn btn--ghost route-form__close" data-route-cancel aria-label="Close the route planner">${ICONS.x}</button>
      </div>
      <p class="route-form__intro">See which roadworks lie on your route, and the fastest way round them.</p>
      <div class="route-form__stops">
        <div data-stop-from></div>
        <button type="button" class="btn btn--ghost route-form__swap" data-route-swap aria-label="Swap start and destination" title="Swap">${ICONS.arrowUpDown}</button>
        <div data-stop-to></div>
      </div>
      <button type="button" class="route-form__here" data-route-here>${ICONS.navigation}<span>Start from my location</span></button>
      <p class="route-form__error" role="alert" hidden></p>
      <button type="submit" class="btn btn--primary route-form__go">${ICONS.search}<span>Show my route</span></button>
    </form>`;
  const form = root.querySelector<HTMLFormElement>('form');
  const fromEl = root.querySelector<HTMLElement>('[data-stop-from]');
  const toEl = root.querySelector<HTMLElement>('[data-stop-to]');
  const errorEl = root.querySelector<HTMLElement>('.route-form__error');
  const hereBtn = root.querySelector<HTMLButtonElement>('[data-route-here]');
  if (!form || !fromEl || !toEl || !errorEl || !hereBtn) throw new Error('route-form markup missing');

  const from = mountStopInput(fromEl, { id: 'route-from', label: 'From', placeholder: 'Town, village or postcode' });
  const to = mountStopInput(toEl, { id: 'route-to', label: 'To', placeholder: 'Town, village or postcode' });
  if (!('geolocation' in navigator)) hereBtn.hidden = true;

  const showError = (text: string): void => {
    errorEl.textContent = text;
    errorEl.hidden = text === '';
  };

  const resolve = async (input: typeof from, what: string): Promise<Stop | null> => {
    let unreachable = false;
    const stop =
      input.get() ??
      (await input.resolveTyped().catch(() => {
        unreachable = true;
        return null;
      }));
    if (stop) return stop;
    if (unreachable) showError('The place finder (postcodes.io) cannot be reached. Please try again in a moment.');
    else showError(input.typed() ? `We can't find “${input.typed()}”. Choose a suggestion from the list.` : `Enter ${what}.`);
    return null;
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    showError('');
    void (async () => {
      const a = await resolve(from, 'a starting point');
      if (!a) return from.focus();
      const b = await resolve(to, 'a destination');
      if (!b) return to.focus();
      if (Math.abs(a.lon - b.lon) < 1e-4 && Math.abs(a.lat - b.lat) < 1e-4) {
        showError('The start and the destination are the same place.');
        return to.focus();
      }
      cb.onSubmit({ from: a, to: b });
    })();
  });

  root.querySelector('[data-route-swap]')?.addEventListener('click', () => {
    const a = from.get();
    const b = to.get();
    from.set(b);
    to.set(a);
  });

  root.querySelector('[data-route-cancel]')?.addEventListener('click', () => cb.onCancel());
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cb.onCancel();
    }
  });

  hereBtn.addEventListener('click', () => {
    showError('');
    hereBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        hereBtn.disabled = false;
        const lon = round3(pos.coords.longitude);
        const lat = round3(pos.coords.latitude);
        if (!inStopBounds(lon, lat)) {
          showError('Your location is outside England. Type your starting point.');
          return;
        }
        from.set({ name: MY_LOCATION, lon, lat });
        to.focus();
      },
      () => {
        hereBtn.disabled = false;
        showError('Your location is not available. Type your starting point.');
      },
      { timeout: GEO_TIMEOUT_MS, maximumAge: 60_000 },
    );
  });

  return {
    root,
    set(stops) {
      from.set(stops?.from ?? null);
      to.set(stops?.to ?? null);
      showError('');
    },
    focus() {
      if (from.get()) to.focus();
      else from.focus();
    },
  };
}
