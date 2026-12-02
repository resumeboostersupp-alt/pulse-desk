// Polygon block -> unix time, for Polymarket trades (their `timestamp` column is empty).
// FROZEN before any result was read. Reads only polymarket/blocks (block_number, timestamp).
//
// The table: data/cache/becker/blockts_step20.bin, an Int32 little-endian array where entry i is
// the unix time (seconds) of block 20*i, or 0 when that block is missing from the archive.
// Entries cover blocks 0 .. 82,500,000 (4,125,001 entries, 16,500,004 bytes). It is kept under
// data/cache/becker/ (over 5 MB, beside the archive it is built from) and is rebuilt exactly by:
//
//   node scripts/atlas/block-times.mjs build      # one pass over the 785 block files (~843 MB)
//   node scripts/atlas/block-times.mjs check      # stats + sha256 of the table
//
// The build is deterministic: files are read in numeric block order, the array starts at zero and
// only blocks that are multiples of 20 are written, so the same archive gives the same bytes.
//
// Lookup (blockTimeLookup): time of block b = linear interpolation between the nearest stored
// multiples of 20 on each side that are present (block times on Polygon are ~2 s apart, so the
// error is under a second inside a 20-block step). Outside the covered range, or with no stored
// neighbour within MAX_GAP_STEPS steps on either side: NaN, and the caller drops the trade and
// counts it.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { REPO, POLY, readRows } from "./archive-io.mjs";

export const STEP = 20;
export const MAX_BLOCK = 82_500_000;
export const TABLE_PATH = REPO + "data/cache/becker/blockts_step20.bin";
export const MAX_GAP_STEPS = 50; // 1,000 blocks (~35 min) of missing data at most is bridged

export function buildTable(out = TABLE_PATH) {
  return (async () => {
    const dir = POLY + "blocks/";
    const ts = new Int32Array(Math.ceil(MAX_BLOCK / STEP) + 1);
    const files = readdirSync(dir).filter((f) => f.endsWith(".parquet")).sort((a, b) => +a.split("_")[1] - +b.split("_")[1]);
    let n = 0, missing = 0, nonMono = 0, bad = 0, outOfRange = 0, prevB = -1, prevT = 0;
    for (const f of files) {
      const rows = await readRows(dir + f, ["block_number", "timestamp"]);
      for (const [bn, t] of rows) {
        const b = Number(bn), s = Math.floor(Date.parse(t) / 1000);
        if (!Number.isFinite(b) || !Number.isFinite(s)) { bad++; continue; }
        if (b > MAX_BLOCK) { outOfRange++; continue; }
        n++;
        if (prevB >= 0) { if (b > prevB + 1) missing += b - prevB - 1; if (s < prevT) nonMono++; }
        prevB = b; prevT = s;
        if (b % STEP === 0) ts[b / STEP] = s;
      }
    }
    writeFileSync(out, Buffer.from(ts.buffer));
    return { files: files.length, blocks: n, missingBlocks: missing, nonMonotonic: nonMono, badRows: bad, outOfRange, lastBlock: prevB, lastTime: new Date(prevT * 1000).toISOString() };
  })();
}

export function sha256File(path) { return createHash("sha256").update(readFileSync(path)).digest("hex"); }

/** Returns blockTime(b) -> unix seconds (fractional) or NaN. */
export function blockTimeLookup(path = TABLE_PATH) {
  if (!existsSync(path)) throw new Error(`missing ${path}; run: node scripts/atlas/block-times.mjs build`);
  const buf = readFileSync(path);
  const ts = new Int32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  const last = ts.length - 1;
  const left = (i) => { for (let k = i, g = 0; k >= 0 && g <= MAX_GAP_STEPS; k--, g++) if (ts[k] !== 0) return k; return -1; };
  const right = (i) => { for (let k = i, g = 0; k <= last && g <= MAX_GAP_STEPS; k++, g++) if (ts[k] !== 0) return k; return -1; };
  return (bn) => {
    const b = Number(bn);
    if (!Number.isFinite(b) || b < 0 || b > MAX_BLOCK) return NaN;
    const i = Math.floor(b / STEP);
    if (b === i * STEP && ts[i] !== 0) return ts[i];
    const l = left(i), r = right(b === i * STEP ? i : i + 1);
    if (l < 0 || r < 0) return NaN;
    if (l === r) return ts[l];
    const bl = l * STEP, br = r * STEP;
    return ts[l] + ((ts[r] - ts[l]) * (b - bl)) / (br - bl);
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const mode = process.argv[2];
  if (mode === "build") {
    const t0 = Date.now();
    const stats = await buildTable();
    console.log(JSON.stringify({ ...stats, seconds: (Date.now() - t0) / 1000, bytes: readFileSync(TABLE_PATH).length, sha256: sha256File(TABLE_PATH) }));
  } else if (mode === "check") {
    const buf = readFileSync(TABLE_PATH); const ts = new Int32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    let present = 0, first = -1, lastI = -1; for (let i = 0; i < ts.length; i++) if (ts[i] !== 0) { present++; if (first < 0) first = i; lastI = i; }
    const bt = blockTimeLookup();
    const probe = [4_000_000, 4_000_007, 40_000_013, 82_400_001, 82_468_431, 90_000_000].map((b) => [b, Number.isFinite(bt(b)) ? new Date(bt(b) * 1000).toISOString() : "NaN"]);
    console.log(JSON.stringify({ bytes: buf.length, entries: ts.length, present, absentInsideRange: lastI - first + 1 - present, firstBlock: first * STEP, lastBlock: lastI * STEP, probe, sha256: sha256File(TABLE_PATH) }));
  } else {
    console.error("usage: block-times.mjs build | check"); process.exit(2);
  }
}
