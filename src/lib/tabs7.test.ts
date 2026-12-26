// tabs7 (2026-12-14): every test here was run on the integrator head first and failed there.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// ---------------------------------------------------------------- Currencies: "Loading history…" past 15 s
// Live checks 49312574573, 49321145684, 49324452306 (builds babf82f1, 64f0f701): markets:currency still said "Loading
// history…" at 15 s even with dataaudit8's 11 s deadline live. Reproduced from this machine on the deployed site with the
// CPU slowed 8x (a loaded CI runner): the price history for EURUSD=X was asked 16 times in 16 s, each answer thrown away.
// React kept the address's own setSelected update (queued from the mount effect at an idle lane) waiting behind a page
// that re-renders every ~0.5 s, so every render re-applied the earlier board update from a null base, and that updater
// built a NEW market object (askedMarket(...)) each time. A new object is a new `selected`, the history effect ran again,
// cancelled the read in flight and restarted the deadline: the page loaded for ever on a slow machine and fine on a fast one.

test("currency: the board's first-market update gives the same object every time React re-applies it", async () => {
  const { firstMarketUpdate } = await import("./selected-market.ts");
  const rows = [{ id: "SPY", symbol: "SPY", name: "S&P 500 ETF", kind: "equity" as const, price: 1, change: 0 }];
  const update = firstMarketUpdate(rows, "?tab=markets&s=EURUSD%3DX&k=fx", "/");
  // React re-applies a kept update from the base state (null) on every render while an earlier one waits.
  const a = update(null);
  const b = update(null);
  assert.ok(a && a.id === "EURUSD=X" && a.kind === "fx");
  assert.equal(a, b);
  // A market already open is kept as it is.
  const open = { id: "AAPL", symbol: "AAPL", name: "Apple", kind: "equity" as const, price: 1, change: 0 };
  assert.equal(update(open), open);
  // No market asked: SPY's own row (the same object).
  assert.equal(firstMarketUpdate(rows, "?tab=markets", "/")(null), rows[0]);
});

test("currency: the address's market update gives the same object every time React re-applies it", async () => {
  const { addressMarketUpdate } = await import("./selected-market.ts");
  const update = addressMarketUpdate(new URLSearchParams("tab=markets&s=EURUSD%3DX&k=fx"), "EURUSD=X", "fx");
  const a = update(null);
  assert.ok(a);
  assert.equal(update(null), a);
  // The same market already open (from the board, with a price): kept.
  const cur = { id: "EURUSD=X", symbol: "EURUSD=X", name: "Euro", kind: "fx" as const, price: 1.17, change: 0 };
  assert.equal(update(cur), cur);
});

test("currency: the open market's key changes only with its id and kind", async () => {
  const { marketKey } = await import("./selected-market.ts");
  assert.equal(marketKey(null), "");
  const a = marketKey({ id: "EURUSD=X", kind: "fx" });
  assert.equal(a, marketKey({ id: "EURUSD=X", kind: "fx" }));
  assert.notEqual(a, marketKey({ id: "EURUSD=X", kind: "futures" }));
});

test("currency: the desk uses both updates and reads the history on the market's key, not the object", () => {
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(src, /setSelected\(firstMarketUpdate\(/);
  assert.match(src, /setSelected\(addressMarketUpdate\(/);
  // The history read's effect: keyed on the market (id + kind) and the retry count, never on the object itself.
  const at = src.indexOf("historyDeadline(seriesDeadlines.current");
  assert.ok(at > 0);
  const tail = src.slice(at, at + 4000);
  assert.match(tail, /\}, \[selectedKey, seriesTry\]\);/);
});

// ---------------------------------------------------------------- Currencies in context: "Reading a year of closes…"
// Live check 49312574573: fx/context@phone still said "Reading a year of closes, central-bank rates and futures
// positioning…" at 15 s. The panel waited for all of its parts at once, and a cold server reads eight central banks
// (the ECB's own timeout is 25 s) before it answers. The closes are the table; the rates and the CFTC weeks now get a
// few seconds, and a part still on its way is named so the page asks again shortly instead of in five minutes.

test("fx context: a slow central-bank read does not hold the table; the answer names it late and a later ask has it", async () => {
  const { forgetTabExtras, loadFxExtra } = await import("./tab-extras.server.ts");
  forgetTabExtras();
  const NOW = Date.parse("2026-12-14T15:00:00Z");
  const closes = Array.from({ length: 300 }, (_, i) => ({ t: NOW - (300 - i) * 86400_000, c: 1.1 + i / 1000 }));
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const deps = {
    now: () => NOW,
    waitMs: 30,
    closes: async () => closes,
    cot: async () => [],
    bank: async () => null,
    fed: async () => null,
    moreRates: async () => {
      await gate;
      return { CHF: { ccy: "CHF", bank: "Swiss National Bank", rate: 0, label: "policy rate", date: "2026-12-11", source: "Swiss National Bank", url: "https://www.snb.ch/" } };
    },
  };
  const item = { id: "EURUSD", symbol: "EURUSD", name: "Euro", feed: "EURUSD=X" };
  // audit26: the rates stay shut until the first answer is back (a 10 s safety opens them only if the table waited for
  // them), so an answer with the gate still shut is one that did not wait. The old bound (answered in under 1 s of wall
  // clock) failed on a loaded machine with no rule broken (preship's known list).
  let forced = false;
  const safety = setTimeout(() => {
    forced = true;
    release();
  }, 10_000);
  const first = await loadFxExtra({ items: [item] }, deps as never);
  clearTimeout(safety);
  assert.equal(forced, false, "answered without waiting for the rates");
  assert.equal(first.rows.length, 1);
  assert.equal(first.rates, null);
  assert.deepEqual(first.late, ["rates"]);
  release();
  await new Promise((r) => setTimeout(r, 5));
  const second = await loadFxExtra({ items: [item] }, deps as never);
  assert.deepEqual(second.late, []);
  assert.equal(second.rates?.value.CHF?.rate, 0);
  forgetTabExtras();
});

test("fx context: the panel asks again soon (not in five minutes) while a part is late, at most three times", async () => {
  const { lateRetryMs } = await import("./extra-pages.ts");
  assert.equal(lateRetryMs({ late: ["rates"] }, 0), 20_000);
  assert.equal(lateRetryMs({ late: ["rates"] }, 3), null);
  assert.equal(lateRetryMs({ late: [] }, 0), null);
  assert.equal(lateRetryMs(null, 0), null);
  const src = readFileSync(new URL("../components/extra-pages.tsx", import.meta.url), "utf8");
  assert.match(src, /lateRetryMs\(/);
  const fx = readFileSync(new URL("../components/fx-extra.tsx", import.meta.url), "utf8");
  assert.match(fx, /late/);
});

// ---------------------------------------------------------------- Crypto: Every coin on Coinbase and Binance
test("crypto: the day's swing is (24-hour high − low) / low, from the same exchange as the low and high", async () => {
  const { daySwing, boardRow } = await import("./outside/exchange-board.ts");
  const side = (last: number, low: number, high: number) => ({ last, open: last, high, low, traded: 1e6, trades: 100, volume30d: null });
  assert.equal(daySwing(side(100, 80, 100)), 0.25);
  assert.equal(daySwing(side(1, 1, 1)), 0);
  assert.equal(daySwing({ ...side(1, 1, 1), low: null }), null);
  assert.equal(daySwing(null), null);
  // A coin on both: Coinbase's range (the row's low, high and place in the range are Coinbase's).
  const both = boardRow("ABC-USD", side(10, 8, 12), side(10, 5, 20));
  assert.equal(both.swing, 0.5);
  assert.equal(both.rangeFrom, "coinbase");
  // Binance only: Binance's range, and the row says so.
  const bn = boardRow("XYZ-USD", null, side(10, 5, 20));
  assert.equal(bn.swing, 3);
  assert.equal(bn.rangeFrom, "binance");
});

test("crypto: the table has a Day's swing column and sort, and marks a Binance-only row's range as Binance's", () => {
  const src = readFileSync(new URL("../components/crypto-board.tsx", import.meta.url), "utf8");
  assert.match(src, /Day's swing/);
  assert.match(src, /\["swing", "Widest day's swing"\]/);
  assert.match(src, /rangeFrom === "binance"/);
});

// ---------------------------------------------------------------- Politics: "ordered by the widest gap first"
// The deployed page (2026-12-14 16:40Z) said "Pairs and names are ordered by the widest gap first" and listed the Nobel
// names −5, −3, −4 pts and the pairs 9, 5, 2, 2, 3 pts: the order used the raw gap while the column shows the gap of the
// rounded percents (shownGapPts). The order now follows the figure the reader sees, the raw gap only breaking ties.
test("politics: names and pairs are ordered by the gap as shown (rounded points), raw gap only on a tie", async () => {
  const { byShownGap, widestShownGap } = await import("./desk-figures.ts");
  const rows = [
    { name: "Sudan", kalshi: 0.07, poly: 0.104, gap: -0.034 },
    { name: "UNRWA", kalshi: 0.034, poly: 0.066, gap: -0.032 },
    { name: "ICC", kalshi: 0.04, poly: 0.09, gap: -0.05 },
  ];
  // Shown: Sudan 7 − 10 = −3; UNRWA 3 − 7 = −4; ICC 4 − 9 = −5.
  assert.deepEqual([...rows].sort(byShownGap).map((r) => r.name), ["ICC", "UNRWA", "Sudan"]);
  assert.equal(widestShownGap(rows), 5);
  assert.equal(widestShownGap([]), 0);
  // A tie in points: the larger raw gap first.
  const tie = [{ name: "a", kalshi: 0.451, poly: 0.42, gap: 0.031 }, { name: "b", kalshi: 0.454, poly: 0.415, gap: 0.039 }];
  assert.deepEqual([...tie].sort(byShownGap).map((r) => r.name), ["b", "a"]);
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(src, /\.sort\(byShownGap\)/);
  assert.match(src, /widestShownGap\(b\.shared\) - widestShownGap\(a\.shared\)/);
});

test("politics: the 'gaps of 5 points or more' filter keeps a pair's names at or past 5 shown points and drops a pair left empty", async () => {
  const { gapsAtLeast } = await import("./desk-figures.ts");
  const m = [
    { id: "a", shared: [{ name: "x", kalshi: 0.76, poly: 0.67, gap: 0.09 }, { name: "y", kalshi: 0.47, poly: 0.47, gap: 0 }] },
    { id: "b", shared: [{ name: "z", kalshi: 0.32, poly: 0.34, gap: -0.02 }] },
    { id: "c", shared: [{ name: "w", kalshi: 0.046, poly: 0.094, gap: -0.048 }] }, // shown 5 − 9 = −4: out
  ];
  const out = gapsAtLeast(m, 5);
  assert.deepEqual(out.map((p) => p.id), ["a"]);
  assert.deepEqual(out[0].shared.map((r) => r.name), ["x"]);
  assert.equal(gapsAtLeast(m, 0).length, 3);
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(src, /gapsAtLeast\(data\.matches, minGap\)/);
});

// ---------------------------------------------------------------- Sports (daily fantasy salaries)
test("sports: last 5 against the season is the last-5 average minus the season average, in fantasy points", async () => {
  const { formGap } = await import("./dfs.ts");
  assert.equal(formGap(21.4, 15.3), 6.1);
  assert.equal(formGap(12, 15.5), -3.5);
  assert.equal(formGap(null, 15), null);
  assert.equal(formGap(10, null), null);
  const src = readFileSync(new URL("../components/dfs-salaries.tsx", import.meta.url), "utf8");
  assert.match(src, /Last 5 vs season/);
  assert.match(src, /value="form"/);
  // A healthy player's injury cell says so instead of standing blank.
  assert.match(src, /none listed/);
});

// ---------------------------------------------------------------- Weather lead: "the crowd's favourite"
// Deployed page 2026-12-14 16:40Z: "New York Central Park low 2026-12-15: crowd 52° to 53° 5%, ours 58° or above 70%".
// The crowd's firm favourite was a 5% range because the range the crowd priced highest had a wide (loose) quote and was
// skipped: a 5% range is not the crowd's favourite. A station whose highest-priced range is loose is left out.
test("weather: the lead never names a range as the crowd's favourite when a loosely quoted range is priced above it", async () => {
  const { weatherDisagreements } = await import("./bet-tab-leads.ts");
  const day = (rows: Array<{ label: string; crowd: number; ours: number | null; loose?: boolean }>) => [{ day: "2026-12-15", settled: false, rows }];
  const nyc = { place: "New York Central Park", kind: "low" as const, today: "2026-12-14", days: day([
    { label: "52° to 53°", crowd: 0.05, ours: 0.01 },
    { label: "58° or above", crowd: 0.72, ours: 0.7, loose: true },
    { label: "56° to 57°", crowd: 0.03, ours: 0.2 },
  ]) };
  assert.deepEqual(weatherDisagreements([nyc]), []);
  // A firm favourite with a loose range priced below it still counts.
  const bos = { place: "Boston Logan", kind: "high" as const, today: "2026-12-14", days: day([
    { label: "61° to 62°", crowd: 0.48, ours: 0.2 },
    { label: "63° to 64°", crowd: 0.3, ours: 0.55, loose: true },
  ]) };
  const out = weatherDisagreements([bos]);
  assert.equal(out.length, 1);
  assert.equal(out[0].crowdLabel, "61° to 62°");
  assert.equal(out[0].gapPts, 28);
});

test("weather: the station line names the crowd's top range, saying 'wide quote' when that range's quote is loose", async () => {
  const { crowdFavourite } = await import("./bet-tab-leads.ts");
  const rows = [{ label: "52° to 53°", crowd: 0.05, ours: 0.01 }, { label: "58° or above", crowd: 0.72, ours: 0.7, loose: true }];
  assert.deepEqual(crowdFavourite(rows), { label: "58° or above", crowd: 0.72, wide: true });
  assert.deepEqual(crowdFavourite([{ label: "a", crowd: 0.5, ours: null }, { label: "b", crowd: 0.3, ours: null, loose: true }]), { label: "a", crowd: 0.5, wide: false });
  assert.equal(crowdFavourite([]), null);
  const src = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(src, /crowdFavourite\(d\.rows\)/);
});

// ---------------------------------------------------------------- Insiders and Congress
test("congress: a list's summary counts the stocks ahead of the S&P 500 since their first disclosure and gives the median gap", async () => {
  const { aheadOfSpy } = await import("./congress-trades.ts");
  // MU 782.34 from 800 (−2.2%), SPY from 700 to 707 (+1%): −3.2 pts. META 673.57 from 600 (+12.3%): +11.3 pts. One with no close.
  const out = aheadOfSpy([
    { pxFirst: 800, now: 782.34, spyFirst: 700 },
    { pxFirst: 600, now: 673.57, spyFirst: 700 },
    { pxFirst: null, now: 50, spyFirst: 700 },
  ], 707);
  assert.equal(out.n, 2);
  assert.equal(out.ahead, 1);
  // median of −0.03207 and +0.11262 = 0.04027 (an even count: the mean of the middle two)
  assert.ok(Math.abs((out.median as number) - (((782.34 / 800 - 1 - 0.01) + (673.57 / 600 - 1 - 0.01)) / 2)) < 1e-9);
  assert.deepEqual(aheadOfSpy([], 707), { n: 0, ahead: 0, median: null });
  assert.deepEqual(aheadOfSpy([{ pxFirst: 10, now: 11, spyFirst: 700 }], null), { n: 0, ahead: 0, median: null });
  const src = readFileSync(new URL("../components/congress-trades.tsx", import.meta.url), "utf8");
  assert.match(src, /aheadOfSpy\(/);
});

// ---------------------------------------------------------------- Dividends
// Live check dividends/yield: 53 of 413 cells "–". "Raises in a row" printed "–" for a payer with no raise last year
// (a real 0, not a missing figure); Flags printed "–" for a clean row. ORI, DDS and PGR sat near the top of "Highest yield
// now" on one-off payments (trailing 9.93%, 7.77%, 6.23% against forward 3.33%, 0.26%, 0.18%).
test("dividends: the regular yield leaves the one-off payments out of the trailing twelve months", async () => {
  const { regularYield, streakText } = await import("./dividends.ts");
  // ORI: $3.76 paid in 12 months, $2.50 of it special, price $37.86 → 1.26 / 37.86.
  assert.ok(Math.abs((regularYield(3.76, 2.5, 37.86) as number) - 1.26 / 37.86) < 1e-12);
  assert.equal(regularYield(2.04, 0, 10.08), 2.04 / 10.08);
  assert.equal(regularYield(1, 0, 0), null);
  assert.equal(regularYield(1, 2, 10), null);
  // A streak of 0 is a figure: no raise in the last complete year.
  assert.equal(streakText(0, false), "0");
  assert.equal(streakText(7, false), "7");
  const src = readFileSync(new URL("../components/dividends-tab.tsx", import.meta.url), "utf8");
  assert.match(src, /yR: \{ key: "yR", label: "Regular yield"/);
  assert.match(src, /cols\("s n p yT yR yF/);
  assert.match(src, /title="No flag raised for this payer">none/);
});

// ---------------------------------------------------------------- Explosive: "What moves stocks most"
// Live check exploder/top: rows read "Earnings miss 2026-2026" and "traded a day under $1M a day", and "Up, of 25%+"
// printed "–" on a row with 35 events and no 25% move (0.0%): no share of nothing, but not a missing figure either.
test("explosive: the study's year span and size bucket read as words, and 'Up, of 25%+' says none when no event moved 25%", async () => {
  const { studyRows, yearSpan } = await import("./catalyst-study.ts");
  assert.equal(yearSpan("2026-01-05", "2026-11-30"), "2026");
  assert.equal(yearSpan("2010-02-01", "2026-11-30"), "2010-2026");
  assert.equal(yearSpan(null, "2026-11-30"), "");
  for (const r of studyRows()) {
    assert.doesNotMatch(r.bucket, /a day .* a day$/, r.bucket);
    assert.doesNotMatch(r.years, /^(\d{4})-\1$/, r.years);
  }
  const src = readFileSync(new URL("../components/catalyst-study.tsx", import.meta.url), "utf8");
  assert.match(src, /r\.share25 === 0 \? "none moved 25%"/);
});

test("explosive: the study table sorts by 'Held after 20 sessions' and 'Moved before the news' too", () => {
  const src = readFileSync(new URL("../components/catalyst-study.tsx", import.meta.url), "utf8");
  assert.match(src, /\["held20", "Held after 20 sessions"\]/);
  assert.match(src, /\["runup", "Moved before the news"\]/);
});

// ---------------------------------------------------------------- Under $10: All stocks under $10
// Live check cheap/wide: "–" in Cash runway (8 of 22 rows), Next quarter vs a year ago and Shares in a year where the
// filing has no figure. They now say "not on file" / "no range"; a new sortable column says since when each stock has
// been under $10 (the list's own record, 'before <first day>' for those already under at the start).
test("under $10: missing filing figures say so in words, and an 'Under $10 since' column sorts", () => {
  const src = readFileSync(new URL("../components/under10-wide.tsx", import.meta.url), "utf8");
  assert.match(src, /r\.runway == null \? "not on file"/);
  assert.match(src, /r\.shares == null \? "not on file"/);
  assert.match(src, /\? "no range" :/);
  assert.match(src, /key: "since", label: "Under \$10 since"/);
});

// ---------------------------------------------------------------- Sources
// Live check sources/*: every sub-tab over the 15,000-word budget (16,333 on Coverage, Every source, Not used yet, Data
// use; 23,095 on Data status), because Data use, Every source and Not used yet were built on every sub-tab, hidden.
// They now mount the first time they are shown (an src-* address opens Every source first, so its anchors still land).
test("sources: Data use, Every source and Not used yet mount when first shown, not on every sub-tab", () => {
  const src = readFileSync(new URL("../components/sources.tsx", import.meta.url), "utf8");
  for (const k of ["use", "list", "missing"]) assert.match(src, new RegExp(`<View k="${k}" className="space-y-4" lazy>`), k);
  assert.match(src, /<View k="watch" className="space-y-4">/);
});

// ---------------------------------------------------------------- Deals (strategic)
// Live check strategic/*: By material printed bare "–" for uranium's top producer (USGS publishes no uranium figures) and
// for zinc's and boron's export controls (none in the sources read). New: sort the companies by today's move.
test("deals: the companies sort by today's move, rows without a price last", async () => {
  const { SORT_WORDS, sortRows } = await import("./strategic.ts");
  assert.equal(SORT_WORDS.day, "Today's move");
  const mk = (ticker: string, change: number | null) => ({ row: { ticker } as never, total: 0, biggest: null, first: null, share: null, reliance: null, move: null, figures: { price: 1, change, cap: null, base: null } });
  const got = sortRows([mk("AAA", -0.03), mk("BBB", null), mk("CCC", 0.05), mk("DDD", 0.01)], "day").map((r) => r.row.ticker);
  assert.deepEqual(got, ["CCC", "DDD", "AAA", "BBB"]);
  const src = readFileSync(new URL("../components/strategic.tsx", import.meta.url), "utf8");
  assert.match(src, /imp\.topProducer \?\? <span className="text-muted"[^>]*>not published by USGS<\/span>/);
  assert.match(src, />none found in the sources read<\/span>/);
});

// ---------------------------------------------------------------- tabs7-b: Crypto, tokenised shares
// Integrator 2026-12-14: Binance lists tokenised shares (NVDAB, GOOGLB, MSTRB, SOXLB, SPCXB, ANTB...) as USDT pairs; the
// board listed them as coins. They stay, labelled "tokenised share" with the share they track, can be hidden, and are
// left out of every coin count and total (the board's counts and dollars, movers, heat map, Explosive's coins).
test("crypto: a Binance-only ticker that is a US listing plus B is a tokenised share; real coins are not", async () => {
  const { tokenisedShare, boardRow, buildBoard, boardTotals } = await import("./outside/exchange-board.ts");
  const side = (last: number, traded = 5e6) => ({ last, open: last, high: last * 1.02, low: last * 0.98, traded, trades: 1000, volume30d: null });
  assert.equal(tokenisedShare("NVDAB", null, side(126)), "NVDA");
  assert.equal(tokenisedShare("SOXLB", null, side(33)), "SOXL");
  assert.equal(tokenisedShare("SPCXB", null, side(143)), "SPCX");
  // On Coinbase too: a coin (BNB, ARB), never a share.
  assert.equal(tokenisedShare("BNB", side(447), side(447)), null);
  assert.equal(tokenisedShare("ARB", side(0.1), side(0.1)), null);
  // Binance-only, ends in B, but the stem is no US listing: a coin.
  assert.equal(tokenisedShare("GAIB", null, side(0.01)), null);
  assert.equal(tokenisedShare("B", null, side(1)), null);
  assert.equal(boardRow("NVDAB-USD", null, side(126)).tokenised, "NVDA");
  assert.equal(boardRow("BTC-USD", side(90000), side(90000)).tokenised, null);
  const rows = buildBoard(new Map([["BTC-USD", side(90000, 1e9)]]), new Map([["BTC-USD", side(90000, 2e9)], ["NVDAB-USD", side(126, 3e6)]]));
  const t = boardTotals(rows);
  assert.deepEqual(t.counts, { coinbase: 1, binance: 1, both: 1, coins: 1, tokenised: 1 });
  assert.deepEqual(t.totals, { coinbase: 1e9, binance: 2e9 });
  const { fromCoins } = await import("./explosive-assets.ts");
  assert.ok(fromCoins(rows, null).every((a) => !a.name.includes("NVDAB") && a.symbol !== "NVDAB"));
  const src = readFileSync(new URL("../components/crypto-board.tsx", import.meta.url), "utf8");
  assert.match(src, />tokenised share</);
  assert.match(src, /showTokenised/);
});

// ---------------------------------------------------------------- tabs7-b: Dividends, one company's share classes
// "Petrobras twice" (PBR $15.56 and PBR-A $13.81, both "Petroleo Brasileiro S.A. Petrobras", $1.205 each) is not a
// duplicate: PBR is the common ADR and PBR-A the preferred, two listings with their own prices and returns (5y: +36.1%
// and +35.8%); Petrobras pays both classes the same amount. The cause: the listing master (Nasdaq Trader) gives both one
// name, dropping the class. Same for Bradesco (BBD preferred, BBDO common) and Cemig (CIG preferred, CIG-C common), the
// other two ADR pairs in the directory, and for 35+ US share-class pairs (BF-A / BF-B, BRK-A / BRK-B, GOOG / GOOGL...).
test("dividends: listings that share a company name are told apart by their share class", async () => {
  const { classNames } = await import("./dividends.ts");
  const m = new Map([
    ["PBR", { name: "Petroleo Brasileiro S.A. Petrobras", sector: "", kind: "ADR" as const }],
    ["PBR-A", { name: "Petroleo Brasileiro S.A. Petrobras", sector: "", kind: "ADR" as const }],
    ["BBD", { name: "Banco Bradesco Sa", sector: "", kind: "ADR" as const }],
    ["BBDO", { name: "Banco Bradesco Sa", sector: "", kind: "ADR" as const }],
    ["BF-A", { name: "Brown Forman Inc", sector: "", kind: "Stock" as const }],
    ["BF-B", { name: "Brown Forman Inc", sector: "", kind: "Stock" as const }],
    ["GOOG", { name: "Alphabet Inc.", sector: "", kind: "Stock" as const }],
    ["GOOGL", { name: "Alphabet Inc.", sector: "", kind: "Stock" as const }],
    ["KO", { name: "Coca-Cola Company (The)", sector: "", kind: "Stock" as const }],
  ]);
  const n = classNames(m);
  assert.equal(n.get("PBR")!.name, "Petroleo Brasileiro S.A. Petrobras (common)");
  assert.equal(n.get("PBR-A")!.name, "Petroleo Brasileiro S.A. Petrobras (preferred)");
  assert.equal(n.get("BBD")!.name, "Banco Bradesco Sa (preferred)");
  assert.equal(n.get("BBDO")!.name, "Banco Bradesco Sa (common)");
  assert.equal(n.get("BF-A")!.name, "Brown Forman Inc (class A)");
  assert.equal(n.get("BF-B")!.name, "Brown Forman Inc (class B)");
  // No class in the ticker and none written down: the ticker tells them apart.
  assert.equal(n.get("GOOGL")!.name, "Alphabet Inc. (GOOGL)");
  assert.equal(n.get("KO")!.name, "Coca-Cola Company (The)");
  assert.equal(m.get("PBR")!.name, "Petroleo Brasileiro S.A. Petrobras", "the input map is not changed");
  const src = readFileSync(new URL("./dividends.server.ts", import.meta.url), "utf8");
  assert.match(src, /return classNames\(out\);/);
});

// ---------------------------------------------------------------- tabs7-b: page weight on Explosive, Report, Sources
// Measured on the deployed site 2026-12-14 (budget 15,000 words, 12,000 px on a phone):
//   exploder/all 110,461 words, 85,059 px; exploder/board 42,125 words, 77,128 px; report/all 41,945 px;
//   report/scoreboard 20,794 px; sources/all 24,132 words, 18,290 px.
// Causes: (1) a capped card (.desk-capped, overflow auto) was not a positioned box, so the screen-reader-only spans
// (position: absolute) inside its rows escaped the scroll box and stretched the page (77,128 px on a 3,519 px main);
// (2) Everything built every sub-tab at full length; (3) the Explosive board drew its first 150 rows (~180 words each);
// (4) Most likely to explode next, Just happened and What moves stocks most sat on every sub-tab; (5) the Scoreboard
// table ran 19,923 px on a phone.
test("page weight: capped cards clip their absolute children", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf(".desk-capped {"), css.indexOf("}", css.indexOf(".desk-capped {")));
  assert.match(block, /position: relative;/);
});

test("page weight: Everything on Explosive, Report and Sources folds every sub-tab but the default, built on open", async () => {
  const { foldsInAll, cardsBuiltOn } = await import("./page-views.ts");
  for (const tab of ["exploder", "report", "sources"]) {
    assert.equal(foldsInAll(tab, null, "all"), false, `${tab}: a part on every sub-tab is drawn`);
  }
  assert.equal(foldsInAll("exploder", "board", "all"), true);
  assert.equal(foldsInAll("exploder", "top", "all"), false, "the default sub-tab stays open");
  assert.equal(foldsInAll("exploder", "board", "board"), false, "only in Everything");
  assert.equal(foldsInAll("report", "scoreboard", "all"), true);
  assert.equal(foldsInAll("report", "register", "all"), false);
  assert.equal(foldsInAll("sources", "status", "all"), true);
  assert.equal(foldsInAll("sources", "watch", "all"), false);
  assert.equal(foldsInAll("markets", "anything", "all"), false, "other tabs keep Everything as it was");
  // The three cards that sat on every Explosive sub-tab now sit in one each.
  const EXPLODER = ["today", "explodenext", "justhappened", "bigmove", "board", "week", "whatmoves", "research"];
  assert.deepEqual(cardsBuiltOn("exploder", EXPLODER, "board"), ["board", "week"]);
  assert.deepEqual(cardsBuiltOn("exploder", EXPLODER, "top"), ["today", "explodenext", "justhappened", "bigmove"]);
  const views = readFileSync(new URL("../components/ui/page-views.tsx", import.meta.url), "utf8");
  assert.match(views, /foldsInAll\(/);
  const grid = readFileSync(new URL("../components/ui/desk-grid.tsx", import.meta.url), "utf8");
  assert.match(grid, /foldsInAll\(/);
});

test("page weight: the Explosive board draws 30 rows first; the Scoreboard scrolls inside its box", async () => {
  const src = readFileSync(new URL("../components/explosive-board.tsx", import.meta.url), "utf8");
  assert.match(src, /export const FIRST_PAGE = 30;/);
  assert.match(src, /useState\(FIRST_PAGE\)/);
  const board = readFileSync(new URL("../components/board.tsx", import.meta.url), "utf8");
  assert.match(board, /aria-label="Scoreboard, scrolls"/);
});
