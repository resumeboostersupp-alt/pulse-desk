// tabs10: one BUY / NOT A BUY reading per stock site-wide. The Screener's row, the list cell every tab draws and the
// market page's Signal card agree for a stock inside the nightly scan and for stocks outside it. Made-up stores in an
// in-memory database; no outside host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { readFileSync } from "node:fs";

aliasImports();

const { assetSignalFor } = await import("./asset-signal.server.ts");
const { wideReadings } = await import("./wide-cells.server.ts");
const { mergeWide, screenerSymbol, wideAsk, wideCell } = await import("./wide-cells.ts");
const { cardReading, indicatorRead, indicatorRule, verdictOf, verdictRank } = await import("./asset-signal.ts");

/** n weekdays of closes ending on `end`, from a function of the index. */
function series(n: number, end: string, f: (i: number) => number): { d: string[]; c: number[] } {
  const d: string[] = [];
  let ms = Date.parse(`${end}T00:00:00Z`);
  while (d.length < n) {
    const w = new Date(ms).getUTCDay();
    if (w !== 0 && w !== 6) d.unshift(new Date(ms).toISOString().slice(0, 10));
    ms -= 86_400_000;
  }
  return { d, c: d.map((_, i) => f(i)) };
}

test("the Screener's row, the list cell and the market page's card give one reading per stock", async () => {
  const sql = await migratedDb();
  const { buildScreenerRows, writePacks } = await import("../screener-every.server.ts");
  const NOW = Date.parse("2026-12-19T15:00:00Z"); // a Saturday: the last session is 2026-12-18
  await sql`insert into universe_names (symbol, ms_symbol, name, mic, venue, yahoo, price, prev_close, price_day, price_source) values
    ('BIG', 'BIG', 'Big Co', 'XNYS', 'listed', 'BIG', 101, 100, '2026-12-18', 'yahoo-scan'),
    ('RISE', 'RISE', 'Rising Inc', 'XNAS', 'listed', 'RISE', 1, 1, '2026-12-18', 'yahoo-wide'),
    ('DROP', 'DROP', 'Falling Inc', 'XNAS', 'listed', 'DROP', 1, 1, '2026-12-18', 'yahoo-wide'),
    ('WAVE', 'WAVE', 'Wavy Inc', 'XNAS', 'listed', 'WAVE', 1, 1, '2026-12-18', 'yahoo-wide'),
    ('NEWB', 'NEWB', 'New Listing', 'XNAS', 'listed', 'NEWB', 1, 1, '2026-12-18', 'yahoo-wide')`;
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63) values ('BIG', '2026-12-18', 101, 0.01, 0.02, 0.05, 0.8, false, false, true, false)`;
  await sql`insert into kv (key, value) values ('signals1-today', ${JSON.stringify({ day: "2026-12-18", all: { BIG: ["buy", 4.2, 1] }, top: [] })}::jsonb)`;
  const spy = series(300, "2026-12-18", (i) => 400 + i * 0.05);
  await sql`insert into closes_daily (symbol, day, close, source) select 'SPY', d::date, c, 'test' from unnest(${spy.d}::text[], ${spy.c}::float8[]) as x(d, c)`;
  const packs = {
    // A steady climb with a weekly ripple and a small last-week dip: the rule reads a BUY (found by trying phases).
    RISE: series(260, "2026-12-18", (i) => 20 + (i + 6) * 0.08 + ((i + 6) % 7) * 0.3 - (i + 6 > 250 ? 0.5 : 0)),
    DROP: series(260, "2026-12-18", (i) => 60 - i * 0.15 + Math.sin(i / 4) * 0.5),
    WAVE: series(260, "2026-12-18", (i) => 30 + Math.sin(i / 9) * 3),
    NEWB: series(40, "2026-12-18", (i) => 5 + i * 0.01),
  };
  await writePacks(sql, Object.entries(packs).map(([symbol, p]) => ({ symbol, pack: { ...p, v: p.d.map(() => 2_000_000) }, longRead: "2026-12-18", reseed: false })));
  // The store's newest read of the session: RISE's is a cent above its history's (an earlier read), the rest are equal.
  for (const [symbol, p] of Object.entries(packs)) {
    const k = p.c.length - 1;
    await sql.query("update universe_names set price = $2, prev_close = $3 where symbol = $1", [symbol, p.c[k] + (symbol === "RISE" ? 0.01 : 0), p.c[k - 1]]);
  }
  const deps = {
    now: () => NOW,
    markets: [{ s: "BIG", n: "Big Co", cap: 50_000 }],
    small: [],
    directory: [["BIG", "Big Co", "N", "s", 0], ["RISE", "Rising Inc", "Q", "s", 0], ["DROP", "Falling Inc", "Q", "s", 0], ["WAVE", "Wavy Inc", "Q", "s", 0], ["NEWB", "New Listing", "Q", "s", 0]] as Array<readonly [string, string, string, string, 0 | 1]>,
    gate: { shown: true, every: 56 },
  };
  await buildScreenerRows(sql, { until: NOW + 100_000, deps });
  const screener = new Map((await sql<{ symbol: string; verdict: number | null }>`select symbol, verdict from screener_rows`).map((r) => [r.symbol, r.verdict == null ? null : Number(r.verdict)]));
  assert.equal(screener.get("BIG"), 1, "a scan stock's Screener row carries the stored view's reading");
  for (const s of ["RISE", "DROP", "WAVE"]) assert.ok(screener.get(s) != null, `${s} is read in the Screener`);
  assert.ok(new Set(["RISE", "DROP", "WAVE"].map((s) => screener.get(s) === 1 || screener.get(s) === 2)).size === 2, "the made-up stocks include a BUY and a NOT A BUY");
  assert.equal(screener.get("NEWB"), null, "40 closes: the rule is not read");

  // The list cell: the view's reading where it has one, else the Screener's row (what useSignalCells merges).
  const listed = ["BIG", "RISE", "DROP", "WAVE", "NEWB", "BTC-USD", "ES=F"];
  const view = new Map([["BIG", { code: 1 }]]);
  const ask = wideAsk(listed, view);
  assert.deepEqual(ask, ["RISE", "DROP", "WAVE", "NEWB"], "only stocks the view does not read are asked; coins and futures never");
  const wide = await wideReadings(sql, ask);
  const cells = mergeWide(view, new Map(Object.entries(wide.rows)), (w) => ({ code: wideCell(w).code }));
  for (const s of ["BIG", "RISE", "DROP", "WAVE"]) assert.equal(cells.get(s)?.code, screener.get(s), `${s}: the list cell reads as its Screener row`);
  assert.equal(cells.has("NEWB"), false);
  assert.match(wide.notRead.NEWB ?? "", /^Screener: 40 daily closes stored/, "a stock the rule cannot read says why, in the Screener's words");

  // A list's "screener" link asks the Every stock view for the symbol: its own row comes first, at any close date.
  const { everyStockPage } = await import("../screener-every.server.ts");
  const page = await everyStockPage(sql, { q: "drop", fresh: "any", reading: "yes" }, NOW);
  assert.equal(page.rows[0]?.symbol, "DROP");
  assert.equal(page.rows[0]?.verdict, screener.get("DROP"));

  // The market page's card: the same closes (the Screener's pack for a stock outside the scan) and the same rule.
  for (const s of ["RISE", "DROP", "WAVE"]) {
    const a = await assetSignalFor(sql, { kind: "equity", id: s }, new Date(NOW));
    assert.ok(a.bars && a.bars.length >= 210, `${s}: the card reads the Screener's stored closes`);
    assert.match(a.barsSource ?? "", /Screener/);
    const read = indicatorRead(a.bars!, "equity", a.bench);
    const rule = read ? indicatorRule(read.facts, read.bars) : null;
    const card = cardReading(rule, a.firing, a.ruleRecord);
    assert.equal(verdictOf(card, rule, read?.facts ?? null).code, screener.get(s), `${s}: the card's verdict is its Screener row's`);
  }
});

test("Screener spellings and the cell a Screener row draws", () => {
  assert.equal(screenerSymbol("brk.b"), "BRK-B");
  assert.equal(screenerSymbol("ABCD-W"), "ABCD-WT");
  assert.equal(screenerSymbol("ABCD-U"), "ABCD-UN");
  assert.equal(screenerSymbol("ABCD-R"), "ABCD-RI");
  assert.equal(screenerSymbol("AAPL"), "AAPL");
  const c = wideCell(["buy", 3.3, 1, "2026-12-18", 1]);
  assert.equal(c.code, 1);
  assert.equal(c.rank, 3.3, "the Screener's own rank (a thin BUY under every liquid one)");
  assert.match(c.why ?? "", /thinly traded/);
  assert.equal(wideCell(["none", Number.NaN, -6, "2026-12-18", 0]).rank, verdictRank(-6, "none", 0));
  assert.equal(wideAsk(["A", "a", "B"], new Set(["B"])).length, 1);
});

test("every tab's stock list reads its Signal through the one shared reading", () => {
  // tabs10: each list hands its symbols to useSignalCells (the stored view, then the Screener's rows) or draws
  // StockSignal, which does; none computes a reading of its own.
  for (const f of ["under10-wide.tsx", "explosive-board.tsx", "commodity-companies.tsx", "small-deals.tsx", "cheap-stocks.tsx", "bb-squeeze.tsx", "spikes.tsx", "congress-trades.tsx", "dividends-tab.tsx", "swing-tab.tsx", "swing2-panel.tsx", "picks.tsx", "strategic.tsx", "board.tsx"]) {
    const src = readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
    assert.ok(/useSignalCells\(\s*[a-zA-Z]/.test(src) || /<StockSignal\b/.test(src), `${f} reads the shared reading for its symbols`);
    assert.ok(!/indicatorRule\(|verdictOf\(/.test(src), `${f} computes no reading of its own`);
  }
});
