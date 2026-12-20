// tabs9 (2026-12-20): the "signals coins" step. 154 of the board's 182 coins showed no BUY / NOT A BUY: the reading came
// only from the breakout collector's 28 coins. Every other coin is now read from its own exchange's daily closes with the
// SAME rule (coinSignalOf goes through the stored coins' arithmetic), or says why it cannot be. In-memory database; no network.
//   node --experimental-strip-types --test src/lib/signals/coins.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { collectSignalCoins, PER_RUN } = await import("./coins.server.ts");
const { ASSETS_KEY, COINS_KEY, mergeCoins, readSignalsToday, TODAY_KEY } = await import("./today.server.ts");
const { assetSignalRows, coinSignalOf, storedFactsOf, RULE } = await import("./asset-signal.ts");
const { assetSignalFor } = await import("./asset-signal.server.ts");

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-20T12:00:00Z");
const READ_FOR = "2026-12-19";
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** n calendar days of closes ending on `last` (coins trade every day). */
function series(n: number, last: string, f: (i: number) => number) {
  const end = Date.parse(`${last}T00:00:00Z`);
  let x = 10;
  return Array.from({ length: n }, (_, i) => ({ day: iso(end - (n - 1 - i) * DAY), close: Number((x *= 1 + f(i)).toFixed(6)) }));
}
const up = (i: number) => (i % 2 ? -0.01 : 0.014);
const spy = series(400, READ_FOR, (i) => (i % 2 ? -0.004 : 0.0042));

test("coinSignalOf: the same reading as the stored coins' path for the same closes, and a reason in words otherwise", () => {
  const bars = series(300, READ_FOR, up);
  const got = coinSignalOf({ id: "UPC-USD", name: "Up coin", bars, source: "Coinbase" }, spy, READ_FOR);
  assert.ok("row" in got, JSON.stringify(got));
  // The breakout collector's path (storedFactsOf + assetSignalRows with SPY's tail) on the same closes.
  const s1 = storedFactsOf({ days: bars.map((b) => b.day), close: bars.map((b) => b.close) }, "crypto");
  const spyS1 = { ...storedFactsOf({ days: spy.map((b) => b.day), close: spy.map((b) => b.close) }, "equity", true)! };
  const [stored] = assetSignalRows(READ_FOR, [
    { id: "SPY", name: "SPY", kind: "equity", barDay: READ_FOR, close: spy.at(-1)!.close, s1: spyS1 },
    { id: "UPC-USD", name: "Up coin", kind: "crypto", barDay: READ_FOR, close: bars.at(-1)!.close, s1 },
  ]);
  assert.deepEqual(got.row, stored);
  // The running day is left out.
  const withToday = [...bars, { day: "2026-12-20", close: 1 }];
  assert.deepEqual(coinSignalOf({ id: "UPC-USD", name: "Up coin", bars: withToday, source: "Coinbase" }, spy, READ_FOR), got);
  // Reasons.
  const short = coinSignalOf({ id: "NEW-USD", name: "New", bars: series(120, READ_FOR, up), source: "OKX" }, spy, READ_FOR);
  assert.ok("why" in short && short.why.includes(`Only 120 daily closes from OKX`) && short.why.includes(`needs ${RULE.minBars}`), JSON.stringify(short));
  const stale = coinSignalOf({ id: "OLD-USD", name: "Old", bars: series(300, "2026-12-10", up), source: "Kraken" }, spy, READ_FOR);
  assert.ok("why" in stale && /newest daily close from Kraken is 2026-12-10/.test(stale.why), JSON.stringify(stale));
  const noSpy = coinSignalOf({ id: "UPC-USD", name: "Up coin", bars, source: "Coinbase" }, [], READ_FOR);
  assert.ok("why" in noSpy && /SPY/.test(noSpy.why));
  const none = coinSignalOf({ id: "X-USD", name: "X", bars: [], source: "Gate" }, spy, READ_FOR);
  assert.ok("why" in none && /No daily closes from Gate/.test(none.why));
});

test("signals coins: every board coin outside the breakout list is read once a day, PER_RUN a run, each with a reading or its reason", async () => {
  const sql = await migratedDb();
  // The breakout collector already read BTC: it keeps that reading and is not read again here.
  await sql`insert into kv (key, value, at) values (${ASSETS_KEY}, ${JSON.stringify({ day: READ_FOR, at: "x", rows: [{ s: "BTC-USD", n: "Bitcoin", r: "watch", score: 1, why: "x", rule: "y", tested: false, close: 1, day: READ_FOR }] })}::jsonb, now())`;
  const coins = [
    { id: "BTC-USD", name: "Bitcoin", source: "coinbase" as const },
    ...Array.from({ length: PER_RUN + 5 }, (_, i) => ({ id: `C${i}-USD`, name: `Coin ${i}`, source: (i % 3 === 0 ? "kraken" : i % 3 === 1 ? "coinbase" : { venue: "okx", pair: `C${i}-USDT` }) as "kraken" | "coinbase" | { venue: string; pair: string } })),
  ];
  const asked: string[] = [];
  const closes = async (c: { id: string }) => {
    asked.push(c.id);
    if (c.id === "C1-USD") throw new Error("Coinbase has no daily candles for it against the dollar.");
    if (c.id === "C2-USD") return series(90, READ_FOR, up);
    return series(300, READ_FOR, up);
  };
  const deps = { now: NOW, coins: async () => coins, closes, spy: async () => spy };
  const first = await collectSignalCoins(sql, deps);
  assert.match(first, new RegExp(`${PER_RUN} coins read this run, 5 left`));
  assert.ok(!asked.includes("BTC-USD"));
  const second = await collectSignalCoins(sql, deps);
  assert.match(second, /5 coins read this run, 0 left/);
  assert.equal(asked.length, PER_RUN + 5, "each coin once");
  assert.match(await collectSignalCoins(sql, deps), /done/);
  assert.equal(asked.length, PER_RUN + 5, "nothing read again the same day");
  const [row] = await sql<{ value: { rows: Array<{ s: string; v?: number }>; notRead: Record<string, string> } }>`select value from kv where key = ${COINS_KEY}`;
  assert.equal(row.value.rows.length, PER_RUN + 3);
  assert.ok(row.value.rows.every((r) => typeof r.v === "number"), "every reading carries its BUY / NOT A BUY code");
  assert.deepEqual(Object.keys(row.value.notRead).sort(), ["C1-USD", "C2-USD"]);
  assert.match(row.value.notRead["C1-USD"], /Coinbase has no daily candles/);
  assert.match(row.value.notRead["C2-USD"], /Only 90 daily closes from OKX/);
  // The next day every coin is read again.
  await collectSignalCoins(sql, { ...deps, now: NOW + DAY });
  assert.equal(asked.length, 2 * PER_RUN + 5);

  // The page's read: the coins come after the breakout collector's, with their reasons.
  await sql`insert into kv (key, value, at) values (${TODAY_KEY}, ${JSON.stringify({ v: 3, day: READ_FOR, at: "x", source: "s", scanned: 0, read: 0, counts: { buy: 0, watch: 0, none: 0, sell: 0 }, boardAt: null, all: {}, top: [], assets: null })}::jsonb, now())`;
  const view = await readSignalsToday(sql);
  assert.equal(view?.assets?.rows[0].s, "BTC-USD");
  assert.equal(view?.assets?.rows.length, 1 + PER_RUN + 3);
  assert.match(view?.assets?.notRead?.["C2-USD"] ?? "", /Only 90/);
  // A coin's page card finds its stored reading.
  const card = await assetSignalFor(sql, { kind: "crypto", id: "C0-USD" }, new Date(NOW));
  assert.equal(card.stored?.s, "C0-USD");
});

test("mergeCoins: a coin the breakout collector read keeps that reading; nothing stored leaves the assets as they were", () => {
  const assets = { day: "d", at: "a", rows: [{ s: "BTC-USD", n: "B", r: "buy" as const, score: 1, why: "", rule: "", tested: false, close: 1, day: "d" }] };
  const coins = { day: "d", at: "b", rows: [{ ...assets.rows[0], r: "sell" as const }, { ...assets.rows[0], s: "ETH-USD" }], notRead: { "BTC-USD": "x", "Z-USD": "y" }, readFor: {} };
  const m = mergeCoins(assets, coins)!;
  assert.deepEqual(m.rows.map((r) => [r.s, r.r]), [["BTC-USD", "buy"], ["ETH-USD", "buy"]]);
  assert.deepEqual(m.notRead, { "Z-USD": "y" });
  assert.equal(mergeCoins(assets, null), assets);
});
