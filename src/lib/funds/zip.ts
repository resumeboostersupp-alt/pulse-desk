// fund1: one member of a zip archive without the whole archive. The archive's index stands at its end; it says where each
// member begins and how long it is, so a few ranged reads bring only what is needed. Pure but for node:zlib. No zip64:
// an archive that needs it (4 GB) is refused.
import { crc32, createInflateRaw, inflateRawSync, constants } from "node:zlib";

export type Entry = { name: string; method: number; crc: number; packed: number; size: number; at: number };
export type Directory = { entries: Entry[]; start: number };

/** The index of an archive of `total` bytes from its last bytes, or null when they do not hold it whole. */
export function directoryOf(tail: Uint8Array, total: number): Directory | null {
  const b = Buffer.from(tail.buffer, tail.byteOffset, tail.byteLength), end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > b.length) return null;
  const n = b.readUInt16LE(end + 10), start = b.readUInt32LE(end + 16);
  let at = start - (total - b.length);
  if (start === 0xffffffff || at < 0 || !n) return null;
  const entries: Entry[] = [];
  for (let i = 0; i < n; i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLen = b.readUInt16LE(at + 28), e: Entry = { name: b.toString("latin1", at + 46, at + 46 + nameLen), method: b.readUInt16LE(at + 10), crc: b.readUInt32LE(at + 16), packed: b.readUInt32LE(at + 20), size: b.readUInt32LE(at + 24), at: b.readUInt32LE(at + 42) };
    if (e.packed === 0xffffffff || e.size === 0xffffffff || e.at === 0xffffffff || e.at + e.packed > start) return null;
    entries.push(e);
    at += 46 + nameLen + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return { entries, start };
}

export type Piece = { from: number; to: number };
/** The reads (both ends counted) that bring the named members: neighbours in one stretch, cut at `most` bytes. */
export function piecesFor(dir: Directory, names: readonly string[], most: number): Piece[] {
  const by = [...dir.entries].sort((a, b) => a.at - b.at), out: Piece[] = [];
  let open: Piece | null = null;
  const stretches: Piece[] = [];
  by.forEach((e, i) => {
    if (!names.includes(e.name)) { open = null; return; }
    const to = (by[i + 1]?.at ?? dir.start) - 1;
    if (open) open.to = to;
    else stretches.push((open = { from: e.at, to }));
  });
  for (const s of stretches) for (let at = s.from; at <= s.to; at += most) out.push({ from: at, to: Math.min(s.to, at + most - 1) });
  return out;
}

/** The packed bytes of a member out of the pieces read (each beside its place), or null when some are missing. */
export function packedOf(e: Entry, have: readonly { from: number; bytes: Uint8Array }[]): Buffer | null {
  const take = (from: number, to: number): Buffer | null => {
    const parts: Buffer[] = [];
    let at = from;
    for (const p of [...have].sort((a, b) => a.from - b.from)) {
      if (p.from > at || p.from + p.bytes.length <= at) continue;
      const b = Buffer.from(p.bytes.buffer, p.bytes.byteOffset, p.bytes.byteLength).subarray(at - p.from, Math.min(p.bytes.length, to - p.from));
      parts.push(b); at += b.length;
      if (at >= to) return parts.length === 1 ? parts[0] : Buffer.concat(parts);
    }
    return null;
  };
  const head = take(e.at, e.at + 30);
  if (!head || head.readUInt32LE(0) !== 0x04034b50) return null;
  const from = e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  return e.packed ? take(from, from + e.packed) : Buffer.alloc(0);
}
/** The text at the start of a member from the bytes that follow its local header: as much as can be unpacked. */
export function beginning(first: Uint8Array): string | null {
  const b = Buffer.from(first.buffer, first.byteOffset, first.byteLength);
  if (b.length < 30 || b.readUInt32LE(0) !== 0x04034b50) return null;
  const body = b.subarray(30 + b.readUInt16LE(26) + b.readUInt16LE(28)), method = b.readUInt16LE(8);
  try {
    return method === 0 ? body.toString("utf8") : method === 8 ? inflateRawSync(body, { finishFlush: constants.Z_SYNC_FLUSH }).toString("utf8") : null;
  } catch { return null; }
}
/** Hands every line of a member to `line`, unpacking as it goes; throws when the checksum or the size is not the index's. */
export async function eachLine(e: Entry, packed: Buffer, line: (text: string) => void): Promise<number> {
  if (e.method !== 8 && e.method !== 0) throw new Error(`${e.name}: packed in a way this reader does not know (${e.method})`);
  let rest = "", crc = 0, size = 0, n = 0;
  const text = new TextDecoder("utf-8"), eat = (chunk: Buffer) => {
    crc = crc32(chunk, crc); size += chunk.length;
    const parts = (rest + text.decode(chunk, { stream: true })).split("\n");
    rest = parts.pop() ?? "";
    for (const p of parts) { n++; line(p.endsWith("\r") ? p.slice(0, -1) : p); }
  };
  if (e.method === 0) eat(packed);
  else {
    const z = createInflateRaw({ chunkSize: 1 << 18 });
    z.end(packed);
    for await (const c of z) eat(c as Buffer);
  }
  if (rest) { n++; line(rest); }
  if (size !== e.size || crc >>> 0 !== e.crc >>> 0) throw new Error(`${e.name}: not whole (checksum or size differs)`);
  return n;
}
