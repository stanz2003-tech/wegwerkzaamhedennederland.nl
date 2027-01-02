/**
 * A melding that counts for more than its own impact says: the page of a bridge that its text shuts
 * (data/crossing-closure.ts), or two meldingen that together shut a road both ways
 * (data/closed-places.ts). Published data is never changed in place. Pure; tested through both.
 */
import type { ForecastItem } from './forecast';
import type { Impact, TimelineSegment } from './types';

/** A copy of the melding in which `raise` decides the impact, for the whole of it and for each of its working times. */
export function withImpact<T extends ForecastItem>(item: T, raise: (was: Impact) => Impact): T {
  const { imp } = item.f.properties;
  const f = { ...item.f, properties: { ...item.f.properties, ...(imp ? { imp: raise(imp) } : {}) } };
  const tl = item.d?.tl?.map(([from, to, was, ...rest]): TimelineSegment => [from, to, raise(was), ...rest]);
  return { ...item, f, ...(item.d && tl ? { d: { ...item.d, tl } } : {}) };
}
