/**
 * Category → label / colour token / icon mapping (single source of truth for the UI).
 * Colours are referenced by CSS variable name; the hex values below mirror tokens.css
 * and exist only for MapLibre paint expressions, which cannot read CSS variables.
 *
 * England has five categories (data/types.ts CATEGORIES). `file` (queues) and `brug` (bridge
 * openings) stay in the shared Category type, but no England source produces them: they get no
 * chip, no colour token and no label of their own, and should one ever arrive it reads as "Other".
 */
import type { Category } from '../data/types';
import { CATEGORIES } from '../data/types';
import { ICONS } from './icons';

export interface CategoryMeta {
  label: string;
  /** Plural / list heading form, e.g. "Road closures". */
  plural: string;
  /** CSS custom property name, e.g. "--c-werk". */
  color: string;
  /** Inline SVG markup (Lucide). */
  icon: string;
}

/** The categories England's sources produce (CATEGORIES). */
export type ShownCategory = 'werk' | 'afsluiting' | 'incident' | 'evenement' | 'overig';

const SHOWN_META: Record<ShownCategory, CategoryMeta> = {
  werk: { label: 'Roadworks', plural: 'Roadworks', color: '--c-werk', icon: ICONS.construction },
  afsluiting: { label: 'Road closure', plural: 'Road closures', color: '--c-closure', icon: ICONS.octagonX },
  incident: { label: 'Incident', plural: 'Incidents', color: '--c-incident', icon: ICONS.triangleAlert },
  evenement: { label: 'Event', plural: 'Events', color: '--c-evenement', icon: ICONS.flag },
  overig: { label: 'Other', plural: 'Other', color: '--c-overig', icon: ICONS.circleDot },
};

export const CATEGORY_META: Readonly<Record<Category, CategoryMeta>> = {
  ...SHOWN_META,
  file: SHOWN_META.overig,
  brug: SHOWN_META.overig,
};

/** Hex values identical to the `--c-*` tokens in tokens.css (light / dark). Used for map paint only. */
export const CATEGORY_HEX: Record<'light' | 'dark', Record<ShownCategory, string>> = {
  light: {
    werk: '#f5a300',
    afsluiting: '#e0301e',
    incident: '#c2185b',
    evenement: '#6d4aff',
    overig: '#5b6470',
  },
  dark: {
    werk: '#ffb524',
    afsluiting: '#ff5a47',
    incident: '#e94b8a',
    evenement: '#9b85ff',
    overig: '#8b939f',
  },
};

/**
 * Verdict colours for the map (data/verdict.ts levels). Mirror the appended `--v-*` tokens in
 * tokens.css (light / dark); map paint only, the UI uses the tokens.
 */
export const VERDICT_HEX: Record<'light' | 'dark', Record<'dicht' | 'rijbaan' | 'hinder' | 'geen' | 'nvt' | 'onbekend', string>> = {
  light: { dicht: '#d8232a', rijbaan: '#e8571c', hinder: '#c98a00', geen: '#1e8e3e', nvt: '#7a8290', onbekend: '#5b6470' },
  dark: { dicht: '#ff6b62', rijbaan: '#ff8a4c', hinder: '#f2b23c', geen: '#4fbf6a', nvt: '#8b939f', onbekend: '#8b939f' },
};

/**
 * Cluster circles at national zoom, coloured by the WORST verdict inside (map/layers.ts), with the
 * count on top. The fill is VERDICT_HEX, except where neither near-black nor white text reaches
 * 4.5:1 on it (light "geen" and "nvt"): there the same hue one step darker. `text` is the count
 * colour per fill; test/map-layers.test.mjs checks every pair.
 */
export const CLUSTER_HEX: Record<'light' | 'dark', Record<keyof (typeof VERDICT_HEX)['light'], { fill: string; text: string }>> = {
  light: {
    dicht: { fill: VERDICT_HEX.light.dicht, text: '#ffffff' },
    rijbaan: { fill: VERDICT_HEX.light.rijbaan, text: '#1b1b1f' },
    hinder: { fill: VERDICT_HEX.light.hinder, text: '#1b1b1f' },
    onbekend: { fill: VERDICT_HEX.light.onbekend, text: '#ffffff' },
    geen: { fill: '#17703a', text: '#ffffff' },
    nvt: { fill: '#6b717c', text: '#ffffff' },
  },
  dark: {
    dicht: { fill: VERDICT_HEX.dark.dicht, text: '#1b1b1f' },
    rijbaan: { fill: VERDICT_HEX.dark.rijbaan, text: '#1b1b1f' },
    hinder: { fill: VERDICT_HEX.dark.hinder, text: '#1b1b1f' },
    onbekend: { fill: VERDICT_HEX.dark.onbekend, text: '#1b1b1f' },
    geen: { fill: VERDICT_HEX.dark.geen, text: '#1b1b1f' },
    nvt: { fill: VERDICT_HEX.dark.nvt, text: '#1b1b1f' },
  },
};

/**
 * Colour of the dashed diversion line drawn when a detail with `detourGeom` is open. Mirrors the
 * appended `--detour` token in tokens.css (light / dark); map paint only.
 */
export const DETOUR_HEX: Record<'light' | 'dark', string> = {
  light: '#1f5fbf',
  dark: '#78aaff',
};

export { CATEGORY_PRIORITY } from '../data/filter';

export const ALL_CATEGORIES: readonly Category[] = CATEGORIES;

export function isCategory(value: string): value is Category {
  return (CATEGORIES as readonly string[]).includes(value);
}

export function categoryLabel(cat: Category): string {
  return CATEGORY_META[cat].label;
}
