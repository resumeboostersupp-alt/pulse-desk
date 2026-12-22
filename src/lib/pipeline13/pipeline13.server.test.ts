// pipeline13 on an in-memory database: which listings the Marketstack daily lane asks for the second source.
// Fixed dates; no clock read.
//   node --experimental-strip-types --test src/lib/pipeline13/pipeline13.server.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { movesDue } = await import("../marketstack.server.ts");

test("moves lane: a listing with a large move that Marketstack does not yet hold is asked, back to the session before it", async () => {
  const sql = await migratedDb();
  const scan = (s: string, day: string, ret1: number) => sql.query("insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ($1, $2::date, 1, $3, 0, 0, false, false, false, false)", [s, day, ret1]);
  await scan("ABSI", "2026-12-15", -0.333);
  await scan("NBTX", "2026-12-18", -0.391);
  await scan("FLAT", "2026-12-18", 0.02);
  await scan("OLD", "2026-11-02", -0.5);
  await scan("DONE", "2026-12-18", 0.6);
  await scan("ASKED", "2026-12-18", 0.6);
  await sql.query("insert into marketstack_queue (symbol, ms_symbol, rank, eod_day, eod_asked, free_daily) values ('ABSI', 'ABSI', 900, '2026-12-11', '2026-12-11', true), ('NBTX', 'NBTX', 901, '2026-12-11', null, true), ('FLAT', 'FLAT', 902, null, null, true), ('OLD', 'OLD', 903, null, null, true), ('DONE', 'DONE', 904, '2026-12-21', null, true), ('ASKED', 'ASKED', 905, null, '2026-12-21', true), ('CDT', 'CDT', 906, '2026-12-11', null, true)");
  await sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values ('CDT', 'CDT', 'CDT', 'XNAS', 'listed', 'CDT', 1.35, 0.019, '2026-12-21'::date, 'yahoo-scan')");
  const due = await movesDue(sql, "2026-12-21", 50);
  assert.deepEqual(due.map((d) => [d.symbol, String(d.from).slice(0, 10)]), [["ABSI", "2026-12-15"], ["NBTX", "2026-12-18"], ["CDT", "2026-12-21"]]);
  assert.equal((await movesDue(sql, "2026-12-21", 1)).length, 1);
});

const { runPipeline7 } = await import("../pipeline7/run.server.ts");
const { writePacks } = await import("../screener-every.server.ts");
const { listingRow } = await import("../universe-wide.server.ts");
const { previousSession } = await import("../nyse-calendar.ts");
const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};

test("price-checks: the dry run lists CDT's unlisted reverse split and MECPF's two copies, writes nothing; apply keeps the verdicts and the page shows no day change", async () => {
  const sql = await migratedDb();
  const NOW = Date.parse("2026-12-22T15:33:00Z");
  const now = () => NOW;
  const d = sessionsTo("2026-12-21", 12);
  await writePacks(sql, [
    { symbol: "CDT", pack: { d, c: [...d.slice(0, 11).map(() => 0.019), 1.35], v: [...d.slice(0, 11).map(() => 2_500_000), 40_000] }, longRead: null, reseed: false },
    // MECPF: 0.006 until 12-11, 0.112 from 12-14 with the shares traded down 40x; the row still says 0.005 on 12-18.
    { symbol: "MECPF", pack: { d: d.slice(0, 11), c: d.slice(0, 11).map((x) => (x < "2026-12-14" ? 0.006 : 0.112)), v: d.slice(0, 11).map((x) => (x < "2026-12-14" ? 400_000 : 10_000)) }, longRead: null, reseed: false },
    { symbol: "FLAT", pack: { d, c: d.map(() => 10), v: d.map(() => 1000) }, longRead: null, reseed: false },
  ]);
  const uni = (s: string, price: number, prev: number | null, day: string, venue = "listed") =>
    sql.query("insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values ($1, $1, $1, 'XNAS', $5, $1, $2, $3, $4::date, 'yahoo-wide')", [s, price, prev, day, venue]);
  await uni("CDT", 1.35, 0.019, "2026-12-21");
  await uni("MECPF", 0.005, 0.007, "2026-12-18", "otc");
  await uni("FLAT", 10, 10, "2026-12-21");
  const dry = (await runPipeline7(sql, new URLSearchParams("step=price-checks"), now)) as { wrote: boolean; byVerdict: Record<string, number>; notAGain: string[]; copies: Array<{ symbol: string; verdict: string }>; stoppedEarly: boolean };
  assert.equal(dry.wrote, false);
  assert.equal(dry.stoppedEarly, false);
  assert.deepEqual(dry.notAGain, ["CDT", "MECPF"]);
  assert.deepEqual(dry.copies.map((c) => [c.symbol, c.verdict]), [["MECPF", "pack right"]]);
  assert.equal((await sql.query("select 1 from kv where key = 'pipeline13-price-checks'")).length, 0);
  // Before the apply the page already shows no day change for CDT (unchecked); after it, with the reason.
  assert.equal((await listingRow(sql, "CDT", NOW))?.change, null);
  const out = (await runPipeline7(sql, new URLSearchParams("step=price-checks&apply=1"), now)) as { wrote: boolean };
  assert.equal(out.wrote, true);
  const row = await listingRow(sql, "CDT", NOW);
  assert.equal(row?.change, null);
  assert.match(row?.changeNote ?? "", /reverse split no list holds yet/);
  assert.equal((await listingRow(sql, "FLAT", NOW))?.change, 0);
  const late = (await runPipeline7(sql, new URLSearchParams("step=price-checks&apply=1"), () => Date.parse("2026-12-22T15:45:00Z"))) as { error?: string };
  assert.match(late.error ?? "", /writes only/);
});

const { collectCryptoMood, loadCryptoMoodKept, MOOD_FNG_KEY } = await import("../crypto-mood.server.ts");
const { expectedCadenceMs, FEED_RULES } = await import("../feed-classes.ts");

test("crypto mood: a page view reads the kept copies and asks no host; the collector writes them; both are warmed feeds", async () => {
  const sql = await migratedDb();
  const NOW = Date.parse("2026-12-22T15:37:00Z");
  const asked: string[] = [];
  const fetch = (async (url: string) => {
    asked.push(new URL(url).host);
    if (url.includes("alternative.me")) return new Response(JSON.stringify({ data: [{ value: "31", value_classification: "Fear", timestamp: String(Math.floor(NOW / 1000) - 3600) }] }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
  }) as typeof globalThis.fetch;
  const before = await loadCryptoMoodKept(NOW, { sql, fetch });
  assert.equal(asked.length, 0, "a page view asks neither host");
  assert.equal(before.fng, null);
  assert.match(before.meta.fng.note ?? "", /collector reads them/);
  const line = await collectCryptoMood({ sql, fetch, now: NOW });
  assert.deepEqual([...new Set(asked)].sort(), ["api.alternative.me", "bitbo.io"]);
  assert.match(line, /^crypto mood: fear and greed read 2026-12-22T15:37Z/);
  const after = await loadCryptoMoodKept(NOW + 60_000, { sql, fetch });
  assert.equal(after.fng?.days[0].value, 31);
  assert.equal(after.meta.fng.readAt, new Date(NOW).toISOString());
  assert.equal(asked.length, 2, "still no request from the page");
  assert.equal((await sql.query("select 1 from kv where key = $1", [MOOD_FNG_KEY])).length, 1);
  for (const k of ["feed:crypto-mood-fng", "feed:crypto-mood-flows"]) {
    assert.equal(FEED_RULES.find((r) => r.key === k)?.cls, "warmed");
    assert.equal(expectedCadenceMs(k), 3_600_000);
  }
});
