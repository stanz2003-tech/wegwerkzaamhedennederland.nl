/**
 * Bridges and tunnels in a road share one kind of page (pages/bridge-road.ts, templates/
 * bridge.html): "Kan ik over de Merwedebrug?" and, since 2026-11-30, "Kan ik door de Coentunnel?"
 * at /tunnel/<slug>/ (pipeline/static/tunnels.json, docs/groei-onderzoek-2026-11.md §2.4).
 * What differs is the address and a few words; these helpers hold them in one place for the
 * browser. The build has the same rules in scripts/lib/bridge-pages.mjs (isTunnel, crossingHref).
 *
 * Every tunnel is named "…tunnel" (the VILD rows it comes from are chosen that way) and no bridge
 * name contains the word, so where only a name is at hand, the name decides.
 */

export type CrossingKind = 'bridge' | 'tunnel';

/** `kind` from the manifest or the list; without one, the name decides. */
export function crossingKind(x: { kind?: string | null; name?: string | null }): CrossingKind {
  if (x.kind === 'tunnel') return 'tunnel';
  if (x.kind === 'bridge') return 'bridge';
  return /tunnel/i.test(x.name ?? '') ? 'tunnel' : 'bridge';
}

/** The page: /brug/<slug>/ or /tunnel/<slug>/. */
export function crossingHref(x: { slug: string; kind?: string | null; name?: string | null }): string {
  return `/${crossingKind(x) === 'tunnel' ? 'tunnel' : 'brug'}/${x.slug}/`;
}

/** "over" a bridge, "door" a tunnel. */
export function crossingPrep(kind: CrossingKind): 'over' | 'door' {
  return kind === 'tunnel' ? 'door' : 'over';
}

/** "op en rond de Merwedebrug", "in en rond de Coentunnel": the meldingen a page shows. */
export function crossingAround(withArticle: string): string {
  return `${crossingKind({ name: withArticle }) === 'tunnel' ? 'in' : 'op'} en rond ${withArticle}`;
}
