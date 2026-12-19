import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEnvelope, PERMIT_TOPIC, spkiOfCertificate, stringToSign, verifyEnvelope } from '../src/sns.mjs';
import { CERT_URL, permitMessage, signer } from './helpers.mjs';

test('stringToSign: the fields AWS signs, in their order, Subject only when present', () => {
  const base = { Type: 'Notification', MessageId: 'm1', TopicArn: 'arn', Message: 'hello', Timestamp: 't', SignatureVersion: '1', Signature: 's', SigningCertURL: 'c' };
  assert.equal(stringToSign(base), 'Message\nhello\nMessageId\nm1\nTimestamp\nt\nTopicArn\narn\nType\nNotification\n');
  assert.equal(stringToSign({ ...base, Subject: 'subj' }), 'Message\nhello\nMessageId\nm1\nSubject\nsubj\nTimestamp\nt\nTopicArn\narn\nType\nNotification\n');
  const confirm = { ...base, Type: 'SubscriptionConfirmation', Token: 'tok', SubscribeURL: 'https://x' };
  assert.equal(stringToSign(confirm), 'Message\nhello\nMessageId\nm1\nSubscribeURL\nhttps://x\nTimestamp\nt\nToken\ntok\nTopicArn\narn\nType\nSubscriptionConfirmation\n');
});

test('parseEnvelope: only a JSON object with the SNS fields as text', () => {
  const { sign } = signer();
  const good = sign({ Type: 'Notification', Message: permitMessage('KC001', 1) });
  assert.deepEqual(parseEnvelope(JSON.stringify(good)), good);
  for (const bad of ['not json', '[]', 'null', JSON.stringify({ ...good, Type: 'Other' }), JSON.stringify({ ...good, Message: 42 }), JSON.stringify({ ...good, Signature: undefined }), JSON.stringify({ ...good, Subject: 7 })]) {
    assert.equal(parseEnvelope(bad), null, bad);
  }
});

test('verifyEnvelope: a message signed by the certificate at an SNS address of the permit topic is accepted', async () => {
  const { sign, fetchImpl, asked } = signer();
  const keys = new Map();

  for (const version of /** @type {const} */ (['1', '2'])) {
    const envelope = sign({ Type: 'Notification', Message: permitMessage('KC001', 1) }, { version });
    assert.deepEqual(await verifyEnvelope(envelope, { fetchImpl, keys }), { ok: true });
  }
  // The certificate is fetched once per run of the Worker, not per message.
  assert.deepEqual(asked, [CERT_URL]);
});

test('verifyEnvelope: everything else is refused, without fetching anything from an address in the message', async () => {
  const { sign, fetchImpl, asked } = signer();
  const other = signer();
  const keys = new Map();
  const notification = sign({ Type: 'Notification', Message: permitMessage('KC001', 1) });

  const refused = {
    'another topic': { ...notification, TopicArn: 'arn:aws:sns:eu-west-2:287813576808:prod-activity-topic' },
    'a changed message': { ...notification, Message: permitMessage('KC001', 2) },
    'signed by someone else': { ...notification, Signature: other.sign({ Type: 'Notification', Message: notification.Message }).Signature },
    'a certificate elsewhere': { ...notification, SigningCertURL: 'https://evil.example/SimpleNotificationService-0123.pem' },
    'a look-alike host': { ...notification, SigningCertURL: 'https://sns.eu-west-2.amazonaws.com.evil.example/SimpleNotificationService-0123.pem' },
    'plain http': { ...notification, SigningCertURL: CERT_URL.replace('https', 'http') },
    'an unknown signature version': { ...notification, SignatureVersion: '3' },
    // Security review, 9 December 2026: names every object has must not pass as a version.
    'a signature version named like an object property': { ...notification, SignatureVersion: 'constructor' },
    'a signature that is not base64': { ...notification, Signature: '%%%' },
  };
  for (const [name, envelope] of Object.entries(refused)) {
    const result = await verifyEnvelope(envelope, { fetchImpl, keys });
    assert.equal(result.ok, false, name);
  }
  assert.ok(asked.every((url) => url === CERT_URL));
  // Refused before any certificate is fetched, for the right reason.
  const named = await verifyEnvelope(refused['a signature version named like an object property'], { fetchImpl, keys });
  assert.equal(/** @type {{ reason: string }} */ (named).reason, 'signature version');
});

test('verifyEnvelope: a certificate that cannot be fetched or read is a refusal, not a crash', async () => {
  const { sign } = signer();
  const envelope = sign({ Type: 'Notification', Message: permitMessage('KC001', 1) });
  const down = async () => new Response('down', { status: 503 });
  const junk = async () => new Response('-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n', { status: 200 });

  assert.deepEqual(await verifyEnvelope(envelope, { fetchImpl: down, keys: new Map() }), { ok: false, reason: 'certificate: answered 503' });
  assert.equal((await verifyEnvelope(envelope, { fetchImpl: junk, keys: new Map() })).ok, false);
});

test('spkiOfCertificate: refuses what is not a certificate', () => {
  for (const bytes of [new Uint8Array([]), new Uint8Array([0x30, 0x85, 1, 1, 1, 1, 1]), new Uint8Array([0x30, 0x05, 0x30, 0x10, 0, 0, 0]), new Uint8Array([0x04, 0x00])]) {
    assert.throws(() => spkiOfCertificate(bytes));
  }
  assert.equal(PERMIT_TOPIC, 'arn:aws:sns:eu-west-2:287813576808:prod-permit-topic');
});
