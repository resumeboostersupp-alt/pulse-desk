import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanQuery, directoryCounts, fxAliases, pageSymbol, queryDirectory, searchEverything, type BoardMarket, type ListedRowTuple } from "./listed-directory.ts";
import { listedDirectory } from "./listed-directory-data.ts";
import { ADDED_COINS, ADDED_FUTURES, ADDED_FX, BOARD_COIN_IDS, COINBASE_ONLY_COINS, FUTURES_GROUP, ORIGINAL_COIN_IDS, YAHOO_PLAIN_COINS } from "./market-lists.ts";

const ROWS: ListedRowTuple[] = [
  ["AAPL", "Apple Inc.", "Q", "s", 0],
  ["ABR", "Arbor Realty Trust", "N", "s", 0],
  ["ABR$D", "Arbor Realty Trust 6.375% Series D Preferred", "N", "p", 0],
  ["AAC.U", "Ares Acquisition Corporation III", "N", "u", 0],
  ["AAC.W", "Ares Acquisition Corporation III", "N", "w", 0],
  ["BRK.B", "Berkshire Hathaway Inc.", "N", "s", 0],
  ["SPY", "State Street SPDR S&P 500 ETF Trust", "P", "f", 1],
  ["ZZAP", "Zappy Apple Holdings", "Q", "s", 0],
];

test("pageSymbol turns exchange symbols into the price pages' form", () => {
  assert.equal(pageSymbol("BRK.B"), "BRK-B");
  assert.equal(pageSymbol("ABR$D"), "ABR-PD");
  assert.equal(pageSymbol("XYZ$"), "XYZ-P");
  assert.equal(pageSymbol("AAC.U"), "AAC-UN");
  assert.equal(pageSymbol("AAC.W"), "AAC-WT");
  assert.equal(pageSymbol("AIIA.R"), "AIIA-RI");
  assert.equal(pageSymbol("AAPL"), "AAPL");
  assert.equal(pageSymbol(" aapl "), "AAPL");
});

test("cleanQuery keeps known filters only and bounds the page size", () => {
  assert.deepEqual(cleanQuery({ q: "  apple ", kind: "fund", exchange: "Q", page: 3, pageSize: 500 }), { q: "apple", kind: "fund", exchange: "Q", page: 3, pageSize: 100 });
  assert.deepEqual(cleanQuery({ kind: "crypto", exchange: "XX", page: -4, pageSize: 1 }), { q: "", kind: "", exchange: "", page: 1, pageSize: 10 });
  assert.deepEqual(cleanQuery(undefined), { q: "", kind: "", exchange: "", page: 1, pageSize: 50 });
  assert.equal(cleanQuery({ page: Number.NaN }).page, 1);
});

test("queryDirectory ranks exact symbol, symbol prefix, name prefix, then name text", () => {
  const out = queryDirectory(ROWS, { q: "abr" });
  assert.deepEqual(out.rows.map((r) => r.symbol), ["ABR", "ABR$D"]);
  const apple = queryDirectory(ROWS, { q: "apple" });
  // AAPL's name starts with "apple"; Zappy Apple only contains it.
  assert.deepEqual(apple.rows.map((r) => r.symbol), ["AAPL", "ZZAP"]);
  // The page form of a symbol matches too.
  assert.deepEqual(queryDirectory(ROWS, { q: "brk-b" }).rows.map((r) => r.symbol), ["BRK.B"]);
  // Two letters do not search inside names.
  assert.equal(queryDirectory(ROWS, { q: "pp" }).total, 0);
});

test("queryDirectory filters by kind and exchange, pages, and marks scanned rows", () => {
  const funds = queryDirectory(ROWS, { kind: "fund" });
  assert.deepEqual(funds.rows.map((r) => r.symbol), ["SPY"]);
  assert.equal(funds.rows[0].etf, true);
  assert.equal(funds.rows[0].exchangeName, "NYSE Arca");
  const nyse = queryDirectory(ROWS, { exchange: "N", pageSize: 10 }, new Set(["BRK-B"]));
  assert.equal(nyse.total, 5);
  assert.equal(nyse.rows.find((r) => r.symbol === "BRK.B")?.scanned, true);
  assert.equal(nyse.rows.find((r) => r.symbol === "BRK.B")?.id, "BRK-B");
  assert.equal(nyse.rows.find((r) => r.symbol === "ABR")?.scanned, false);
  const paged = queryDirectory(ROWS, { page: 99, pageSize: 10 });
  assert.equal(paged.page, 1);
  assert.equal(paged.pages, 1);
  const empty = queryDirectory(ROWS, { q: "nothing like this" });
  assert.deepEqual([empty.total, empty.page, empty.pages, empty.rows.length], [0, 1, 1, 0]);
});

test("directoryCounts adds up", () => {
  const c = directoryCounts(ROWS);
  assert.equal(c.total, ROWS.length);
  assert.equal(Object.values(c.byKind).reduce((a, b) => a + b, 0), ROWS.length);
  assert.equal(c.byKind.stock, 4);
  assert.equal(c.byExchange.N, 5);
});

test("searchEverything puts exact symbols first, keeps the stock list's order, and does not repeat a market", () => {
  const universe = [
    { s: "AAPL", n: "Apple Inc.", sec: "Technology", ind: "Computers", cap: 3_000_000 },
    { s: "APP", n: "AppLovin", sec: "Technology", ind: "Software", cap: 100_000 },
  ];
  const board: BoardMarket[] = [
    { id: "SOL-USD", symbol: "SOL", name: "Solana", kind: "crypto", group: "" },
    { id: "USDMXN", symbol: "MXN", name: "Mexican peso", kind: "fx", group: "Dollar against other currencies" },
    { id: "GC=F", symbol: "GC=F", name: "Gold futures", kind: "futures", group: "Metals" },
    { id: "SPY", symbol: "SPY", name: "S&P 500", kind: "equity", group: "" },
  ];
  const hits = searchEverything("app", universe, board, ROWS);
  assert.equal(hits[0].s, "APP");
  assert.ok(hits.findIndex((h) => h.s === "AAPL") > 0);
  assert.equal(hits.filter((h) => h.s === "AAPL").length, 1, "AAPL is in the stock list and the directory but listed once");
  assert.deepEqual(searchEverything("sol", universe, board, ROWS).map((h) => [h.s, h.k]), [["SOL-USD", "crypto"]]);
  assert.deepEqual(searchEverything("usdmxn", universe, board, ROWS).map((h) => h.s), ["USDMXN"]);
  assert.deepEqual(searchEverything("mxn", universe, board, ROWS).map((h) => h.s), ["USDMXN"]);
  assert.equal(searchEverything("gold", universe, board, ROWS)[0].sec, "Futures: Metals");
  const spy = searchEverything("spy", universe, board, ROWS);
  assert.equal(spy.length, 1, "SPY from the board and the directory is one market");
  const pref = searchEverything("abr-pd", universe, board, ROWS);
  assert.deepEqual(pref.map((h) => [h.s, h.sec, h.k]), [["ABR-PD", "Preferred", "equity"]]);
  assert.deepEqual(searchEverything("   ", universe, board, ROWS), []);
  assert.ok(searchEverything("a", universe, board, ROWS, 3).length <= 3);
});

test("the generated directory is whole and well formed", () => {
  assert.ok(listedDirectory.total > 10_000, `only ${listedDirectory.total} rows`);
  assert.equal(listedDirectory.rows.length, listedDirectory.total);
  assert.ok(Number.isFinite(Date.parse(listedDirectory.builtAt)));
  const seen = new Set<string>();
  for (const row of listedDirectory.rows) {
    assert.equal(row.length, 5);
    assert.ok(row[0] && !seen.has(row[0]), `duplicate or empty symbol ${row[0]}`);
    seen.add(row[0]);
    assert.ok(row[1].length > 0 && !/undefined|NaN/.test(row[1]), `bad name for ${row[0]}`);
    assert.ok("QNAPZVMF".includes(row[2]) && row[2].length === 1, `bad exchange for ${row[0]}`);
    assert.ok("safpwurn".includes(row[3]) && row[3].length === 1, `bad kind for ${row[0]}`);
  }
  for (const s of ["AAPL", "SPY", "BRK.B", "QQQ"]) assert.ok(seen.has(s), `${s} missing`);
  // No test issues.
  assert.ok(!seen.has("ZZZTX") && !seen.has("ATEST"));
});

test("the widened lists hold no duplicates and route every added coin", () => {
  assert.equal(new Set(BOARD_COIN_IDS).size, BOARD_COIN_IDS.length);
  assert.equal(BOARD_COIN_IDS.length, 62);
  assert.equal(ORIGINAL_COIN_IDS.length, 18);
  for (const c of ADDED_COINS) {
    assert.match(c.symbol, /^[A-Z0-9]+-USD$/);
    assert.ok(YAHOO_PLAIN_COINS.has(c.symbol) !== COINBASE_ONLY_COINS.has(c.symbol), `${c.symbol} must read exactly one source`);
    assert.ok(!["USDT-USD", "USDC-USD", "DAI-USD", "PYUSD-USD", "PAXG-USD", "CBETH-USD"].includes(c.symbol));
  }
  for (const id of YAHOO_PLAIN_COINS) assert.ok(ADDED_COINS.some((c) => c.symbol === id));
  assert.equal(new Set(ADDED_FX.map((f) => f.id)).size, ADDED_FX.length);
  for (const old of ["EURUSD", "USDJPY", "GBPUSD", "AUDUSD", "USDCHF", "USDCAD", "NZDUSD"]) assert.ok(!ADDED_FX.some((f) => f.id === old));
  assert.equal(new Set(ADDED_FUTURES.map(([s]) => s)).size, ADDED_FUTURES.length);
  for (const [s, name] of ADDED_FUTURES) {
    assert.ok(FUTURES_GROUP[s], `${s} has no group`);
    assert.ok(name.length > 0);
  }
  assert.equal(Object.keys(FUTURES_GROUP).length, 14 + ADDED_FUTURES.length);
});

// debug2 (2026-12-13): live, the search palette answered "Nothing matches" for "eur/usd" and "EURUSD=X" (the id in the
// site's own market addresses) after debugall B3 shipped: that fix scored the palette's entries, but the entry only
// exists when the site's search returns it, and the search knew the pair only as "EURUSD" and "EUR".
test("debug2: the search finds a currency pair as people write it, and the Yahoo id the site's addresses use", () => {
  const board: BoardMarket[] = [
    { id: "EURUSD", symbol: "EUR", name: "Euro", kind: "fx", group: "Majors" },
    { id: "USDJPY", symbol: "JPY", name: "Yen", kind: "fx", group: "Majors" },
    { id: "EUR", symbol: "EUR", name: "Not a currency", kind: "equity", group: "" },
  ];
  for (const q of ["eur/usd", "EURUSD=X", "eur usd", "EUR-USD", "eurusd"]) assert.equal(searchEverything(q, [], board, [])[0]?.s, "EURUSD", `"${q}" finds the euro`);
  for (const q of ["usd/jpy", "JPY=X", "USDJPY=X"]) assert.equal(searchEverything(q, [], board, [])[0]?.s, "USDJPY", `"${q}" finds the yen`);
  assert.deepEqual(fxAliases("AAPL"), [], "only six-letter pair ids");
  assert.equal(searchEverything("gbp/usd", [], board, []).length, 0);
});
