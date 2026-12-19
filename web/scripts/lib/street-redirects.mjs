/**
 * Ended street pages redirect to their place, since 2026-12-19.
 *
 * A street page (/straat/<straat>-<plaats>/, street-pages.mjs) exists only while its street is
 * closed. Until 2026-12-19 it then returned a 404, and on 17 December Search Console mailed about
 * "Niet gevonden (404)": the sitemap held 1,475 street pages on 4 December and 1,161 on the 19th,
 * and Google kept the URLs of the ones that were gone. Now an ended street page answers with a 301
 * to the page of its woonplaats (or of its gemeente, for a woonplaats merged into it), where its
 * visitor sees what plays in that place now.
 *
 * The memory is `streets` in /index-state.json (index-state.mjs): path → last day the page existed.
 * A path redirects for STREET_REDIRECT_DAYS after that day, then leaves the memory (and returns
 * 404, by then Google has followed the redirect). A path whose woonplaats cannot be found in its
 * slug gets no redirect and leaves the memory at once: a redirect to a guess is worse than a 404.
 */

import { daysBetween } from './index-state.mjs';

/** How long an ended street page redirects: Google re-crawls a known URL within weeks. */
export const STREET_REDIRECT_DAYS = 90;
/**
 * Cloudflare Pages allows 2,000 static redirects in `_redirects`; past that it ignores the rest.
 * The place redirects take ~455 lines (two spellings each, 2026-12-19); the street redirects get
 * what is left of this cap, with a margin for new place redirects.
 */
export const MAX_REDIRECT_LINES = 1_900;

const STREET_PREFIX = '/straat/';

/**
 * The previous street memory. A file from before 2026-12-19 has none, but its lastmod memory
 * lists every sitemap page of the previous build, street pages included: those count as existing
 * yesterday, so the pages that vanish in the first build with this code redirect too.
 * @param {{ streets: Map<string, string> | null, lastmod: Map<string, { h: string, d: string }> | null, today: string }} p
 * @returns {Map<string, string> | null}
 */
export function previousStreetMemory({ streets, lastmod, today }) {
  if (streets) return streets;
  if (!lastmod) return null;
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const seeded = new Map();
  for (const path of lastmod.keys()) if (path.startsWith(STREET_PREFIX)) seeded.set(path, yesterday);
  return seeded;
}

/**
 * Where an ended street page sends its visitor: the page of the longest woonplaats slug that ends
 * the street slug ("kerkstraat-den-ham" is in Den Ham, not in Ham), as pages.mjs placeHref: a
 * woonplaats merged into its gemeente goes to the gemeente page. Null when no woonplaats matches.
 * @param {string} path
 * @param {{ woonplaatsBySlug: Map<string, any>, merged: Map<any, any> }} places
 */
export function streetRedirectTarget(path, { woonplaatsBySlug, merged }) {
  if (!path.startsWith(STREET_PREFIX) || !path.endsWith('/')) return null;
  const slug = path.slice(STREET_PREFIX.length, -1);
  // Hyphens from left to right: the first suffix that is a woonplaats is the longest.
  for (let i = slug.indexOf('-'); i > 0; i = slug.indexOf('-', i + 1)) {
    const w = woonplaatsBySlug.get(slug.slice(i + 1));
    if (!w) continue;
    const owner = merged.get(w);
    return owner ? `/gemeente/${owner.slug}/` : `/plaats/${w.slug}/`;
  }
  return null;
}

const newestFirst = (a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : a.from < b.from ? -1 : a.from > b.from ? 1 : 0);

/**
 * The street memory for the next build and the redirects of this one, newest ended first.
 * @param {object} p
 * @param {Iterable<string>} p.livePaths   street pages built now
 * @param {Map<string, string> | null} p.previous   previousStreetMemory()
 * @param {string} p.today   `YYYY-MM-DD`
 * @param {boolean} p.memoryFailed   the previous file exists but could not be read
 * @param {boolean} p.hasData   live data in this build (without it there are no street pages at all)
 * @param {(path: string) => string | null} p.targetOf
 * @returns {{ memory: Map<string, string>, redirects: { from: string, to: string, last: string, oneLine: true }[] }}
 */
export function decideStreetRedirects({ livePaths, previous, today, memoryFailed, hasData, targetOf }) {
  const live = new Set(livePaths);
  // Nothing to carry over: the memory starts again from today's pages, and no redirect is known.
  if (memoryFailed) return { memory: new Map([...live].map((p) => [p, today])), redirects: [] };
  // Without data no page was built because of the outage, not because a closure ended: the
  // memory stays as it was, and the remembered pages still redirect (better than a 404).
  const memory = hasData ? new Map([...live].map((p) => [p, today])) : new Map(previous ?? []);
  const redirects = [];
  for (const [path, last] of previous ?? []) {
    if (live.has(path)) continue;
    const recent = daysBetween(last, today) <= STREET_REDIRECT_DAYS;
    const to = recent ? targetOf(path) : null;
    if (!to) continue;
    if (hasData) memory.set(path, last);
    redirects.push({ from: path, to, last, oneLine: true });
  }
  return { memory, redirects: redirects.sort(newestFirst) };
}

/**
 * At most `budget` street redirects (one line each), the most recently ended first.
 * @returns {{ kept: any[], dropped: number }}
 */
export function capStreetRedirects(redirects, budget) {
  const n = Math.max(0, budget);
  const sorted = [...redirects].sort(newestFirst);
  return { kept: sorted.slice(0, n), dropped: Math.max(0, sorted.length - n) };
}
