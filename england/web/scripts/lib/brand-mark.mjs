// Single source of the Roadworks England logo (shared with the Dutch sister site): a yellow-black
// striped barrier board on two A-frame trestles. Every logo file, favicon and app icon is generated from these strings
// by scripts/build-brand-assets.mjs, so change the drawing here and rebuild.

export const BRAND_COLORS = Object.freeze({
  yellow: '#ffc917',
  ink: '#1b1b1f',
});

const MARK_VIEWBOX = '0 0 120 88';

// Board: x 6..114, y 8..40. Stripes run at 45° (16 wide, 32 slant = board height).
const BOARD = { x: 6, y: 8, w: 108, h: 32, r: 4 };
const STRIPE_STARTS = [22, 54, 86, 118];

function stripePaths() {
  const { y, h } = BOARD;
  return STRIPE_STARTS.map((s) => `M${s} ${y}H${s + 16}L${s + 16 - h} ${y + h}H${s - h}Z`).join('');
}

/**
 * The barrier drawing (no background) in the 120×88 box.
 * @param {{ legs: string, id?: string }} opts legs = frame colour (trestles and board rim): ink on light
 *   grounds, yellow on dark ones so the board keeps its shape; id keeps clipPath ids unique when inlined twice.
 */
export function markShapes({ legs, id = 'wm' }) {
  const { x, y, w, h, r } = BOARD;
  const { yellow, ink } = BRAND_COLORS;
  return [
    `<defs><clipPath id="${id}-board"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/></clipPath></defs>`,
    // The trestle apex sits hidden behind the board, so the legs read as spreading out from under it.
    `<path d="M30 24L17 82M30 24L43 82M90 24L77 82M90 24L103 82" stroke="${legs}" stroke-width="8" stroke-linecap="round" fill="none"/>`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${yellow}"/>`,
    `<path d="${stripePaths()}" fill="${ink}" clip-path="url(#${id}-board)"/>`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="${legs}" stroke-width="3.5"/>`,
  ].join('');
}

/** Standalone logo mark. variant 'light' = for light backgrounds (ink legs), 'dark' = for dark backgrounds (yellow legs). */
export function markSvg(variant = 'light') {
  const legs = variant === 'dark' ? BRAND_COLORS.yellow : BRAND_COLORS.ink;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEWBOX}" width="120" height="88">${markShapes({ legs })}</svg>\n`;
}

/**
 * Square icon: the mark in yellow on an ink square. Used for the favicon at 32 px and up, app
 * icons and social profile pictures. rounded = corner radius in % of the side (0 for OS-masked icons).
 */
export function iconSvg({ rounded = 0 } = {}) {
  const { ink, yellow } = BRAND_COLORS;
  const r = (512 * rounded) / 100;
  // The 120×88 mark scaled to 76% of the width, centred (optically a touch high).
  const scale = (512 * 0.76) / 120;
  const tx = (512 - 120 * scale) / 2;
  const ty = (512 - 88 * scale) / 2 - 6;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">` +
    `<rect width="512" height="512" rx="${r}" fill="${ink}"/>` +
    `<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale.toFixed(4)})">${markShapes({ legs: yellow, id: 'wi' })}</g>` +
    `</svg>\n`
  );
}

/**
 * Favicon drawn on a 32 px grid: three stripes and thicker legs so it stays readable at 16 px.
 */
export function faviconSvg() {
  const { ink, yellow } = BRAND_COLORS;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">` +
    `<defs><clipPath id="fb"><rect x="4.5" y="8.5" width="23" height="7"/></clipPath></defs>` +
    `<rect width="32" height="32" rx="7" fill="${ink}"/>` +
    `<path d="M9.5 12L6 27M9.5 12L13 27M22.5 12L19 27M22.5 12L26 27" stroke="${yellow}" stroke-width="3" stroke-linecap="round" fill="none"/>` +
    `<rect x="3" y="7" width="26" height="10" rx="2" fill="${yellow}"/>` +
    `<path d="M10 8.5H14.5L7.5 15.5H3ZM19 8.5H23.5L16.5 15.5H12ZM28 8.5H32.5L25.5 15.5H21Z" fill="${ink}" clip-path="url(#fb)"/>` +
    `</svg>\n`
  );
}

/** Inline header mark (for the dark top bar): yellow legs, sized by CSS. */
export function headerMarkSvg() {
  return `<svg class="brand__mark" viewBox="${MARK_VIEWBOX}" width="36" height="26" aria-hidden="true" focusable="false">${markShapes({ legs: BRAND_COLORS.yellow, id: 'hm' })}</svg>`;
}
