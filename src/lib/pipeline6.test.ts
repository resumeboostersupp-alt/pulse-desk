// pipeline6 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"). Every time is injected
// (relative to a fixed NOW), so the suite reads the same under scripts/clock-ahead.mjs.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { commodRows, dividendSubjects, onTodaysBasis } from "./reconcile/wider.ts";
import { reconcileKind, symbolKey } from "./reconcile/reconcile.ts";

const NOW = Date.parse("2026-12-21T01:00:00Z");

// The first wider run's apart rows (reconcile-p5.json, 2026-12-21: amounts and ex-days as stored). The split rows are
// the ratios the two amounts imply (HDB's is its real 1:1 bonus issue of August 2025); their days are illustrative.
const APART = [
  { s: "BGMS", lastDay: "2025-04-29", lastAmt: 36, ms: 0.15, splits: [{ day: "2025-09-15", ratio: 1 / 240 }] },
  { s: "HDB", lastDay: "2025-08-11", lastAmt: 0.3755, ms: 0.75, splits: [{ day: "2025-08-27", ratio: 2 }] },
  { s: "ALIT", lastDay: "2025-12-01", lastAmt: 0.8, ms: 0.04, splits: [{ day: "2026-03-02", ratio: 1 / 20 }] },
];

test("reconcile, dividends on one share basis: Marketstack's as-paid amount through the splits after its ex-day meets Yahoo's adjusted figure", () => {
  assert.deepEqual(onTodaysBasis(0.15, "2025-04-29", APART[0].splits), { value: 36, splits: 1 });
  assert.deepEqual(onTodaysBasis(0.75, "2025-08-11", [{ day: "2025-08-11", ratio: 2 }]), { value: 0.75, splits: 0 }, "a split on the ex-day itself is already in both");
  const rows = APART.map((r) => ({ s: r.s, lastDay: r.lastDay, lastAmt: r.lastAmt }));
  const ms = APART.map((r) => ({ symbol: r.s, ex_day: r.lastDay, amount: r.ms }));
  const asPaid = reconcileKind("dividend-amount", dividendSubjects(rows, ms, symbolKey));
  assert.equal(asPaid.apart, 3, "as paid, all three are apart (the first run)");
  const splitsOf = new Map(APART.map((r) => [r.s, r.splits]));
  const subs = dividendSubjects(rows, ms, symbolKey, splitsOf);
  const k = reconcileKind("dividend-amount", subs);
  assert.deepEqual([k.compared, k.apart], [3, 0]);
  assert.match(subs[0].copies[1].where, /today's share basis \(1 split since\)/);
  // A real disagreement with no split behind it stays apart.
  const rli = reconcileKind("dividend-amount", dividendSubjects([{ s: "RLI", lastDay: "2026-11-27", lastAmt: 0.16 }], [{ symbol: "RLI", ex_day: "2026-11-27", amount: 1.6 }], symbolKey, splitsOf));
  assert.equal(rli.apart, 1);
});

test("reconcile, futures: the kept Commodities read is { rows, spreads }, so its rows are what is compared (0 compared on 2026-12-21)", () => {
  const row = { id: "ZC", changes: { price: 441.25, lastAt: NOW, d1: null, w1: null, m1: null } };
  assert.deepEqual(commodRows({ rows: [row] } as never), [row]);
  assert.deepEqual(commodRows([row] as never), [row]);
  assert.deepEqual(commodRows(null), []);
  assert.deepEqual(commodRows({} as never), []);
});

test("reconcile, the store: the real kept shapes (feed { data: { rows, spreads } }, dividend_profiles splits) are compared like with like", async () => {
  const { aliasImports, migratedDb } = await import("./test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const { runReconcile } = await import("./reconcile/reconcile.server.ts");
  const put = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  const lastAt = Date.parse("2026-12-18T19:20:00Z");
  await put("feed:commod-prices", { at: NOW - 3_600_000, every: 1_800_000, data: { rows: [{ id: "ZC", changes: { price: 441.25, lastAt, d1: null, w1: null, m1: null } }, { id: "CT", changes: { price: 91.9, lastAt, d1: null, w1: null, m1: null } }], spreads: [] } });
  await sql`insert into marketstack_asof (series, id, as_of, value) values ('commodity', 'corn', '2026-12-18T00:00:00Z', 441.25), ('commodity', 'cotton', '2026-12-18T00:00:00Z', 91.82)`;
  await put("dividends-view", { rows: [{ s: "BGMS", lastDay: "2025-04-29", lastAmt: 36, p: 3, pDay: "2026-12-18" }, { s: "RLI", lastDay: "2026-11-27", lastAmt: 0.16, p: 60, pDay: "2026-12-18" }] });
  await sql`insert into marketstack_dividends (symbol, ex_day, amount) values ('BGMS', '2025-04-29', 0.15), ('RLI', '2026-11-27', 1.6)`;
  await sql`insert into dividend_profiles (symbol, ok, splits) values ('BGMS', true, ${JSON.stringify([{ day: "2025-09-15", ratio: 1 / 240 }])}::jsonb)`;
  const v = await runReconcile(sql, NOW);
  const k = Object.fromEntries(v.kinds.map((x) => [x.kind, x]));
  assert.deepEqual([k["futures-second-source"].compared, k["futures-second-source"].apart], [2, 0]);
  assert.ok(!v.notes.some((n) => /no Commodities read stored/.test(n)));
  assert.deepEqual([k["dividend-amount"].compared, k["dividend-amount"].apart, k["dividend-amount"].top[0]?.subject], [2, 1, "RLI"]);
});

test("fill audit: AKTS's stored $0.0001 fill rows are listed with the screen's reason; a normal series lists nothing", async () => {
  const { readFileSync } = await import("node:fs");
  const { auditFillRows } = await import("./fill-audit.ts");
  const { cleanAdjusted } = await import("./marketstack.ts");
  type S = { d: string[]; c: number[]; v: Array<number | null>; sf: number[] };
  const fx = JSON.parse(readFileSync(new URL("./learn/price-screen-fixture.json", import.meta.url), "utf8")) as { series: Record<string, S> };
  const bars = (s: S) => s.d.map((day, i) => ({ day, close: s.c[i], volume: s.v[i], splitFactor: s.sf[i] }));
  const akts = bars(fx.series.AKTS);
  // What the old fill wrote: the cleaned history as it stood, placeholders included.
  const hits = auditFillRows(akts, cleanAdjusted(akts));
  assert.ok(hits.length > 0);
  assert.ok(hits.some((h) => h.verdict === "left out" && h.why === "guard price-screen: placeholder close"));
  assert.ok(hits.filter((h) => h.close <= 0.001).every((h) => h.verdict !== "rescaled"));
  // A placeholder on a session outside the stored history is still listed.
  assert.deepEqual(auditFillRows([], [{ day: "2026-12-01", close: 0.0001 }]).map((h) => h.verdict), ["placeholder"]);
  const calm = Array.from({ length: 30 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10), close: 100 + Math.sin(i) * 3, volume: 1e6, splitFactor: 1 }));
  assert.deepEqual(auditFillRows(calm, cleanAdjusted(calm)), []);
});

test("fill audit, the store: counts the placeholder rows, screens each listing, writes nothing", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const sql = await migratedDb();
  const { auditFill, FILL_SOURCE } = await import("./fill-audit.server.ts");
  assert.equal(FILL_SOURCE, (await import("./marketstack.server.ts")).FILL_SOURCE);
  await sql`insert into closes_daily (symbol, day, close, source) values ('AKTS', '2026-12-01', 0.0001, 'marketstack-eod'), ('AKTS', '2026-12-02', 0.0001, 'marketstack-eod'), ('KO', '2026-12-01', 70, 'marketstack-eod'), ('KO', '2026-12-02', 0.0005, 'yahoo')`;
  const before = await sql<{ n: number }>`select count(*)::int as n from closes_daily`;
  const a = await auditFill(sql, { now: () => NOW });
  assert.deepEqual([a.placeholder.rows, a.placeholder.listings, a.fill.rows, a.fill.listings], [2, 1, 3, 2]);
  assert.equal(a.screened.listings, 2);
  assert.deepEqual(a.screened.flagged.map((f) => [f.symbol, f.rows.length]), [["AKTS", 2]]);
  assert.deepEqual((await sql<{ n: number }>`select count(*)::int as n from closes_daily`)[0].n, before[0].n);
});

test("Marketstack dividends: two rows on one ex-day are stored as that day's cash summed (UBS 0.55 + 0.552 = 1.102, the tab's figure); an exact repeat counts once", async () => {
  const { oneRowPerExDay, parseDividends } = await import("./marketstack.ts");
  const rows = parseDividends({ data: [
    { symbol: "UBS", date: "2026-04-21", dividend: 0.55, payment_date: "2026-04-24" },
    { symbol: "UBS", date: "2026-04-21", dividend: 0.552, payment_date: "2026-04-24" },
    { symbol: "UBS", date: "2026-04-21", dividend: 0.552, payment_date: "2026-04-24" },
    { symbol: "UBS", date: "2025-04-15", dividend: 0.9, payment_date: "2025-04-17" },
  ] });
  const one = oneRowPerExDay(rows);
  assert.deepEqual(one.map((r) => [r.exDay, r.amount]), [["2026-04-21", 1.102], ["2025-04-15", 0.9]]);
  const k = reconcileKind("dividend-amount", dividendSubjects([{ s: "UBS", lastDay: "2026-04-21", lastAmt: 1.102 }], one.map((r) => ({ symbol: r.symbol, ex_day: r.exDay, amount: r.amount })), symbolKey));
  assert.equal(k.apart, 0);
});

test("coin lists: a listed coin stays while its venue trades it at any volume; it leaves when delisted, ruled out, or missing four rebuilds in a row", async () => {
  const { keepListed, shrinkShare, MAX_MISSES } = await import("./coin-keep.ts");
  type R = [string, number];
  const prev: R[] = [["ZETA-USD", 4_000_000], ["GODS-USD", 900_000], ["OLD-USD", 300_000], ["GONE-USD", 260_000], ["BYE-USD", 270_000], ["NOW-USD", 280_000]];
  const fresh: R[] = [["ZETA-USD", 3_100_000], ["NEW-USD", 600_000]];
  const status: Record<string, ReturnType<Parameters<typeof keepListed<R>>[0]["statusOf"]>> = {
    "GODS-USD": { state: "traded", row: ["GODS-USD", 120_000] }, // a quiet Sunday: under the bar, still traded
    "OLD-USD": { state: "missing" },
    "GONE-USD": { state: "missing" },
    "BYE-USD": { state: "delisted" },
    "NOW-USD": { state: "ruled out", why: "on the board now" },
  };
  const k = keepListed<R>({ prev, prevMisses: { "GONE-USD": MAX_MISSES - 1, "GODS-USD": 2 }, fresh, idOf: (r) => r[0], statusOf: (r) => status[r[0]] });
  assert.deepEqual(k.rows.map((r) => r[0]).sort(), ["GODS-USD", "NEW-USD", "OLD-USD", "ZETA-USD"]);
  assert.deepEqual(k.rows.find((r) => r[0] === "GODS-USD"), ["GODS-USD", 120_000], "the kept coin carries this read's volume");
  assert.deepEqual(k.misses, { "OLD-USD": 1 }, "a coin traded again starts its count over");
  assert.deepEqual(k.dropped.map((d) => d.id).sort(), ["BYE-USD", "GONE-USD", "NOW-USD"]);
  assert.match(k.dropped.find((d) => d.id === "GONE-USD")!.why, /4 rebuilds in a row/);
  assert.deepEqual(k.added, ["NEW-USD"]);
  // The 2026-12-20 weekend read alone: 33 to 21 (36%); with the coins kept it shrinks only by what left for good.
  assert.equal(Math.round(shrinkShare(33, 21) * 100), 36);
  assert.equal(shrinkShare(6, k.rows.length), 2 / 6);
  assert.equal(shrinkShare(4, 5), 0);
});

test("coin lists: the committed data files carry no miss count yet and the builders read them through a namespace (an absent export is undefined, not an error)", async () => {
  const more = (await import("./more-coins-data.ts")) as Record<string, unknown>;
  const venue = (await import("./venue-coins-data.ts")) as Record<string, unknown>;
  for (const m of [more.MORE_COINS_MISSES, venue.VENUE_COINS_MISSES]) assert.ok(m === undefined || (typeof m === "object" && m !== null));
  assert.ok(Array.isArray(more.MORE_COINBASE_COINS) && Array.isArray(more.KRAKEN_COINS) && Array.isArray(venue.VENUE_COINS));
});

test("day quotes: a placeholder close and a step of 3 times are listed (with and without volume); an ordinary day is not", async () => {
  const { auditDayQuotes } = await import("./fill-audit.ts");
  const a = auditDayQuotes({ AKTS: [0.0001, 1.2, null], TOVX: [85_098.81, 6.06, 0], BIG: [30, 9, 2e6], KO: [70.1, 69.8, 1e7], DOWN: [1, 3.5, 1e5] });
  assert.equal(a.rows, 5);
  assert.deepEqual(a.hits.map((h) => [h.symbol, h.why]), [["AKTS", "placeholder close"], ["BIG", "step of 3 times or more"], ["DOWN", "step of 3 times or more"], ["TOVX", "step onto no volume"]]);
  assert.deepEqual(auditDayQuotes(null), { rows: 0, hits: [] });
});
