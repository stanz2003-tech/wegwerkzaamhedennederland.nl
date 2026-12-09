/**
 * Administrative road number → the number on the signs, which is what Belgians search.
 *
 * A Belgian motorway always has an A-number and usually an E-number; "het E-nummer is het meest
 * bekend, het A-nummer is slechts bekend als er geen E-nummer is" (nl.wikipedia). AWV data
 * (`Ident8`) only carries the A-number, so the E40 arrives as A10, A3 and A18.
 *
 * Sources, checked 2026-12-08:
 *  - https://nl.wikipedia.org/wiki/Lijst_van_Belgische_autosnelwegen (A-number, E-number, route of
 *    every row below; also: A12, A19, A112 and A201 have no E-number);
 *  - AWV open data `awv:Beheersegmenten` (which A- and R-numbers exist in Flanders: A1, A2, A3, A4,
 *    A7, A8, A10, A11, A12, A13, A14, A17, A18, A19, A21, A25, A112, A201);
 *  - belgie/README.md ("A10 = E40 for display").
 *
 * Choices where the sources leave room:
 *  - A11 is E34 for its whole length (Antwerpen – Zelzate – Knokke – Brugge), "A11" is an alias: the
 *    old N49 was renumbered A11 stretch by stretch and AWV files all of it under A011.
 *  - A13 is E313 (its first kilometres near Antwerp are also E34; one road, one page).
 *  - A4 is E411 and A7 is E19: the parts of them in Flanders carry only that number.
 *
 * `nodes` are the places the signs name along the road, `[label, lon, lat]`; the matcher uses them
 * to say "richting Gent" (src/wegen/direction.js). Order does not matter.
 */

/** @typedef {'E'|'A'|'R'|'N'} BeRoadType */
/** @typedef {[label: string, lon: number, lat: number]} RoadNode */

/** @type {Readonly<Record<string, { road: string, name: string, nodes: RoadNode[] }>>} */
export const MOTORWAYS = Object.freeze({
  A1: { road: 'E19', name: 'Brussel → Antwerpen → Breda', nodes: [['Brussel', 4.4, 50.88], ['Antwerpen', 4.43, 51.19], ['Breda', 4.75, 51.5]] },
  A2: { road: 'E314', name: 'Leuven → Genk → Heerlen', nodes: [['Leuven', 4.68, 50.9], ['Genk', 5.5, 50.98], ['Heerlen', 5.8, 50.96]] },
  A3: { road: 'E40', name: 'Brussel → Leuven → Luik', nodes: [['Brussel', 4.42, 50.86], ['Leuven', 4.72, 50.86], ['Luik', 5.5, 50.67]] },
  A4: { road: 'E411', name: 'Brussel → Namen', nodes: [['Brussel', 4.42, 50.81], ['Namen', 4.85, 50.47]] },
  A7: { road: 'E19', name: 'Halle → Bergen', nodes: [['Brussel', 4.3, 50.8], ['Bergen', 3.95, 50.45]] },
  A8: { road: 'E429', name: 'Halle → Doornik', nodes: [['Halle', 4.25, 50.72], ['Doornik', 3.4, 50.6]] },
  A10: { road: 'E40', name: 'Brussel → Gent → Oostende', nodes: [['Brussel', 4.28, 50.88], ['Gent', 3.7, 51.02], ['Brugge', 3.2, 51.17], ['Oostende', 2.93, 51.21]] },
  A11: { road: 'E34', name: 'Antwerpen → Zelzate → Knokke-Heist', nodes: [['Antwerpen', 4.37, 51.22], ['Zelzate', 3.81, 51.2], ['Knokke-Heist', 3.33, 51.3], ['Brugge', 3.21, 51.28]] },
  A12: { road: 'A12', name: 'Brussel → Antwerpen → Bergen op Zoom', nodes: [['Brussel', 4.34, 50.9], ['Antwerpen', 4.37, 51.19], ['Bergen op Zoom', 4.3, 51.45]] },
  A13: { road: 'E313', name: 'Antwerpen → Hasselt → Luik', nodes: [['Antwerpen', 4.46, 51.21], ['Hasselt', 5.3, 50.95], ['Luik', 5.55, 50.68]] },
  A14: { road: 'E17', name: 'Antwerpen → Gent → Kortrijk', nodes: [['Antwerpen', 4.38, 51.21], ['Gent', 3.76, 51.03], ['Kortrijk', 3.29, 50.81], ['Rijsel', 3.1, 50.65]] },
  A17: { road: 'E403', name: 'Brugge → Kortrijk → Doornik', nodes: [['Brugge', 3.18, 51.18], ['Kortrijk', 3.22, 50.81], ['Doornik', 3.4, 50.6]] },
  A18: { road: 'E40', name: 'Jabbeke → Veurne → Duinkerke', nodes: [['Brugge', 3.12, 51.18], ['Veurne', 2.67, 51.06], ['Duinkerke', 2.4, 51.03]] },
  A19: { road: 'A19', name: 'Kortrijk → Ieper', nodes: [['Kortrijk', 3.22, 50.8], ['Ieper', 2.9, 50.87]] },
  A21: { road: 'E34', name: 'Antwerpen → Turnhout → Eindhoven', nodes: [['Antwerpen', 4.53, 51.22], ['Turnhout', 4.95, 51.3], ['Eindhoven', 5.4, 51.4]] },
  A25: { road: 'E25', name: 'Luik → Maastricht', nodes: [['Luik', 5.6, 50.66], ['Maastricht', 5.69, 50.84]] },
  A112: { road: 'A112', name: 'Antwerpen-Centrum → A12', nodes: [['Antwerpen-Centrum', 4.39, 51.2], ['Boom', 4.37, 51.1]] },
  A201: { road: 'A201', name: 'Brussel → Brussels Airport', nodes: [['Brussel', 4.4, 50.87], ['Brussels Airport', 4.48, 50.9]] },
});

/** Rings people know by name. Source: the per-ring articles linked from the Wikipedia list above. */
export const RING_NAMES = Object.freeze({
  R0: 'Ring rond Brussel',
  R1: 'Ring rond Antwerpen',
  R2: 'Grote ring rond Antwerpen',
  R4: 'Ring rond Gent',
  R6: 'Ring rond Mechelen',
  R8: 'Ring rond Kortrijk',
});

/** Order of the road types in the registry and on index pages. */
export const TYPE_ORDER = Object.freeze(['E', 'A', 'R', 'N']);

/**
 * @param {string} admin   administrative number without padding: "A10", "R0", "N60"
 * @returns {{ road: string, type: BeRoadType } | undefined} undefined for letters the site has no pages for (B, T)
 */
export function signedRoadOf(admin) {
  const letter = admin[0];
  if (letter === 'A') {
    const road = MOTORWAYS[admin]?.road ?? admin;
    return { road, type: road[0] === 'E' ? 'E' : 'A' };
  }
  if (letter === 'R' || letter === 'N') return { road: admin, type: letter };
  return undefined;
}
