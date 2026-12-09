// Reads the members of a zip held in memory, line by line, with Node's own zlib and readline (no dependency, no
// `unzip` binary: a serverless function has none). Used by the revenue-growth history step for the SEC's quarterly
// data-set zips (sub.txt, num.txt). The lines are split by the same readline call the script uses on `unzip -p`
// (crlfDelay: Infinity), so both drivers see the same lines.
//
// Only what those files need: the central directory at the end of the file, members stored (method 0) or deflated
// (method 8), no encryption, no zip64 (each member is far under 4 GB). Anything else throws with the reason, and the
// step reports it instead of guessing.
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";

export type ZipMember = { name: string; method: number; compressed: number; size: number; offset: number; flags: number };

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The zip's members from its central directory. */
export function zipMembers(zip: Buffer): ZipMember[] {
  let at = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) {
    if (zip.readUInt32LE(i) === EOCD) { at = i; break; }
  }
  if (at < 0) throw new Error("not a zip file (no end-of-directory record)");
  const count = zip.readUInt16LE(at + 10);
  const dirSize = zip.readUInt32LE(at + 12);
  let p = zip.readUInt32LE(at + 16);
  if (count === 0xffff || dirSize === 0xffffffff || p === 0xffffffff) throw new Error("a zip64 file: not read by this step");
  const out: ZipMember[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== CENTRAL) throw new Error("the zip's directory is damaged");
    const flags = zip.readUInt16LE(p + 8);
    const method = zip.readUInt16LE(p + 10);
    const compressed = zip.readUInt32LE(p + 20);
    const size = zip.readUInt32LE(p + 24);
    const n = zip.readUInt16LE(p + 28);
    const m = zip.readUInt16LE(p + 30);
    const k = zip.readUInt16LE(p + 32);
    const offset = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + n).toString("utf8");
    if (compressed === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new Error(`${name}: a zip64 member, not read by this step`);
    out.push({ name, method, compressed, size, offset, flags });
    p += 46 + n + m + k;
  }
  return out;
}

/** The compressed bytes of one member (a view into the zip, not a copy). */
function memberBytes(zip: Buffer, m: ZipMember): Buffer {
  if (m.flags & 1) throw new Error(`${m.name}: encrypted`);
  if (m.method !== 0 && m.method !== 8) throw new Error(`${m.name}: compression method ${m.method} is not one this step reads`);
  const p = m.offset;
  if (p + 30 > zip.length || zip.readUInt32LE(p) !== LOCAL) throw new Error(`${m.name}: the member's header is damaged`);
  const start = p + 30 + zip.readUInt16LE(p + 26) + zip.readUInt16LE(p + 28);
  if (start + m.compressed > zip.length) throw new Error(`${m.name}: the file is cut short`);
  return zip.subarray(start, start + m.compressed);
}

/**
 * Every line of one member, handed to `onLine` in order. The member is inflated as a stream, a piece at a time, so
 * a 400 MB num.txt never sits in memory. Throws when the zip has no such member or it cannot be read.
 */
export async function eachLine(zip: Buffer, member: string, onLine: (line: string) => void): Promise<number> {
  const m = zipMembers(zip).find((x) => x.name === member);
  if (!m) throw new Error(`the zip has no ${member}`);
  const bytes = memberBytes(zip, m);
  // Fed in 4 MB pieces so the inflater never has more than one piece of work queued.
  const pieces = function* () {
    for (let i = 0; i < bytes.length; i += 4 * 1024 * 1024) yield bytes.subarray(i, Math.min(bytes.length, i + 4 * 1024 * 1024));
  };
  const source = Readable.from(pieces(), { objectMode: false });
  const input = m.method === 8 ? source.pipe(createInflateRaw()) : source;
  let lines = 0;
  await new Promise<void>((resolve, reject) => {
    const rl = createInterface({ input, crlfDelay: Infinity });
    let failed = false;
    const fail = (e: unknown) => { if (!failed) { failed = true; rl.close(); reject(e instanceof Error ? e : new Error(String(e))); } };
    source.on("error", fail);
    input.on("error", fail);
    rl.on("line", (line) => {
      if (failed) return;
      lines++;
      try { onLine(line); } catch (e) { fail(e); }
    });
    rl.on("close", () => { if (!failed) resolve(); });
  });
  return lines;
}

/** A zip with the given members, deflated: for tests (and nothing else). */
export async function makeZip(files: ReadonlyArray<{ name: string; text: string; store?: boolean }>): Promise<Buffer> {
  const zlib = await import("node:zlib");
  const { deflateRawSync } = zlib;
  // zlib.crc32 arrived in Node 22.2; this reader never checks the sum, so an older Node writes zero.
  const crc32 = (b: Buffer): number => (typeof (zlib as { crc32?: (b: Buffer) => number }).crc32 === "function" ? (zlib as unknown as { crc32: (b: Buffer) => number }).crc32(b) : 0);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = Buffer.from(f.text, "utf8");
    const data = f.store ? raw : deflateRawSync(raw);
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(raw) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(f.store ? 0 : 8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(f.store ? 0 : 8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(EOCD, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
