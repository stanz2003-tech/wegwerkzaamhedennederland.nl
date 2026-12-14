import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { openZip } from '../src/zip.js';
import { makeZip } from './helpers/make-zip.js';

const dir = mkdtempSync(join(tmpdir(), 'roadworks-zip-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** @param {string} name @param {Buffer} bytes */
function onDisk(name, bytes) {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
}

const FILES = [
  { name: 'a_work_start_event_2026-11-10_09-29-23-7740.json', data: JSON.stringify({ event_reference: 1, n: 'a'.repeat(500) }) },
  { name: 'b_permit_granted_event_2026-11-10_09-30-00-0000.json', data: '{"event_reference":2}', store: true },
  { name: 'folder/c.json', data: '' },
];

// Security review, 9 December 2026: the archive comes from a government host, but a ZIP bomb
// (a small entry that inflates to gigabytes) must not take the replay job down with it.
test('refuses an entry bigger than the cap, also when the index understates its size', () => {
  const zip = openZip(onDisk('capped.zip', makeZip(FILES)), { maxEntryBytes: 100 });
  try {
    const [big, small] = [...zip.entries()];
    assert.throws(() => zip.read(big), /larger than 100 bytes/);
    assert.throws(() => zip.read({ ...big, size: 10 }), /larger than 100 bytes/);
    assert.equal(zip.read(small).toString('utf8'), FILES[1].data);
  } finally {
    zip.close();
  }
});

test('lists the entries of an archive in order and reads deflated and stored ones', () => {
  const zip = openZip(onDisk('plain.zip', makeZip(FILES)));
  try {
    assert.equal(zip.count, 3);
    const entries = [...zip.entries()];
    assert.deepEqual(entries.map((e) => e.name), FILES.map((f) => f.name));
    assert.equal(zip.read(entries[0]).toString('utf8'), FILES[0].data);
    assert.equal(zip.read(entries[1]).toString('utf8'), FILES[1].data);
    assert.equal(zip.read(entries[2]).length, 0);
    assert.equal(entries[0].size, Buffer.byteLength(FILES[0].data));
  } finally {
    zip.close();
  }
});

test('reads a ZIP64 archive: counts, sizes and offsets come from the 64-bit fields', () => {
  // The monthly Street Manager archive has about a million entries, far past the 16-bit count.
  const zip = openZip(onDisk('big.zip', makeZip(FILES, { zip64: true })));
  try {
    assert.equal(zip.count, 3);
    const entries = [...zip.entries()];
    assert.deepEqual(entries.map((e) => e.name), FILES.map((f) => f.name));
    assert.equal(zip.read(entries[0]).toString('utf8'), FILES[0].data);
    assert.equal(zip.read(entries[1]).toString('utf8'), FILES[1].data);
  } finally {
    zip.close();
  }
});

test('finds the end record behind an archive comment', () => {
  const bytes = makeZip(FILES);
  const withComment = Buffer.concat([bytes, Buffer.from('downloaded from the open data bucket')]);
  withComment.writeUInt16LE(36, bytes.length - 2);
  const zip = openZip(onDisk('comment.zip', withComment));
  try {
    assert.equal([...zip.entries()].length, 3);
  } finally {
    zip.close();
  }
});

test('rejects a file that is not a ZIP archive', () => {
  assert.throws(() => openZip(onDisk('not.zip', Buffer.from('<html>Access Denied</html>'.repeat(10)))), /not a ZIP archive/);
});

test('rejects a truncated archive instead of returning half of it', () => {
  const bytes = makeZip(FILES);
  assert.throws(() => openZip(onDisk('cut.zip', bytes.subarray(0, bytes.length - 40))), /not a ZIP archive|truncated/);
});

test('rejects an entry with a compression method it cannot read', () => {
  const bytes = makeZip([{ name: 'x.json', data: 'hello', store: true }]);
  // Method 14 (LZMA) in both headers.
  bytes.writeUInt16LE(14, 8);
  bytes.writeUInt16LE(14, bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 10);
  const zip = openZip(onDisk('lzma.zip', bytes));
  try {
    const [entry] = [...zip.entries()];
    assert.throws(() => zip.read(entry), /compression method 14/);
  } finally {
    zip.close();
  }
});
