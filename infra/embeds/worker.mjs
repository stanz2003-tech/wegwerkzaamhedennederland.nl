/**
 * Embed counter (Cloudflare Worker `wegwerk-ingesloten`): since 2026-12-21 every site may show
 * Wegwerk inside its own page, and such a page posts the host of that site here
 * (web/src/ui/embed-bar.ts). One row per day, host and page, with a count, in D1 (schema.sql).
 * Stan reads the list to see which companies use the site; how: infra/README.md ("Wie sluit ons in").
 *
 * The page never waits for the answer (sendBeacon), so a database error is only logged.
 */
import { MAX_BODY, parsePing, utcDay } from './record.mjs';

const UPSERT = `INSERT INTO embeds (day, host, page, hits, first_seen, last_seen)
VALUES (?1, ?2, ?3, 1, ?4, ?4)
ON CONFLICT(day, host, page) DO UPDATE SET hits = hits + 1, last_seen = excluded.last_seen`;

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    // The Origin header is only a filter for browsers; refuse large bodies before reading them.
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return new Response(null, { status: 413 });
    const ping = parsePing(await request.text(), request.headers.get('origin'));
    if (!ping) return new Response(null, { status: 400 });
    const now = new Date();
    try {
      await env.DB.prepare(UPSERT).bind(utcDay(now), ping.host, ping.page, now.toISOString()).run();
    } catch (err) {
      console.error(JSON.stringify({ worker: 'wegwerk-ingesloten', error: err instanceof Error ? err.message : String(err) }));
    }
    return new Response(null, { status: 204 });
  },
};
