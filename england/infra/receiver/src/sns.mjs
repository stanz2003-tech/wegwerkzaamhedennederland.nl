/**
 * Amazon SNS messages: reading the envelope and verifying its signature.
 * https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html
 *
 * Only the Street Manager permit topic is accepted, and only certificates from the SNS address of
 * its region: the receiver never fetches an address an attacker chose. The certificate is trusted
 * because it comes over HTTPS from that address (as in AWS's own message validators); of the
 * certificate only the public key is read.
 */

export const PERMIT_TOPIC = 'arn:aws:sns:eu-west-2:287813576808:prod-permit-topic';
const REGION = PERMIT_TOPIC.split(':')[3];
const CERT_URL = new RegExp(`^https://sns\\.${REGION}\\.amazonaws\\.com/SimpleNotificationService-[A-Za-z0-9]{1,64}\\.pem$`);
export const SUBSCRIBE_URL = new RegExp(`^https://sns\\.${REGION}\\.amazonaws\\.com/\\?Action=ConfirmSubscription&`);
const HASH = Object.freeze({ 1: 'SHA-1', 2: 'SHA-256' });
const TYPES = new Set(['Notification', 'SubscriptionConfirmation', 'UnsubscribeConfirmation']);
const SIGNED = Object.freeze({
  Notification: ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type'],
  SubscriptionConfirmation: ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'],
  UnsubscribeConfirmation: ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'],
});
const MAX_CERT_BYTES = 20_000;
const MAX_CACHED_KEYS = 8;

/**
 * @typedef {object} Envelope
 * @property {'Notification' | 'SubscriptionConfirmation' | 'UnsubscribeConfirmation'} Type
 * @property {string} MessageId
 * @property {string} TopicArn
 * @property {string} Message
 * @property {string} Timestamp
 * @property {string} SignatureVersion
 * @property {string} Signature
 * @property {string} SigningCertURL
 * @property {string=} Subject
 * @property {string=} Token
 * @property {string=} SubscribeURL
 */

/**
 * @param {string} text  the request body
 * @returns {Envelope | null}
 */
export function parseEnvelope(text) {
  /** @type {unknown} */
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const envelope = /** @type {Record<string, unknown>} */ (body);
  if (typeof envelope.Type !== 'string' || !TYPES.has(envelope.Type)) return null;
  const required = [...SIGNED[/** @type {keyof typeof SIGNED} */ (envelope.Type)].filter((field) => field !== 'Subject'), 'SignatureVersion', 'Signature', 'SigningCertURL'];
  if (!required.every((field) => typeof envelope[field] === 'string')) return null;
  if (envelope.Subject !== undefined && envelope.Subject !== null && typeof envelope.Subject !== 'string') return null;
  return /** @type {Envelope} */ (/** @type {unknown} */ (envelope));
}

/**
 * The text AWS signed: "Name\nvalue\n" for each signed field of the type, in this order.
 * @param {Envelope} envelope
 */
export function stringToSign(envelope) {
  const record = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (envelope));
  return SIGNED[envelope.Type]
    .filter((field) => field !== 'Subject' || (record.Subject !== undefined && record.Subject !== null))
    .map((field) => `${field}\n${record[field]}\n`)
    .join('');
}

/**
 * @param {Envelope} envelope
 * @param {{ fetchImpl: typeof fetch, keys: Map<string, Promise<Uint8Array>> }} deps  `keys` caches the
 *   public key of each certificate address for as long as the Worker instance lives
 * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
 */
export async function verifyEnvelope(envelope, { fetchImpl, keys }) {
  if (envelope.TopicArn !== PERMIT_TOPIC) return { ok: false, reason: 'topic' };
  if (!CERT_URL.test(envelope.SigningCertURL)) return { ok: false, reason: 'certificate address' };
  // Own keys only: 'constructor' or 'toString' must not pass as a version.
  if (!Object.hasOwn(HASH, envelope.SignatureVersion)) return { ok: false, reason: 'signature version' };
  const hash = HASH[/** @type {'1' | '2'} */ (envelope.SignatureVersion)];
  const signature = base64Bytes(envelope.Signature);
  if (!signature) return { ok: false, reason: 'signature encoding' };
  try {
    const spki = await publicKeyOf(envelope.SigningCertURL, fetchImpl, keys);
    const key = await crypto.subtle.importKey('spki', spki, { name: 'RSASSA-PKCS1-v1_5', hash }, false, ['verify']);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(stringToSign(envelope)));
    return valid ? { ok: true } : { ok: false, reason: 'signature' };
  } catch (err) {
    return { ok: false, reason: `certificate: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * @param {string} url @param {typeof fetch} fetchImpl
 * @param {Map<string, Promise<Uint8Array>>} keys
 */
function publicKeyOf(url, fetchImpl, keys) {
  const cached = keys.get(url);
  if (cached) return cached;
  const loading = loadPublicKey(url, fetchImpl);
  // A failed fetch is not remembered: the next message tries again.
  loading.catch(() => keys.delete(url));
  if (keys.size >= MAX_CACHED_KEYS) keys.clear();
  keys.set(url, loading);
  return loading;
}

/** @param {string} url @param {typeof fetch} fetchImpl */
async function loadPublicKey(url, fetchImpl) {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`answered ${response.status}`);
  const pem = await response.text();
  if (pem.length > MAX_CERT_BYTES) throw new Error('too large');
  const base64 = pem.replace(/-----(?:BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
  const der = base64Bytes(base64);
  if (!der) throw new Error('not PEM');
  return spkiOfCertificate(der);
}

/**
 * The SubjectPublicKeyInfo of an X.509 certificate (DER): the seventh field of tbsCertificate,
 * the sixth when the optional version field is absent.
 * @param {Uint8Array} der
 * @returns {Uint8Array}
 */
export function spkiOfCertificate(der) {
  const certificate = readTlv(der, 0);
  if (certificate.tag !== 0x30) throw new Error('not a certificate');
  const [tbs] = childrenOf(der, certificate);
  if (tbs?.tag !== 0x30) throw new Error('no tbsCertificate');
  const fields = childrenOf(der, tbs);
  const spki = fields[fields[0]?.tag === 0xa0 ? 6 : 5];
  if (spki?.tag !== 0x30) throw new Error('no public key');
  return der.slice(spki.start, spki.end);
}

/** @typedef {{ tag: number, start: number, body: number, end: number }} Tlv */

/** @param {Uint8Array} der @param {number} offset @returns {Tlv} */
function readTlv(der, offset) {
  if (offset + 2 > der.length) throw new Error('truncated');
  const tag = der[offset];
  let length = der[offset + 1];
  let header = 2;
  if (length & 0x80) {
    const bytes = length & 0x7f;
    if (bytes < 1 || bytes > 3 || offset + 2 + bytes > der.length) throw new Error('bad length');
    length = 0;
    for (let i = 0; i < bytes; i++) length = length * 256 + der[offset + 2 + i];
    header += bytes;
  }
  const end = offset + header + length;
  if (end > der.length) throw new Error('truncated');
  return { tag, start: offset, body: offset + header, end };
}

/** @param {Uint8Array} der @param {Tlv} parent */
function childrenOf(der, parent) {
  /** @type {Tlv[]} */
  const children = [];
  for (let offset = parent.body; offset < parent.end; ) {
    const child = readTlv(der, offset);
    if (child.end > parent.end) throw new Error('truncated');
    children.push(child);
    offset = child.end;
  }
  return children;
}

/** @param {string} text @returns {Uint8Array | null} */
function base64Bytes(text) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) return null;
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
