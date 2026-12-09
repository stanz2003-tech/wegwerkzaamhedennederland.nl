// Single source of the Wegwerk België logo: the yellow-black striped barrier board on two A-frame
// trestles ("schraag") of the Dutch sister site, with one stripe in red. Black, yellow and red are
// the Belgian colours, and a Belgian barrier at roadworks is red and white, so the red stripe is
// what sets this mark apart. Every logo file, favicon and app icon is generated from these
// strings by scripts/build-brand-assets.mjs, so change the drawing here and rebuild.

export const BRAND_COLORS = Object.freeze({
  geel: '#ffc917',
  ink: '#1b1b1f',
  // The accent of this site: 3.1:1 on the yellow board and 4.1:1 on ink (a shape, never text).
  rood: '#d8232a',
});

const MARK_VIEWBOX = '0 0 120 88';

// Board: x 6..114, y 8..40. Stripes run at 45° (16 wide, 32 slant = board height).
const BOARD = { x: 6, y: 8, w: 108, h: 32, r: 4 };
const STRIPE_STARTS = [22, 54, 86, 118];
/** The stripe in the accent colour: the second one, so black, yellow and red read from the left. */
const ACCENT_STRIPE = 54;

const stripePath = (s) => `M${s} ${BOARD.y}H${s + 16}L${s + 16 - BOARD.h} ${BOARD.y + BOARD.h}H${s - BOARD.h}Z`;

function stripePaths() {
  return STRIPE_STARTS.filter((s) => s !== ACCENT_STRIPE)
    .map(stripePath)
    .join('');
}

/**
 * The barrier drawing (no background) in the 120×88 box.
 * @param {{ legs: string, id?: string }} opts legs = frame colour (trestles and board rim): ink on light
 *   grounds, yellow on dark ones so the board keeps its shape; id keeps clipPath ids unique when inlined twice.
 */
export function markShapes({ legs, id = 'wm' }) {
  const { x, y, w, h, r } = BOARD;
  const { geel, ink, rood } = BRAND_COLORS;
  return [
    `<defs><clipPath id="${id}-board"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/></clipPath></defs>`,
    // The trestle apex sits hidden behind the board, so the legs read as spreading out from under it.
    `<path d="M30 24L17 82M30 24L43 82M90 24L77 82M90 24L103 82" stroke="${legs}" stroke-width="8" stroke-linecap="round" fill="none"/>`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${geel}"/>`,
    `<path d="${stripePaths()}" fill="${ink}" clip-path="url(#${id}-board)"/>`,
    `<path d="${stripePath(ACCENT_STRIPE)}" fill="${rood}" clip-path="url(#${id}-board)"/>`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="${legs}" stroke-width="3.5"/>`,
  ].join('');
}

/** Standalone logo mark. variant 'licht' = for light backgrounds (ink legs), 'donker' = for dark backgrounds (yellow legs). */
export function markSvg(variant = 'licht') {
  const legs = variant === 'donker' ? BRAND_COLORS.geel : BRAND_COLORS.ink;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEWBOX}" width="120" height="88">${markShapes({ legs })}</svg>\n`;
}

/**
 * Square icon: the mark in yellow on an ink square. Used for the favicon at 32 px and up, app
 * icons and social profile pictures. rounded = corner radius in % of the side (0 for OS-masked icons).
 */
export function iconSvg({ rounded = 0 } = {}) {
  const { ink, geel } = BRAND_COLORS;
  const r = (512 * rounded) / 100;
  // The 120×88 mark scaled to 76% of the width, centred (optically a touch high).
  const scale = (512 * 0.76) / 120;
  const tx = (512 - 120 * scale) / 2;
  const ty = (512 - 88 * scale) / 2 - 6;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">` +
    `<rect width="512" height="512" rx="${r}" fill="${ink}"/>` +
    `<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale.toFixed(4)})">${markShapes({ legs: geel, id: 'wi' })}</g>` +
    `</svg>\n`
  );
}

/**
 * Favicon drawn on a 32 px grid: three stripes (the middle one red) and thicker legs so it stays
 * readable at 16 px.
 */
export function faviconSvg() {
  const { ink, geel, rood } = BRAND_COLORS;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">` +
    `<defs><clipPath id="fb"><rect x="4.5" y="8.5" width="23" height="7"/></clipPath></defs>` +
    `<rect width="32" height="32" rx="7" fill="${ink}"/>` +
    `<path d="M9.5 12L6 27M9.5 12L13 27M22.5 12L19 27M22.5 12L26 27" stroke="${geel}" stroke-width="3" stroke-linecap="round" fill="none"/>` +
    `<rect x="3" y="7" width="26" height="10" rx="2" fill="${geel}"/>` +
    `<path d="M10 8.5H14.5L7.5 15.5H3ZM28 8.5H32.5L25.5 15.5H21Z" fill="${ink}" clip-path="url(#fb)"/>` +
    `<path d="M19 8.5H23.5L16.5 15.5H12Z" fill="${rood}" clip-path="url(#fb)"/>` +
    `</svg>\n`
  );
}

/** Inline header mark (for the dark top bar): yellow legs, sized by CSS. */
export function headerMarkSvg() {
  return `<svg class="brand__mark" viewBox="${MARK_VIEWBOX}" width="36" height="26" aria-hidden="true" focusable="false">${markShapes({ legs: BRAND_COLORS.geel, id: 'hm' })}</svg>`;
}
