// bp6 (beat the price, round 6 of 30, 2026-12-26): why bp5's NBM dry read at 12-26 21:03Z missed KBOS and KMDW, and the
// fix. bp5's reader kept whatever followed a station's header to the end of the range that found it; a real NBP block is
// about 3.3 KB, so a header found near the end of a 6 KB probe (or of the seeded window) kept a block cut before its TXN
// rows, the parser found no TXNP5 row and the station was reported missing. The fix reads the block from its header when
// the range ended inside it. A fake bucket in the published layout (research/sources4-verdicts.md section 15); no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bp5Params } from "../bp5/params.ts";
import { BLOCK_BYTES, readBoardBulletin, wholeBlock } from "../bp5/nbm-read.server.ts";
import { parseNbpBlock } from "../sources4/parse.ts";
import { readFileSync } from "node:fs";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const P = bp5Params.nbm;
const H = 3600_000;
const CYCLE = Date.UTC(2026, 11, 26, 19);
const NOW = CYCLE + 100 * 60_000;
const pad = (n: number) => String(n).padStart(3, " ");

/** One station block with every row group of the published layout (TXN, then wind, gust, rain, snow, ice, pressure). */
function realBlock(id: string, hi: number): string {
  const d = new Date(CYCLE);
  const head = ` ${id.padEnd(6)}  NBM  NBP GUIDANCE    ${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/${d.getUTCFullYear()}  1900 UTC`;
  // 19 UTC cycle: FHR 17 is 12 UTC next morning (a low), FHR 29 the 00 UTC after it (a high), and so on.
  const fhr = Array.from({ length: 16 }, (_, i) => 17 + 12 * i);
  const base = fhr.map((_, i) => (i % 2 === 0 ? hi - 12 : hi));
  const row = (label: string, xs: number[]) => ` ${label.padEnd(5)} ${xs.map((x, i) => pad(x) + (i % 2 === 0 ? "|" : "")).join("")}`;
  const rows = [row("FHR", fhr), row("TXNMN", base), row("TXNSD", base.map(() => 2))];
  for (const p of [1, 2, 5, 7, 9]) rows.push(row(`TXNP${p}`, base.map((x) => x + p - 5)));
  for (const g of ["WSP", "W24", "G24", "Q24", "S24", "I24", "SLP"]) for (const p of [1, 2, 5, 7, 9]) rows.push(row(`${g}P${p}`, base.map(() => p)));
  return [head, "    SUN 27| MON 28| TUE 29| WED 30| THU 31| FRI 01| SAT 02| SUN 03|", " UTC    12| 00  12| 00  12| 00  12| 00  12| 00  12| 00  12| 00  12| 00", ...rows, "     ", ""].join("\n");
}
const L = (k: number) => String.fromCharCode(65 + k);
/** About 1,500 stations in ASCII order (numeric ids first), `shift` numeric ones more to move every offset. */
function bulletin(shift: number): string {
  const ids = new Set<string>(P.stations);
  for (let i = 0; i < 300 + shift; i++) ids.add(String(10000 + i * 7).padStart(6, "0"));
  for (let a = 0; a < 26; a++) for (let b = 0; b < 26; b++) if ((a + b) % 3 === 0) ids.add(`K${L(a)}${L(b)}A`);
  return "1\n\n" + [...ids].sort().map((id) => realBlock(id, 40 + (id.charCodeAt(2) % 20))).join("");
}
function bucket(text: string) {
  const key = "blend.20261226/19/text/blend_nbptx.t19z";
  const asked: string[] = [];
  const fetchImpl = (async (url: string, init: { headers?: Record<string, string> } = {}) => {
    if (String(url).includes("list-type=2")) return new Response(`<ListBucketResult><Contents><Key>${key}</Key><Size>${text.length}</Size></Contents></ListBucketResult>`, { status: 200 });
    const m = /bytes=(\d+)-(\d+)/.exec(init.headers?.Range ?? "");
    if (!m) return new Response("whole file refused in this test", { status: 400 });
    asked.push(init.headers!.Range!);
    return new Response(text.slice(Number(m[1]), Number(m[2]) + 1), { status: 206 });
  }) as unknown as typeof fetch;
  return { fetchImpl, asked };
}
const headerAt = (text: string, id: string) => text.indexOf(`\n ${id.padEnd(6)}  NBM`) + 1;

test("a real-size block is about 3 KB with its TXN rows in its first kilobyte, and parses whole", () => {
  const b = realBlock("KBOS", 41);
  assert.ok(b.length > 2500 && b.length < BLOCK_BYTES / 2, `${b.length}`);
  const s = parseNbpBlock(b, "KBOS")!;
  assert.equal(s.cycle, new Date(CYCLE).toISOString());
  assert.deepEqual(s.temps.find((t) => t.kind === "high"), { kind: "high", date: "2026-12-27", p10: 37, p50: 41, p90: 45, mean: 41, sd: 2, validAt: "2026-12-28T00:00:00.000Z" });
  // The cut bp5 kept: the header and a line of dates, no TXN rows.
  assert.equal(parseNbpBlock(b.slice(0, 120), "KBOS"), null);
});

test("the real KBOS block of the 12-26 19 UTC bulletin (NOAA open data, read by bp6's one dry read): whole it parses; cut where bp5's probe ended it does not", () => {
  const real = readFileSync(new URL("../__fixtures__/bp6/nbp-kbos-2026-12-26T19.txt", import.meta.url), "utf8");
  assert.equal(real.length, 3680);
  const s = parseNbpBlock(real, "KBOS")!;
  assert.equal(s.cycle, "2026-12-26T19:00:00.000Z");
  const hi = s.temps.find((t) => t.kind === "high" && t.date === "2026-12-27")!;
  assert.deepEqual([hi.p10, hi.p50, hi.p90], [47, 48, 50]);
  const lo = s.temps.find((t) => t.kind === "low" && t.date === "2026-12-27")!;
  assert.deepEqual([lo.p10, lo.p50, lo.p90], [34, 36, 37]);
  // The live probe that found KBOS's header ended 481 bytes after it: bp5 parsed those 481 bytes and found no TXNP5 row.
  assert.equal(parseNbpBlock(real.slice(0, 481), "KBOS"), null);
  assert.equal(wholeBlock(real.slice(0, 481), 0, 13_571_917, 34_680_092), null, "a cut block is not taken as whole");
});

test("wholeBlock: the block up to the next header, the file's last block, or null when the range ends inside the block", () => {
  const text = "1\n\n" + realBlock("KBOS", 41) + realBlock("KBOT", 50);
  const at = headerAt(text, "KBOS");
  assert.equal(wholeBlock(text, at, 0, text.length), realBlock("KBOS", 41));
  assert.equal(wholeBlock(text.slice(0, at + 500), at, 0, text.length), null);
  const last = headerAt(text, "KBOT");
  assert.equal(wholeBlock(text, last, 0, text.length), realBlock("KBOT", 50));
});

test("a seeded window that ends just after the station's header still finds the station (bp5 kept a cut block: missing)", async () => {
  const text = bulletin(0);
  const at = headerAt(text, "KBOS");
  // The kept offset puts the window's end 60 bytes past KBOS's header, as a cycle whose blocks moved 12 KB would.
  const seeds = { KBOS: at - P.keptWindow + 60 };
  const r = await readBoardBulletin(bucket(text).fetchImpl, NOW, seeds);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.rows.map((x) => x.id), [...P.stations].sort());
  assert.ok(r.completed!.includes("KBOS"));
  assert.equal(r.rows.find((x) => x.id === "KBOS")!.offset, at);
  const hi = r.rows.find((x) => x.id === "KBOS")!.temps.find((t) => t.kind === "high" && t.date === "2026-12-27")!;
  assert.equal(hi.p50, 40 + ("KBOS".charCodeAt(2) % 20));
});

test("the binary search finds all seven on every layout tried, inside the range cap (bp5's missed some on these)", async () => {
  let worst = 0;
  for (const shift of [0, 1, 2, 3, 5, 8, 13, 21]) {
    const text = bulletin(shift);
    const b = bucket(text);
    const r = await readBoardBulletin(b.fetchImpl, NOW, {});
    assert.deepEqual(r.missing, [], `shift ${shift}: missing ${r.missing.join(",")}`);
    for (const s of r.rows) assert.equal(s.offset, headerAt(text, s.id), `${s.id} offset`);
    assert.ok(r.ranges <= P.maxRanges, `${r.ranges} ranges`);
    worst = Math.max(worst, r.ranges);
    // Small ranges only: no request reads more than the seeded window.
    for (const a of b.asked) {
      const [x, y] = a.slice(6).split("-").map(Number);
      assert.ok(y - x <= 2 * P.keptWindow, a);
    }
  }
  assert.ok(worst > 7, "the search ran");
});

test("seeded with the offsets the first read found, the next read takes one range a station", async () => {
  const text = bulletin(4);
  const first = await readBoardBulletin(bucket(text).fetchImpl, NOW, {});
  const seeds = Object.fromEntries(first.rows.map((x) => [x.id, x.offset!]));
  const r = await readBoardBulletin(bucket(text).fetchImpl, NOW + H, seeds);
  assert.equal(r.rows.length, 7);
  assert.equal(r.ranges, 7);
  assert.deepEqual(r.completed, []);
});
