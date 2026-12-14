/**
 * Test helpers: a D1 stand-in on node:sqlite, and SNS messages signed with a key made for the
 * test (wrapped in a minimal X.509 structure, which is all the receiver reads of a certificate).
 */

import { createSign, generateKeyPairSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { PERMIT_TOPIC, stringToSign } from '../src/sns.mjs';

/** The part of the D1 API the receiver uses, on an in-memory SQLite database. */
export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  let writes = 0;
  /** @param {string} sql */
  const statement = (sql, /** @type {unknown[]} */ values = []) => ({
    sql,
    values,
    bind: (/** @type {unknown[]} */ ...bound) => statement(sql, bound),
    all: async () => ({ results: db.prepare(sql).all(...values), success: true }),
    first: async () => db.prepare(sql).get(...values) ?? null,
    run: async () => {
      const result = db.prepare(sql).run(...values);
      // SQLite repeats the count of the last INSERT after a CREATE TABLE; D1 bills rows written.
      if (/^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(sql)) writes += Number(result.changes);
      return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    },
  });
  return {
    prepare: (/** @type {string} */ sql) => statement(sql),
    batch: async (/** @type {ReturnType<typeof statement>[]} */ list) => {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const item of list) out.push(await item.run());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    exec: async (/** @type {string} */ sql) => {
      db.exec(sql);
      return { count: 1 };
    },
    tables: () => db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all().map((row) => String(row.name)),
    get writes() {
      return writes;
    },
  };
}

/** DER length bytes. @param {number} length */
function derLength(length) {
  if (length < 0x80) return Buffer.from([length]);
  const bytes = [];
  for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

/** @param {number} tag @param {Buffer[]} parts */
function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}

/** A certificate-shaped DER structure around a public key: version, serial, algorithm, issuer, validity, subject, key. */
function certificatePem(/** @type {Buffer} */ spki) {
  const sha256WithRsa = der(0x30, der(0x06, Buffer.from('2a864886f70d01010b', 'hex')), der(0x05));
  const name = der(0x30);
  const validity = der(0x30, der(0x17, Buffer.from('260101000000Z')), der(0x17, Buffer.from('360101000000Z')));
  const tbs = der(0x30, der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.from([1])), sha256WithRsa, name, validity, name, spki);
  const cert = der(0x30, tbs, sha256WithRsa, der(0x03, Buffer.from([0, 1, 2, 3])));
  const lines = cert.toString('base64').match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}

export const CERT_URL = 'https://sns.eu-west-2.amazonaws.com/SimpleNotificationService-0123456789abcdef.pem';

/** A signing key, its certificate, and a fetch that serves the certificate (and records every request). */
export function signer() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = certificatePem(publicKey.export({ type: 'spki', format: 'der' }));
  /** @type {string[]} */
  const asked = [];
  /** @param {string | URL} input */
  const fetchImpl = async (input) => {
    const url = String(input);
    asked.push(url);
    if (url === CERT_URL) return new Response(pem, { status: 200 });
    if (url.startsWith('https://sns.eu-west-2.amazonaws.com/?Action=ConfirmSubscription')) return new Response('<ConfirmSubscriptionResponse/>', { status: 200 });
    return new Response('not found', { status: 404 });
  };
  /**
   * @param {Record<string, string>} fields
   * @param {{ version?: '1' | '2' }} [options]
   */
  const sign = (fields, { version = '1' } = {}) => {
    const envelope = { SignatureVersion: version, SigningCertURL: CERT_URL, TopicArn: PERMIT_TOPIC, Timestamp: '2026-12-09T09:00:00.000Z', MessageId: 'b7c1f1d2-0000-4000-8000-000000000001', ...fields };
    const signature = createSign(version === '1' ? 'RSA-SHA1' : 'RSA-SHA256').update(stringToSign(envelope)).sign(privateKey, 'base64');
    return { ...envelope, Signature: signature };
  };
  return { sign, fetchImpl, asked };
}

/** A Street Manager permit message as it comes in the SNS `Message`. @param {string} ref @param {number} er @param {string} [eventType] */
export function permitMessage(ref, er, eventType = 'WORK_START') {
  return JSON.stringify({
    event_reference: er,
    event_type: eventType,
    event_time: '2026-12-09T08:59:00.000Z',
    object_type: 'PERMIT',
    object_reference: ref,
    version: 1,
    object_data: { permit_reference_number: ref, work_status_ref: 'in_progress', permit_status: 'granted', traffic_management_type_ref: 'road_closure', street_name: 'BANK STREET', town: 'ASHFORD', works_location_coordinates: 'POINT(601200 142700)', proposed_start_date: '2026-12-08T00:00:00.000Z', proposed_end_date: '2026-12-12T00:00:00.000Z' },
  });
}
