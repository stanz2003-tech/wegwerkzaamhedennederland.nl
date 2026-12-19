/**
 * Builds a ZIP archive in memory for the tests of src/zip.js. Not a general ZIP writer: no
 * encryption, no data descriptors, names are ASCII.
 */

import { crc32, deflateRawSync } from 'node:zlib';

const U32_MAX = 0xffffffff;

/**
 * @param {{ name: string, data: string | Buffer, store?: boolean }[]} files
 * @param {{ zip64?: boolean }=} options   zip64: write the ZIP64 end records and put every
 *   size and offset in ZIP64 extra fields, the way large archives (> 65,535 entries) are written
 * @returns {Buffer}
 */
export function makeZip(files, { zip64 = false } = {}) {
  /** @type {Buffer[]} */
  const parts = [];
  /** @type {Buffer[]} */
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = Buffer.from(file.name, 'ascii');
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8');
    const method = file.store ? 0 : 8;
    const body = file.store ? raw : deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(zip64 ? 45 : 20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(zip64 ? U32_MAX : body.length, 18);
    local.writeUInt32LE(zip64 ? U32_MAX : raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const localExtra = zip64 ? zip64Extra([raw.length, body.length]) : Buffer.alloc(0);
    local.writeUInt16LE(localExtra.length, 28);
    parts.push(local, name, localExtra, body);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(zip64 ? 45 : 20, 4);
    header.writeUInt16LE(zip64 ? 45 : 20, 6);
    header.writeUInt16LE(method, 10);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(zip64 ? U32_MAX : body.length, 20);
    header.writeUInt32LE(zip64 ? U32_MAX : raw.length, 24);
    header.writeUInt16LE(name.length, 28);
    const extra = zip64 ? zip64Extra([raw.length, body.length, offset]) : Buffer.alloc(0);
    header.writeUInt16LE(extra.length, 30);
    header.writeUInt32LE(zip64 ? U32_MAX : offset, 42);
    central.push(header, name, extra);

    offset += local.length + name.length + localExtra.length + body.length;
  }

  const cd = Buffer.concat(central);
  const cdOffset = offset;
  /** @type {Buffer[]} */
  const tail = [];
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(files.length), 24);
    record.writeBigUInt64LE(BigInt(files.length), 32);
    record.writeBigUInt64LE(BigInt(cd.length), 40);
    record.writeBigUInt64LE(BigInt(cdOffset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(cdOffset + cd.length), 8);
    locator.writeUInt32LE(1, 16);
    tail.push(record, locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 10);
  end.writeUInt32LE(zip64 ? U32_MAX : cd.length, 12);
  end.writeUInt32LE(zip64 ? U32_MAX : cdOffset, 16);
  tail.push(end);

  return Buffer.concat([...parts, cd, ...tail]);
}

/** @param {number[]} values   64-bit fields, in the order the ZIP64 extra field defines */
function zip64Extra(values) {
  const buf = Buffer.alloc(4 + values.length * 8);
  buf.writeUInt16LE(0x0001, 0);
  buf.writeUInt16LE(values.length * 8, 2);
  values.forEach((v, i) => buf.writeBigUInt64LE(BigInt(v), 4 + i * 8));
  return buf;
}
