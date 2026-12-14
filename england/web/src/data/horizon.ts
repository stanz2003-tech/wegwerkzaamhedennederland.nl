/**
 * How far ahead the published dataset reaches, read once from `meta.json`.
 *
 * The pipeline drops measures that start more than `Meta.horizon.days` ahead, so a question about
 * a later date cannot be answered from the files. Without it the site would answer such a question
 * with the same sentence it uses for a genuinely quiet road ("no closures listed"), while the
 * closures for that period simply are not published yet (the Dutch sister site counted 1,765 such
 * closures in 2026).
 *
 * It lives in a tiny module of its own rather than being threaded through the map, the entity
 * pages and the forecast block, because it is set once at boot and never changes afterwards:
 * configuration, not state. `answerFor()` still takes it as an explicit argument so the answer
 * logic stays pure and testable.
 */
import type { Meta } from './types';

let untilMs: number | undefined;

/** Records the horizon of the loaded dataset. Older files carry no horizon; then it stays unknown. */
export function setHorizonFromMeta(meta: Meta | null | undefined): void {
  const iso = meta?.horizon?.until;
  const ms = iso ? Date.parse(iso) : Number.NaN;
  untilMs = Number.isFinite(ms) ? ms : undefined;
}

/** The last moment the dataset covers, or undefined when it is unknown. */
export function horizonMs(): number | undefined {
  return untilMs;
}

/** Test seam: forget what was recorded. */
export function resetHorizon(): void {
  untilMs = undefined;
}
