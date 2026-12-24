/**
 * What the embeddable map of a gemeente shows (/kaartje/?gemeente=<slug>): the meldingen that
 * apply now plus those starting within `SOON_DAYS` (drawn lighter), each with a short label and a
 * link to its place on our gemeente page. Pure, so it can be tested without a map.
 * Design: docs/superpowers/specs/2026-12-21-gemeente-kaartje-design.md.
 */
import { closesLaterPhrase, phraseAt, runLeft } from '../data/time-phrase';
import type { EntityItem, ItemFeature } from '../data/types';
import { isRelevantFor, verdictFor, type VerdictLevel } from '../data/verdict';
import { fmtDay, fmtDayTime, fmtTime } from '../ui/format';

export const SOON_DAYS = 7;
export const SITE_ORIGIN = 'https://www.wegwerkzaamhedennederland.nl';

const DAY_MS = 86_400_000;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 80;

/** The gemeente slug from `?gemeente=`, or null when absent or not a plain slug. */
export function slugFromQuery(search: string): string | null {
  const slug = new URLSearchParams(search).get('gemeente');
  return slug && slug.length <= MAX_SLUG && SLUG_RE.test(slug) ? slug : null;
}

/**
 * A melding as the widget draws it: verdict `v`, the label of that same verdict `vl` (so the
 * hover text never contradicts the colour), how long that holds, `when`, and `soon` for one that
 * has not started.
 */
export type WidgetFeature = ItemFeature & { properties: ItemFeature['properties'] & { v: VerdictLevel; vl: string; when: string; soon?: true } };

function verdictAt(it: EntityItem, at: number) {
  return verdictFor(it.f.properties, 'auto', {
    periods: it.d?.periods ?? null,
    ...(it.d?.tl ? { tl: it.d.tl } : {}),
    ...(it.d?.tlTo ? { tlTo: it.d.tlTo } : {}),
    now: at,
  });
}

/**
 * When what is on now stops holding, never the end of the whole melding: "Geen hinder · tot vr 1
 * jan" stood on a square that shut that same night (24 Dec 2026). A road that is still open says
 * when it shuts.
 */
function whenNow(it: EntityItem, level: VerdictLevel, now: number): string {
  const item = { f: it.f, d: it.d ?? null };
  const run = level === 'dicht' || level === 'rijbaan' ? null : runLeft(item, now);
  return (run && closesLaterPhrase(item, 'auto', run, now)) || phraseAt(item, 'auto', now);
}

/**
 * Meldingen on now, plus those starting within `SOON_DAYS` (verdict `nvt`: drawn faded). What
 * only concerns other traffic is left out, as the gemeente page folds it away (ui/entity-sections).
 */
export function widgetItems(items: readonly EntityItem[], now: number): WidgetFeature[] {
  const horizon = now + SOON_DAYS * DAY_MS;
  const out: WidgetFeature[] = [];
  for (const it of items) {
    const p = it.f.properties;
    const start = Date.parse(p.start);
    const end = p.end ? Date.parse(p.end) : Number.POSITIVE_INFINITY;
    if (!Number.isFinite(start) || end < now || start > horizon || !isRelevantFor(p, 'auto')) continue;
    const soon = start > now;
    // What is coming is labelled with what it will be once it starts, and drawn faded.
    const verdict = verdictAt(it, soon ? start + 60_000 : now);
    const v = soon ? 'nvt' : verdict.level;
    const when = soon ? `vanaf ${fmtDay(start)}` : whenNow(it, verdict.level, now);
    out.push({ ...it.f, properties: { ...p, v, vl: verdict.label, when, ...(soon ? { soon: true as const } : {}) } } as WidgetFeature);
  }
  return out;
}

export interface WidgetLabel {
  /** "Weg dicht · Kerckelant, Werkendam" */
  head: string;
  /** "tot ma 4 jan 16:00", "weg dicht vanaf vr 25 dec 01:00" or "vanaf do 24 dec"; empty when nothing true can be said. */
  when: string;
}

export function labelFor(f: WidgetFeature): WidgetLabel {
  const { vl, title, when } = f.properties;
  return { head: `${vl} · ${title}`, when };
}

/** Our gemeente page, opened at the melding (ui/melding-focus.ts reads `#melding=`). */
export function meldingHref(slug: string, id: string): string {
  return `${SITE_ORIGIN}/gemeente/${slug}/#melding=${encodeURIComponent(id)}`;
}

/** Meldingen that hinder now: not the ones coming, nor one outside its hours ("Geen hinder"). */
export function countNow(features: readonly WidgetFeature[]): number {
  return features.filter((f) => !f.properties.soon && f.properties.v !== 'nvt' && f.properties.v !== 'geen').length;
}

/** "19:47", or "zo 20 dec 00:27" when that was not today; null when the time is not known. */
export function updatedLabel(generated: string | undefined, now: number): string | null {
  const ms = Date.parse(generated ?? '');
  if (!Number.isFinite(ms)) return null;
  return fmtDay(ms) === fmtDay(now) ? fmtTime(ms) : fmtDayTime(ms);
}

export function footerText(countNow: number, updated: string | null): string {
  const what = countNow === 0 ? 'Geen afsluitingen nu' : `${countNow} ${countNow === 1 ? 'melding' : 'meldingen'} nu`;
  return updated ? `${what} · bijgewerkt ${updated}` : what;
}
