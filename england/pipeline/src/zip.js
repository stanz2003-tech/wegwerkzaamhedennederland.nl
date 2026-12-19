/**
 * Reads entries out of a ZIP archive on disk without unpacking it: the monthly Street Manager
 * archive is about 1 GB with a million small JSON files, and a full extract would write them
 * all to disk first. Supports stored and deflated entries and ZIP64 (64-bit counts, sizes and
 * offsets). Not supported: encryption, multi-disk archives, other compression methods.
 *
 * Format: https://pkware.cachefly.net/webdocs/APPNOTE/APPNOTE-6.3.9.TXT
 */

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const END_SIG = 0x06054b50;
const END64_SIG = 0x06064b50;
const END64_LOCATOR_SIG = 0x07064b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;
/** The end record is 22 bytes plus a comment of at most 65,535 bytes. */
const END_SEARCH_BYTES = 22 + U16_MAX;
const ZIP64_EXTRA_ID = 0x0001;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

/**
 * @typedef {object} ZipEntry
 * @property {string} name
 * @property {number} method            0 = stored, 8 = deflate
 * @property {number} compressedSize
 * @property {number} size              uncompressed size in bytes
 * @property {number} offset            position of the local file header
 */

/**
 * The largest entry `read` returns. A Street Manager message is a few KB (an SNS message is at most
 * 256 KB), so 16 MB is generous, and a ZIP bomb (a small entry that inflates to gigabytes) fails
 * instead of filling the memory of the replay job.
 */
export const MAX_ENTRY_BYTES = 16 * 1024 * 1024;

/**
 * @param {string} path
 * @param {{ maxEntryBytes?: number }=} options
 * @returns {{ count: number, entries: () => Generator<ZipEntry>, read: (entry: ZipEntry) => Buffer, close: () => void }}
 */
export function openZip(path, { maxEntryBytes = MAX_ENTRY_BYTES } = {}) {
  const fd = openSync(path, 'r');
  try {
    const fileSize = fstatSync(fd).size;
    const { count, cdOffset, cdSize } = readEnd(fd, fileSize, path);
    if (cdOffset + cdSize > fileSize) throw new Error(`${path} is truncated: the file index points past the end of the file`);
    const directory = readAt(fd, cdOffset, cdSize);
    return {
      count,
      entries: () => centralEntries(directory, count, path),
      read: (entry) => readEntry(fd, entry, path, maxEntryBytes),
      close: () => closeSync(fd),
    };
  } catch (err) {
    closeSync(fd);
    throw err;
  }
}

/**
 * @param {number} fd @param {number} position @param {number} length
 * @returns {Buffer}
 */
function readAt(fd, position, length) {
  const buf = Buffer.allocUnsafe(length);
  let done = 0;
  while (done < length) {
    const n = readSync(fd, buf, done, length - done, position + done);
    if (n === 0) throw new Error('unexpected end of file');
    done += n;
  }
  return buf;
}

/**
 * Locates the central directory from the end-of-central-directory record, or from the ZIP64
 * records when the classic fields are saturated.
 * @param {number} fd @param {number} fileSize @param {string} path
 */
function readEnd(fd, fileSize, path) {
  const tailSize = Math.min(fileSize, END_SEARCH_BYTES);
  const tailStart = fileSize - tailSize;
  const tail = readAt(fd, tailStart, tailSize);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    // The comment length in the record must reach exactly the end of the file.
    if (tail.readUInt32LE(i) === END_SIG && i + 22 + tail.readUInt16LE(i + 20) === tail.length) {
      at = i;
      break;
    }
  }
  if (at < 0) throw new Error(`${path} is not a ZIP archive (no end record found)`);

  let count = tail.readUInt16LE(at + 10);
  let cdSize = tail.readUInt32LE(at + 12);
  let cdOffset = tail.readUInt32LE(at + 16);
  if (count !== U16_MAX && cdSize !== U32_MAX && cdOffset !== U32_MAX) return { count, cdOffset, cdSize };

  const locatorAt = at - 20;
  if (locatorAt < 0 || tail.readUInt32LE(locatorAt) !== END64_LOCATOR_SIG) {
    throw new Error(`${path} is truncated: ZIP64 locator missing`);
  }
  const recordOffset = Number(tail.readBigUInt64LE(locatorAt + 8));
  if (recordOffset + 56 > fileSize) throw new Error(`${path} is truncated: ZIP64 end record missing`);
  const record = readAt(fd, recordOffset, 56);
  if (record.readUInt32LE(0) !== END64_SIG) throw new Error(`${path} is truncated: ZIP64 end record missing`);
  count = Number(record.readBigUInt64LE(32));
  cdSize = Number(record.readBigUInt64LE(40));
  cdOffset = Number(record.readBigUInt64LE(48));
  return { count, cdOffset, cdSize };
}

/**
 * @param {Buffer} directory @param {number} count @param {string} path
 * @returns {Generator<ZipEntry>}
 */
function* centralEntries(directory, count, path) {
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > directory.length || directory.readUInt32LE(p) !== CENTRAL_SIG) {
      throw new Error(`${path}: file index is damaged at entry ${i + 1} of ${count}`);
    }
    const method = directory.readUInt16LE(p + 10);
    let compressedSize = directory.readUInt32LE(p + 20);
    let size = directory.readUInt32LE(p + 24);
    const nameLength = directory.readUInt16LE(p + 28);
    const extraLength = directory.readUInt16LE(p + 30);
    const commentLength = directory.readUInt16LE(p + 32);
    let offset = directory.readUInt32LE(p + 42);
    const name = directory.toString('utf8', p + 46, p + 46 + nameLength);

    if (size === U32_MAX || compressedSize === U32_MAX || offset === U32_MAX) {
      // ZIP64 extra field: only the saturated values are present, in this fixed order.
      const extraEnd = p + 46 + nameLength + extraLength;
      let x = p + 46 + nameLength;
      while (x + 4 <= extraEnd) {
        const id = directory.readUInt16LE(x);
        const length = directory.readUInt16LE(x + 2);
        if (id === ZIP64_EXTRA_ID) {
          let q = x + 4;
          if (size === U32_MAX) {
            size = Number(directory.readBigUInt64LE(q));
            q += 8;
          }
          if (compressedSize === U32_MAX) {
            compressedSize = Number(directory.readBigUInt64LE(q));
            q += 8;
          }
          if (offset === U32_MAX) offset = Number(directory.readBigUInt64LE(q));
          break;
        }
        x += 4 + length;
      }
    }

    yield { name, method, compressedSize, size, offset };
    p += 46 + nameLength + extraLength + commentLength;
  }
}

/**
 * @param {number} fd @param {ZipEntry} entry @param {string} path @param {number} maxBytes
 * @returns {Buffer}
 */
function readEntry(fd, entry, path, maxBytes) {
  if (entry.method !== METHOD_STORED && entry.method !== METHOD_DEFLATE) {
    throw new Error(`${path}: ${entry.name} uses compression method ${entry.method}, which is not supported`);
  }
  const tooBig = () => new Error(`${path}: ${entry.name} is larger than ${maxBytes} bytes; refusing to read it`);
  // The compressed bytes are read into memory as a whole, so their size is capped as well.
  if (entry.size > maxBytes || entry.compressedSize > maxBytes) throw tooBig();
  const local = readAt(fd, entry.offset, 30);
  if (local.readUInt32LE(0) !== LOCAL_SIG) throw new Error(`${path}: ${entry.name} has no local header where the index says`);
  // Name and extra field lengths can differ from the central directory, so read them here.
  const dataStart = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
  if (entry.compressedSize === 0) return Buffer.alloc(0);
  const body = readAt(fd, dataStart, entry.compressedSize);
  if (entry.method === METHOD_STORED) return body;
  // The index can understate the size: the inflater itself stops at the cap.
  try {
    return inflateRawSync(body, { maxOutputLength: maxBytes });
  } catch (err) {
    if (err instanceof RangeError || /** @type {{ code?: string }} */ (err).code === 'ERR_BUFFER_TOO_LARGE') throw tooBig();
    throw err;
  }
}
