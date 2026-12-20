/**
 * "Nu ook beschikbaar" pins over Belgium and England, shown once the user zooms out past the
 * opening view (Stan, 2026-12-20). Each pin is a plain link to the sister site's home page. DOM
 * markers, no map layer or extra data, so the map does not get slower.
 */
import type { Map as MlMap, Marker as MlMarker, MarkerOptions } from 'maplibre-gl';

export interface SisterSite {
  /** Shown on the pin, after "Nu ook beschikbaar". */
  country: string;
  name: string;
  url: string;
  lang: string;
  /** Where the pin stands: inside the country, clear of the panel on the left on desktop. */
  lngLat: [number, number];
}

export const SISTER_SITES: readonly SisterSite[] = [
  { country: 'België', name: 'Wegwerkzaamheden België', url: 'https://www.wegwerkzaamhedenbelgie.be/', lang: 'nl-BE', lngLat: [4.45, 50.98] },
  { country: 'Engeland', name: 'Roadworks England', url: 'https://www.roadworksengland.co.uk/', lang: 'en-GB', lngLat: [0.75, 52.35] },
];

/** Below the opening view (NL_ZOOM 7.2), so the pins appear only when the user zooms out. */
export const SISTER_MAX_ZOOM = 6.8;

export function sisterPinsVisible(zoom: number): boolean {
  return zoom <= SISTER_MAX_ZOOM;
}

export function sisterPinLabel(site: SisterSite): string {
  return `Nu ook beschikbaar: ${site.country}`;
}

function pinElement(site: SisterSite, doc: Document): HTMLAnchorElement {
  const a = doc.createElement('a');
  a.className = 'sister-pin';
  a.href = site.url;
  a.hreflang = site.lang;
  a.title = `${site.name}: wegwerkzaamheden in ${site.country}`;
  const kicker = doc.createElement('span');
  kicker.className = 'sister-pin__kicker';
  kicker.textContent = 'Nu ook beschikbaar';
  const country = doc.createElement('span');
  country.className = 'sister-pin__country';
  country.textContent = `${site.country} →`;
  a.append(kicker, country);
  a.setAttribute('aria-label', `${sisterPinLabel(site)}, ${site.name}`);
  return a;
}

type MarkerCtor = new (options?: MarkerOptions) => MlMarker;

/** Adds one pin per sister site and shows them only while zoomed out. */
export function addSisterPins(map: MlMap, Marker: MarkerCtor): void {
  const doc = map.getContainer().ownerDocument;
  const pins = SISTER_SITES.map((site) => {
    const el = pinElement(site, doc);
    new Marker({ element: el, anchor: 'center' }).setLngLat(site.lngLat).addTo(map);
    return el;
  });
  let shown: boolean | null = null;
  const update = (): void => {
    const visible = sisterPinsVisible(map.getZoom());
    if (visible === shown) return;
    shown = visible;
    for (const el of pins) el.hidden = !visible;
  };
  update();
  map.on('zoom', update);
}
