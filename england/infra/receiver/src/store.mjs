/**
 * Storage of the receiver in Cloudflare D1: one table per UTC day (`events_YYYYMMDD`), one row per
 * message, no index besides the row id. A row is one D1 row write (free tier: 100,000 a day; the
 * busiest weekday of November 2026 had about 50,000 permit messages), and old days go with one
 * DROP TABLE instead of a write per deleted row.
 *
 * The export cursor is `YYYYMMDD:<row id>`: the last row the pipeline has.
 */

export const RETENTION_DAYS = 7;
const DAY_MS = 86_400_000;
/** A Worker request lasts seconds; a day's table is read only once the day has run this long. */
const SETTLE_MS = 60_000;
const TABLE = /^events_(\d{8})$/;
export const CURSOR = /^(\d{8}):(\d{1,12})$/;

/** @typedef {import('./d1.js').D1} D1 */

/** @param {number} ms */
function dayKey(ms) {
  return new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
}

/**
 * @param {D1} db
 * @param {object} record  a compact permit record
 * @param {number} nowMs   arrival time: it decides the day table
 */
export async function storeRecord(db, record, nowMs) {
  const table = `events_${dayKey(nowMs)}`;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ${table} (id INTEGER PRIMARY KEY, record TEXT NOT NULL)`),
    db.prepare(`INSERT INTO ${table} (record) VALUES (?)`).bind(JSON.stringify(record)),
  ]);
}

/** @param {D1} db @returns {Promise<string[]>}  the days that have a table, oldest first */
async function days(db) {
  const { results } = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'events_%'`).all();
  return results
    .map((row) => TABLE.exec(String(row.name))?.[1])
    .filter((day) => day !== undefined)
    .sort();
}

/**
 * The records after the cursor, oldest first.
 * @param {D1} db
 * @param {{ after?: string, limit: number, nowMs: number }} options  `after` must match CURSOR
 * @returns {Promise<{ records: object[], next: string | null, more: boolean, gap: boolean }>}
 *   `gap`: the day of the cursor has been dropped already, so messages were missed
 */
export async function exportRecords(db, { after, limit, nowMs }) {
  const cursor = after ? CURSOR.exec(after) : null;
  const fromDay = cursor?.[1];
  const fromId = cursor ? Number(cursor[2]) : 0;
  const newest = dayKey(nowMs - SETTLE_MS);
  const all = await days(db);
  const gap = fromDay !== undefined && all.length > 0 && fromDay < all[0];
  /** @type {object[]} */
  const records = [];
  let next = after ?? null;
  // Rows read, damaged ones included: a full page must end the export at its last row, or the
  // rest of that day would be skipped.
  let read = 0;
  for (const day of all) {
    if ((fromDay !== undefined && day < fromDay) || day > newest) continue;
    const asked = limit - read;
    const { results } = await db
      .prepare(`SELECT id, record FROM events_${day} WHERE id > ? ORDER BY id LIMIT ?`)
      .bind(day === fromDay ? fromId : 0, asked)
      .all();
    for (const row of results) {
      next = `${day}:${row.id}`;
      read++;
      const record = parseRecord(String(row.record));
      if (record) records.push(record);
    }
    if (results.length > 0 && results.length >= asked) return { records, next, more: true, gap };
  }
  return { records, next, more: false, gap };
}

/** @param {D1} db @param {number} nowMs */
export async function dropOldTables(db, nowMs) {
  const oldest = dayKey(nowMs - RETENTION_DAYS * DAY_MS);
  for (const day of await days(db)) {
    if (day < oldest) await db.exec(`DROP TABLE IF EXISTS events_${day}`);
  }
}

/** @param {string} text @returns {object | null} */
function parseRecord(text) {
  try {
    const value = JSON.parse(text);
    return typeof value === 'object' && value !== null ? value : null;
  } catch {
    // A row the receiver wrote itself; if one is damaged, the others still go out.
    return null;
  }
}
