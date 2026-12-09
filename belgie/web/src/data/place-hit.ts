/**
 * A place, street or address as the search box and the route form offer it. Two sources fill it:
 * the site's own list of gemeenten and deelgemeenten (data/place-match.ts) and the Flemish
 * Geolocation API (data/geolocation.ts).
 */

/** weg = a street, woonplaats = a deelgemeente, gemeente, adres = a house number. */
export type PlaceType = 'weg' | 'woonplaats' | 'gemeente' | 'adres';

export interface PlaceLocation {
  name: string;
  type: string;
  center: [number, number];
  bbox: [number, number, number, number] | null;
}

export interface PlaceHit {
  kind: 'place';
  id: string;
  /** The full name: "Drongen", "Gent", "Veldstraat, Gent", "Veldstraat 1, 9000 Gent". */
  name: string;
  type: PlaceType;
  /** The place's own name ("Drongen", "Gent"); the full name for a street or an address. */
  label: string;
  /** The gemeente it lies in; for a gemeente its own name. */
  gemeente: string | null;
  /** Where it is, when the source already told us; otherwise `locatePlace` asks. */
  loc?: PlaceLocation;
  /** The best guess for a typo: shown as "Bedoelde je Mechelen?". */
  didYouMean?: boolean;
}
