// The first file in a zip archive, as text, with node:zlib alone (no zip package). Server only.
// The same reading as scripts/backtest-french.mjs: the archive's index (end of central directory) sits at the end of
// the file; its first entry says where the local header is, how the data is packed (0 stored, 8 deflate) and its size.
import { inflateRawSync } from "node:zlib";

export function unzipFirst(bytes: Uint8Array, encoding: "latin1" | "utf8" = "latin1"): string | null {
  try {
    const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0 || end + 22 > zip.length) return null;
    const central = zip.readUInt32LE(end + 16);
    if (central + 46 > zip.length || zip.readUInt32LE(central) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(central + 10);
    const packed = zip.readUInt32LE(central + 20);
    const local = zip.readUInt32LE(central + 42);
    if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) return null;
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(dataAt, dataAt + packed);
    if (method === 8) return inflateRawSync(body).toString(encoding);
    if (method === 0) return body.toString(encoding);
    return null;
  } catch {
    return null;
  }
}
