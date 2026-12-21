// The every-instrument snapshot (screen-all.server.ts) against an in-memory database: history-derived fields from
// screen_days, stored parts merged by symbol, parts that cannot be read left empty and named, the cached copies, and a
// saved screen's raw outcome. No network: the board and the verdicts are handed in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { previousSession } from "./nyse-calendar.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { buildSnapshot, computeHistory, forgetSnapshot, HISTORY_KEY, loadSnapshotFrom, savedOutcomeFrom, SNAPSHOT_KEY } = await import("./screen-all.server.ts");

const DAY = "2026-12-04";
const NOW = Date.parse("2026-12-05T15:00:00Z");
const board = async () => [
  { id: "BTC-USD", symbol: "BTC", name: "Bitcoin", kind: "crypto", group: "" },
  { id: "EURUSD", symbol: "EUR/USD", name: "Euro", kind: "fx", group: "Majors", yahoo: "EURUSD=X" },
  { id: "GC=F", symbol: "GC=F", name: "Gold", kind: "futures", group: "Metals", yahoo: "GC=F" },
  { id: "RY.TO", symbol: "RY.TO", name: "Royal Bank", kind: "equity", group: "Toronto (CAD)", yahoo: "RY.TO" },
  { id: "AAPL", symbol: "AAPL", name: "Apple (board copy)", kind: "equity", group: "Technology" },
];
const verdicts = async (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, { verdict: "running", said: null, passed: null, name: null }]));

async function seed() {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  // 300 sessions of AAPL ending on DAY: closes 100, 101, ... (always up), so RSI is 100 and the 1-year high is today.
  const days: string[] = [];
  let d = DAY;
  for (let i = 0; i < 300; i++) {
    days.unshift(d);
    d = previousSession(d);
  }
  const values: string[] = [];
  for (const [i, day] of days.entries()) {
    const close = 100 + i;
    const prev = 100 + i - 1;
    values.push(`('AAPL', '${day}', ${close}, ${i ? close / prev - 1 : 0}, 0.05, 0.2, 1.1, false, false, ${i === days.length - 1}, false)`);
    // MSFT stops a session early: not measured on the newest day, so it gets no scan fields.
    if (i < days.length - 1) values.push(`('MSFT', '${day}', 50, 0, 0, 0, 0, false, false, false, false)`);
  }
  await sql.query(`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ${values.join(",")}`);
  const kv = async (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now())`;
  await kv("spikes", { day: DAY, checked: 2000, rows: [{ symbol: "AAPL", volumeRatio: 3.2 }] });
  await kv("options-card:AAPL", { day: DAY, card: { iv30: 0.3, ivRank: { rank: 0.85, days: 40 } } });
  await kv("options-flow-today", { builtAt: "2026-12-04T21:00:00Z", symbols: { AAPL: { callVolume: 1000, putVolume: 400, callHeavyUnusual: true } } });
  await kv("catalysts-next", { at: "2026-12-05T12:00:00Z", day: "2026-12-05", recs: { AAPL: { e: ["2026-12-09", "a", 1] } }, read: ["AAPL"], refused: false, calendarThrough: null });
  await kv("catalyst-size", { day: DAY, at: "2026-12-04T22:00:00Z", c: 2, asOf: "2026-11-29", rows: { AAPL: [0.05, 5, 0.02, null, null, Math.log(1.06), 399, DAY] } });
  return { sql, days };
}

test("history fields: 3-month, this year, 1-year high, RSI, usual swing; a stock missing the newest day gets none", async () => {
  const { sql, days } = await seed();
  const h = await computeHistory(sql, NOW);
  assert.equal(h.day, DAY);
  const a = h.rows.AAPL;
  const close = 100 + days.length - 1;
  assert.equal(a.lastClose, close);
  assert.ok(Math.abs((a.ret63 ?? 0) - (close / (close - 63) - 1)) < 1e-12, "64th newest close");
  const lastOfYear = 100 + days.filter((x) => x < "2026-01-01").length - 1;
  assert.ok(Math.abs((a.ytd ?? 0) - (close / lastOfYear - 1)) < 1e-12, "last close of last year");
  assert.equal(a.off52, 0, "today is the 1-year high");
  assert.equal(a.rsi14, 100, "only up days");
  assert.ok((a.swing ?? 0) > 0);
  assert.equal(a.flagHigh, 1);
  assert.equal(h.rows.MSFT, undefined);
});

test("the snapshot: every list and board market, stored parts merged by symbol, unread parts named, no price stored as live", async () => {
  const { sql } = await seed();
  forgetSnapshot();
  const snap = await buildSnapshot(sql, { now: NOW, board, verdicts });
  assert.equal(snap.day, DAY);
  assert.ok(snap.rows.length > 3800, `the $1B+ and $100M+ lists are both in (${snap.rows.length})`);
  const by = new Map(snap.rows.map((r) => [`${r.pk}:${r.s}`, r]));
  const aapl = by.get("equity:AAPL")!;
  assert.equal(aapl.n, "Apple Inc.", "the stock list's name, not a board duplicate");
  assert.equal(snap.rows.filter((r) => r.s === "AAPL").length, 1);
  assert.equal(aapl.f.relVol, 3.2);
  assert.equal(aapl.f.ivRank, 0.85);
  assert.equal(aapl.f.putCall, 0.4);
  assert.equal(aapl.f.bigCalls, 1);
  assert.ok(aapl.f.cap && aapl.f.cap > 0);
  assert.ok(aapl.f.earningsIn != null && aapl.f.earningsIn >= 1 && aapl.f.earningsIn <= 3, `report on 2026-12-09 is ${aapl.f.earningsIn} sessions out`);
  assert.ok(Math.abs((aapl.f.moveSize ?? 0) - 0.06) < 1e-9, "the size score, as a plain fraction");
  assert.equal(by.get("crypto:BTC")?.k, "coin");
  assert.equal(by.get("crypto:BTC")?.id, "BTC-USD");
  assert.equal(by.get("fx:EUR/USD")?.st, "EURUSD=X", "the stream id rides along");
  assert.equal(by.get("futures:GC=F")?.k, "future");
  assert.equal(by.get("equity:RY.TO")?.k, "world");
  assert.equal(by.get("equity:RY.TO")?.co, "Canada");
  // A small Under $10 list stock is screenable even with no scan fields.
  const small = snap.rows.find((r) => r.k === "stock" && r.f.cap != null && r.f.cap < 1000);
  assert.ok(small, "a $100M-$1B stock is in");
  for (const s of snap.sources) assert.ok(s.label && (s.note == null || typeof s.note === "string"));
  const shortPart = snap.sources.find((s) => s.id === "short");
  assert.ok(shortPart && shortPart.rows === 0, "no FINRA date stored: nothing read, and it says so");
  assert.equal(Object.keys(snap.verdicts).length > 5, true);
  // Nothing in the snapshot is named a live price.
  assert.ok(!snap.rows.some((r) => "price" in r.f || "change" in r.f));
});

test("jobs1: the put/call ratio comes from the newer options table (Alpaca's since Nasdaq stopped on 2026-12-08); no big-calls flag is made up from it", async () => {
  const { sql } = await seed();
  await sql`insert into kv (key, value, at) values ('options-big-today', ${JSON.stringify({ builtAt: "2026-12-05T21:00:00Z", symbols: { AAPL: { callVolume: 1000, putVolume: 800 } } })}::jsonb, now() + interval '1 minute')`;
  forgetSnapshot();
  const snap = await buildSnapshot(sql, { now: NOW, board, verdicts });
  const aapl = snap.rows.find((r) => r.pk === "equity" && r.s === "AAPL")!;
  assert.equal(aapl.f.putCall, 0.8, "the newer table");
  assert.equal(aapl.f.bigCalls, undefined, "the Alpaca table has no call-heavy flag: left empty, not 'no'");
  forgetSnapshot();
});

test("cached copies: memory, then the kept copy, then a rebuild; the cached answer is fast", async () => {
  const { sql } = await seed();
  forgetSnapshot();
  const t0 = Date.now();
  const first = await loadSnapshotFrom(sql, { now: NOW, board, verdicts });
  const buildMs = Date.now() - t0;
  assert.equal(first.from, "built");
  const [kept] = await sql<{ n: number }>`select count(*)::int as n from kv where key in (${SNAPSHOT_KEY}, ${HISTORY_KEY})`;
  assert.equal(kept.n, 2);
  const t1 = Date.now();
  const again = await loadSnapshotFrom(sql, { now: NOW + 60_000, board, verdicts });
  assert.equal(again.from, "memory");
  assert.ok(Date.now() - t1 < 1500);
  forgetSnapshot();
  const t2 = Date.now();
  const fromKv = await loadSnapshotFrom(sql, { now: NOW + 5 * 60_000, board, verdicts });
  const keptMs = Date.now() - t2;
  assert.equal(fromKv.from, "kept");
  assert.equal(fromKv.rows.length, first.rows.length);
  assert.ok(keptMs < 1500, `kept copy answered in ${keptMs} ms`);
  forgetSnapshot();
  // tabs27: older than 20 minutes: the kept copy at once, with its own build time, and one rebuild after the answer.
  const after: Array<Promise<unknown>> = [];
  const late = { now: NOW + 25 * 60_000, board, verdicts, defer: (p: Promise<unknown>) => void after.push(p) };
  const stale = await loadSnapshotFrom(sql, late);
  assert.equal(stale.from, "kept");
  assert.equal(stale.builtAt, first.builtAt, "it says when it was built");
  forgetSnapshot();
  await loadSnapshotFrom(sql, late);
  assert.equal(after.length, 1, "one rebuild at a time");
  await after[0];
  forgetSnapshot();
  const renewed = await loadSnapshotFrom(sql, { now: NOW + 26 * 60_000, board, verdicts });
  assert.equal(renewed.from, "kept");
  assert.notEqual(renewed.builtAt, first.builtAt, "the next visitor gets the rebuilt one");
  forgetSnapshot();
  const old = await loadSnapshotFrom(sql, { now: NOW + 5 * 3600_000, board, verdicts });
  assert.equal(old.from, "built", "over two hours old: the visitor waits for the build");
  console.log(`# snapshot: ${first.rows.length} rows, built in ${buildMs} ms, kept copy read in ${keptMs} ms (PGLite)`);
});

test("a saved screen's raw outcome: members' newest close and every scanned stock over the same span", async () => {
  const { sql, days } = await seed();
  const from = days[days.length - 6];
  const got = await savedOutcomeFrom(sql, ["AAPL", "ZZZZ"], from);
  assert.equal(got.day, DAY);
  assert.equal(got.closes.AAPL, 100 + days.length - 1);
  assert.equal(got.closes.ZZZZ, undefined);
  assert.equal(got.all.n, 1, "only stocks measured on both days");
  assert.ok(Math.abs((got.all.avg ?? 0) - ((100 + days.length - 1) / (100 + days.length - 6) - 1)) < 1e-12);
  const none = await savedOutcomeFrom(sql, ["AAPL"], null);
  assert.equal(none.all.n, 0);
});
