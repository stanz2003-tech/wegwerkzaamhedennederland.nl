/**
 * The small verdict hint next to a road or place link on /roads/ and /places/: "closure reported"
 * / "closed in one direction". It replaced a bare count written inside the badge, which made the
 * M25 with 29 notices read "M2529".
 *
 * The level is the heaviest verdict for drivers over the active items of that road or place:
 * conservative (the whole measure, not the current phase), so it can be heavier than the road
 * page's timed answer; "reported" covers that. Only a closure gets a hint: an index row can never
 * justify "no delays" for a whole road, so that is never shown.
 */
import type { IndexItem } from '../data/index';
import { verdictFor, worseLevel, type VehicleMode, type VerdictLevel } from '../data/verdict';
import { esc } from './format';

/** Heaviest verdict per key over the active rows; a row may belong to several keys. */
export function worstActiveByKey(
  rows: readonly IndexItem[],
  keysOf: (it: IndexItem) => readonly string[],
  now: number,
  mode: VehicleMode = 'car',
): Map<string, VerdictLevel> {
  const worst = new Map<string, VerdictLevel>();
  for (const it of rows) {
    if (!it.active) continue;
    const keys = keysOf(it);
    if (keys.length === 0) continue;
    const level = verdictFor(it, mode, { now }).level;
    for (const key of keys) worst.set(key, worseLevel(worst.get(key) ?? null, level));
  }
  return worst;
}

const STATE_TEXT: Partial<Record<VerdictLevel, string>> = {
  dicht: 'closure reported',
  rijbaan: 'closed in one direction',
};

/** The hint for a level, or null: only the two closure levels are worth a hint. */
export function roadStateText(level: VerdictLevel | null | undefined): string | null {
  return level ? (STATE_TEXT[level] ?? null) : null;
}

/** `<span class="road-state road-state--dicht">closure reported</span>`, or '' for no hint. */
export function roadStateHtml(level: VerdictLevel | null | undefined): string {
  const text = roadStateText(level);
  return text && level ? `<span class="road-state road-state--${level}">${esc(text)}</span>` : '';
}
