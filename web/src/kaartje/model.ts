/**
 * What the embeddable map of a gemeente shows (/kaartje/?gemeente=<slug>): the meldingen that
 * apply now plus those starting within `SOON_DAYS` (drawn lighter), each with a short label and a
 * link to its place on our gemeente page. Pure, so it can be tested without a map.
 * Design: docs/superpowers/specs/2026-12-21-gemeente-kaartje-design.md.
 */
import type { EntityItem, ItemFeature } from '../data/types';
import { isRelevantFor, verdictFor } from '../data/verdict';
import { fmtDay } from '../ui/format';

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

/** A melding as the widget draws it: verdict `v`, and `soon` for one that has not started. */
export type WidgetFeature = ItemFeature & { properties: ItemFeature['properties'] & { soon?: true } };

function verdictAt(it: EntityItem, at: number) {
  return verdictFor(it.f.properties, 'auto', {
    periods: it.d?.periods ?? null,
    ...(it.d?.tl ? { tl: it.d.tl } : {}),
    ...(it.d?.tlTo ? { tlTo: it.d.tlTo } : {}),
    now: at,
  });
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
    const v = soon ? 'nvt' : verdictAt(it, now).level;
    out.push({ ...it.f, properties: { ...p, v, ...(soon ? { soon: true as const } : {}) } } as WidgetFeature);
  }
  return out;
}

export interface WidgetLabel {
  /** "Weg dicht · Kerckelant, Werkendam" */
  head: string;
  /** "tot ma 4 jan" or "vanaf do 24 dec"; empty when there is no end date. */
  when: string;
}

export function labelFor(f: WidgetFeature, now: number): WidgetLabel {
  const p = f.properties;
  const start = Date.parse(p.start);
  const end = p.end ? Date.parse(p.end) : Number.NaN;
  // What it will be once it starts, for one that is coming; what it is now otherwise.
  const at = p.soon ? start + 60_000 : now;
  const verdict = verdictFor(p, 'auto', { now: at });
  const head = `${verdict.label} · ${p.title}`;
  const when = p.soon ? `vanaf ${fmtDay(start)}` : Number.isFinite(end) ? `tot ${fmtDay(end)}` : '';
  return { head, when };
}

/** Our gemeente page, opened at the melding (ui/melding-focus.ts reads `#melding=`). */
export function meldingHref(slug: string, id: string): string {
  return `${SITE_ORIGIN}/gemeente/${slug}/#melding=${encodeURIComponent(id)}`;
}

export function footerText(countNow: number, updated: string): string {
  const what = countNow === 0 ? 'Geen afsluitingen nu' : `${countNow} ${countNow === 1 ? 'melding' : 'meldingen'} nu`;
  return `${what} · bijgewerkt ${updated}`;
}
