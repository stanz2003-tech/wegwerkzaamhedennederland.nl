-- Embed counter (infra/embeds): which sites show Wegwerk inside their own page.
-- One row per UTC day, framing host and our page. No IP address, cookie or reader detail.
--   npx wrangler@4 d1 execute wegwerk-ingesloten --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS embeds (
  day TEXT NOT NULL,          -- 2026-12-21 (UTC)
  host TEXT NOT NULL,         -- intervalbv.sharepoint.com, or 'onbekend'
  page TEXT NOT NULL,         -- /gemeente/zaanstad/
  hits INTEGER NOT NULL,
  first_seen TEXT NOT NULL,   -- ISO time of the first ping that day
  last_seen TEXT NOT NULL,
  PRIMARY KEY (day, host, page)
);
