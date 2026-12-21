/**
 * The receiver's journal in D1 (table `sns_journal`): every subscription message it gets, and the
 * first refused permit message per reason, with the time, the topic and what became of it. The
 * SNS confirmation link is kept, so a confirmation that went wrong can be called by hand within
 * its three days. Read it with:
 *
 *   npx wrangler@4 d1 execute roadworks-england-receiver --remote --command "SELECT * FROM sns_journal ORDER BY id DESC LIMIT 20"
 *
 * Written only for rare events: permit messages that are stored add no write here.
 */

export const KEEP = 500;

/** @typedef {import('./d1.js').D1} D1 */
/** @typedef {{ type: string, topic: string, outcome: string, subscribeUrl?: string }} Entry */

/**
 * @param {D1} db @param {Entry} entry @param {number} nowMs
 * @returns {Promise<void>}  rejects when D1 does; the caller decides what that means
 */
export async function note(db, entry, nowMs) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS sns_journal (id INTEGER PRIMARY KEY, at TEXT NOT NULL, type TEXT NOT NULL, topic TEXT NOT NULL, outcome TEXT NOT NULL, subscribe_url TEXT)'),
    db
      .prepare('INSERT INTO sns_journal (at, type, topic, outcome, subscribe_url) VALUES (?, ?, ?, ?, ?)')
      .bind(new Date(nowMs).toISOString(), entry.type, entry.topic.slice(0, 200), entry.outcome.slice(0, 200), entry.subscribeUrl?.slice(0, 2000) ?? null),
    db.prepare('DELETE FROM sns_journal WHERE id <= (SELECT MAX(id) FROM sns_journal) - ?').bind(KEEP),
  ]);
}
