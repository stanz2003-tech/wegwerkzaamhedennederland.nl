/**
 * URL slug — byte-for-byte the same algorithm as `slugify()` in
 * `web/src/data/types.ts`. The static registries (areas, places, roads) carry
 * pre-computed slugs, so the page generator and the client never re-slug.
 *
 * Lowercase, diacritics stripped, apostrophes dropped (people type "kings lynn"), anything
 * else not [a-z0-9] becomes "-", collapsed, trimmed. "King's Lynn" → "kings-lynn",
 * "Ashford (Surrey)" → "ashford-surrey", "A1(M)" → "a1-m".
 *
 * @param {string} input
 * @returns {string}
 */
export function slugify(input) {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
