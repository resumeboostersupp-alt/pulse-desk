// tabs23 (every tab, next round): what tabs22 left (the fund page's slow range read, three pages' layout shift), empty
// cells given their reason, long phone pages folded, and one decision aid per tab. Made-up rows; no outside host.
//
//   node --experimental-strip-types --test src/lib/tabs23.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---------------------------------------------------------------- A1: the fund page's range read
// Live check 50717983861 (after tabs21): fund 7.2 s wide / 8.0 s phone, its last read loadConformalAssets (3.5-7.4 s):
// fourteen Yahoo daily charts read one after another, to draw one market's line.

test("in batches: at most `width` reads run at once, and the answers keep the list's order", async () => {
  const { inBatches } = await import("./in-batches.ts");
  let running = 0;
  let most = 0;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const got = await inBatches([5, 1, 4, 2, 3, 0, 6], 3, async (x) => {
    running++;
    most = Math.max(most, running);
    await wait(x);
    running--;
    return x * 10;
  });
  assert.deepEqual(got, [50, 10, 40, 20, 30, 0, 60]);
  assert.equal(most, 3);
  assert.deepEqual(await inBatches([], 3, async (x: number) => x), []);
  assert.deepEqual(await inBatches([1, 2], 0, async (x) => x + 1), [2, 3]);
});

test("the fund, coin and currency pages ask for their own market's range only", () => {
  const fn = src("lib/conformal-assets.functions.ts");
  assert.match(fn, /export const loadConformalAssetFor = createServerFn/);
  assert.match(fn, /inBatches\(RANGE_MARKETS, CHART_READS_AT_ONCE,/);
  assert.match(fn, /export const CHART_READS_AT_ONCE = 3;/);
  // The whole set's cache serves a single market first; a market read on its own is cached an hour.
  assert.match(fn, /if \(cache && Date\.now\(\) - cache\.at < cache\.ttl\) return \{ \.\.\.cache\.data, markets: cache\.data\.markets\.filter/);
  // Two callers at once share one build of the whole set.
  assert.match(fn, /if \(pending\) return pending;/);
  const line = src("components/models5-lines.tsx");
  assert.match(line, /useServerFn\(loadConformalAssetFor\)/);
  assert.match(line, /fetchAssets\(\{ data: \{ yahoo \} \}\)/);
  assert.doesNotMatch(line, /useServerFn\(loadConformalAssets\)/);
});

// ---------------------------------------------------------------- A2: layout shift tabs22 named
// equity/directory 0.52 (0.36 of it: the likely-laggard card's one loading line became ~180 px of symbols above the
// directory), portfolio/all 0.40 (the holdings table 244 -> 1,996 px), futures/context 0.39 (Futures in context's
// loading line became a 60-row table above "Sessions, curves and positioning").

test("the laggard list, the model portfolio and Futures in context hold their place while they load", () => {
  assert.match(src("components/laggard-warning.tsx"), /if \(!got\) return <p className="min-h-\[11\.5rem\] text-xs text-muted" data-laggard-loading="">Loading the likely-laggard list…<\/p>;/);
  assert.match(src("components/model-portfolio.tsx"), /\{load === undefined && <p className="mt-3 min-h-\[100dvh\] text-sm text-muted" data-portfolio-loading="">Loading…<\/p>\}/);
  const fx = src("components/futures-extra.tsx");
  assert.equal((fx.match(/min-h-\[100dvh\] text-sm text-muted" data-futures-extra-loading=""/g) ?? []).length, 2);
});

// ---------------------------------------------------------------- B: empty cells, each with its reason
// Live check 50717983861: screener/breakout 27.1% empty (EPS on a year ago 23/30, Sales 21/30, Growth leg 21/30);
// undervalued 10.1% (Signal 44/100, News mood 81/100, EV/EBIT 14, FCF yield 10, Altman Z 8, 3-yr dilution 6).

test("breakout growth: an empty cell says not read yet, none filed or no year-ago; a figure says nothing", async () => {
  const { growthWhy } = await import("./breakout-forward.ts");
  assert.equal(growthWhy(null, null)?.word, "not read yet");
  assert.equal(growthWhy({ growth: null, growthAt: null }, undefined)?.word, "not read yet");
  assert.equal(growthWhy({ growth: null, growthAt: Date.UTC(2026, 11, 1) }, null)?.word, "none filed");
  assert.match(growthWhy({ growth: null, growthAt: Date.UTC(2026, 11, 1) }, null)!.title, /^Read 2026-12-01:/);
  const growth = { epsYoy: [null, 0.1, 0.2], salesYoy: [0.3, null, null], epsAccelerating: null, salesAccelerating: null, canslim: true, newestEnd: "2026-09-30" };
  assert.equal(growthWhy({ growth, growthAt: 1 }, growth.epsYoy[0])?.word, "no year-ago");
  assert.equal(growthWhy({ growth, growthAt: 1 }, growth.salesYoy[0]), null);
  assert.equal(growthWhy({ growth, growthAt: 1 }, false), null);
  const ui = src("components/breakout.tsx");
  assert.match(ui, /<GrowthCell x=\{r\.extras\} v=\{r\.extras\?\.growth\?\.epsYoy\[0\]\} \/>/);
  assert.match(ui, /<GrowthCell x=\{r\.extras\} v=\{r\.extras\?\.growth\?\.salesYoy\[0\]\} \/>/);
  assert.match(ui, /r\.flags\.canslim == null \? <GrowthCell x=\{r\.extras\} v=\{null\} \/>/);
});

test("undervalued: the remaining empty figures and the Signal and News mood cells carry a reason word", async () => {
  const { shortWhy, CONTEXT_EMPTY } = await import("./value/view.ts");
  assert.equal(shortWhy("not used for banks and insurers"), "n/a: finance");
  assert.equal(shortWhy("no cash figure filed"), "no cash filed");
  assert.equal(shortWhy("enterprise value zero or below"), "EV ≤ 0");
  assert.equal(shortWhy("no operating income filed"), "not filed");
  assert.equal(shortWhy("no operating cash flow or capital spending filed for the twelve months"), "not filed");
  assert.equal(shortWhy("no cover-page share count about three years back"), "< 3 years");
  assert.equal(shortWhy("balance-sheet figures not kept yet"), "not read yet");
  // Older words unchanged.
  assert.equal(shortWhy("no interest expense filed"), "none filed");
  assert.equal(shortWhy("loss"), "loss");
  assert.equal(shortWhy("something new"), null);
  assert.equal(CONTEXT_EMPTY.signal.text, "not scored");
  assert.equal(CONTEXT_EMPTY.mood.text, "no news");
  const ui = src("components/undervalued-tab.tsx");
  assert.match(ui, /\{CONTEXT_EMPTY\.signal\.text\}/);
  assert.match(ui, /\{CONTEXT_EMPTY\.mood\.text\}/);
  assert.doesNotMatch(ui, /<Dash why="no news record for this stock" \/>/);
});

// ---------------------------------------------------------------- C: long phone pages
// Over 30,000 px on a phone (live check 50717983861): setups/all 44,043, econ/all 40,521, politics/all 38,273, deals/all
// 37,591, futures/all 30,711; bets/questions 38,819 (4,239 wide), kalshi/questions 32,560, polymarket/questions 29,606;
// screener/opportunities 30,848.

test("Everything folds the other sub-tabs on Economy, Politics, Setups, Deals and Futures, like the other long tabs", async () => {
  const { viewsOf, foldsInAll, ALL_VIEW } = await import("./page-views.ts");
  for (const tab of ["econ", "politics", "setups", "deals", "futures"]) {
    const def = viewsOf(tab)!;
    assert.ok(def.foldInAll, `${tab} folds Everything`);
    assert.equal(foldsInAll(tab, def.fallback, ALL_VIEW), false, `${tab}: its default is drawn`);
    const other = def.views.find((v) => v.key !== def.fallback)!;
    assert.equal(foldsInAll(tab, other.key, ALL_VIEW), true, `${tab}: ${other.key} folds`);
    assert.equal(foldsInAll(tab, other.key, other.key), false, `${tab}: its own sub-tab draws it`);
  }
});

test("a question row wraps its badge and chance under the question on a phone, so the question keeps the width", () => {
  const b = src("components/bets.tsx");
  assert.match(b, /className="group flex min-h-16 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3 pr-3 text-left sm:flex-nowrap sm:gap-3 sm:pr-4" data-question-row="">\n\s*<span className="min-w-0 basis-full sm:basis-auto">/);
});

test("Deals' waiting headlines and Best buys show their first rows, then the rest on request", () => {
  const d = src("components/small-deals.tsx");
  assert.match(d, /const AWAITING_FIRST = 10;/);
  assert.match(d, /useShowFirst\(l\?\.awaiting \?\? \[\], AWAITING_FIRST, "headlines"\)/);
  assert.match(d, /\{awaiting\.shown\.map\(\(h\) => \(/);
  assert.match(d, /\{awaiting\.more\}/);
  const best = src("components/screener-best.tsx");
  assert.match(best, /useShowFirst\(view && !\("unavailable" in view\) \? view\.rows : NO_BEST, FIRST_ROWS, "BUYs"\)/);
  assert.match(best, /\{first\.shown\.map\(\(b, i\) => <Row /);
});

// ---------------------------------------------------------------- D: one decision aid per tab

test("Undervalued: each row says when the company next reports, from one read for the page's rows", async () => {
  const { earningsShort, earningsSoon } = await import("./next-earnings.ts");
  const at = "2026-12-20T15:00:00Z";
  assert.equal(earningsShort(null, "2026-12-21"), "not read");
  assert.equal(earningsShort({ date: null, timing: null, confirmed: false, readAt: at }, "2026-12-21"), "none ahead");
  assert.equal(earningsShort({ date: "2026-12-21", timing: "a", confirmed: true, readAt: at }, "2026-12-21"), "today");
  assert.equal(earningsShort({ date: "2026-12-22", timing: "b", confirmed: false, readAt: at }, "2026-12-21"), "~tomorrow");
  assert.equal(earningsShort({ date: "2027-01-29", timing: null, confirmed: true, readAt: at }, "2026-12-21"), "Jan 29 · 39d");
  assert.equal(earningsSoon({ date: "2026-12-28", timing: null, confirmed: true, readAt: at }, "2026-12-21"), true);
  assert.equal(earningsSoon({ date: "2026-12-29", timing: null, confirmed: true, readAt: at }, "2026-12-21"), false);
  assert.equal(earningsSoon(null, "2026-12-21"), false);
  const fn = src("lib/next-earnings.functions.ts");
  assert.match(fn, /readNextEarnings\(await getSql\(\), data\.symbols, today\)/);
  assert.match(fn, /\.slice\(0, EARNINGS_READ_MAX\)/);
  const ui = src("components/undervalued-tab.tsx");
  assert.match(ui, /const earnings = useNextEarnings\(page \? page\.rows\.map\(\(r\) => r\.s\) : \[\]\);/);
  assert.match(ui, /label: "Next report",[^\n]*cell: \(r\) => <NextReport symbol=\{r\.s\} \/>/);
  assert.match(ui, /<Earnings\.Provider value=\{earnings\}>/);
});

test("Dividends: the estimated ex-day says the last session to buy and still be paid", async () => {
  const { buyByDay } = await import("./tabs23.ts");
  // Thursday 2027-01-14 ex-day: buy by Wednesday the 13th.
  assert.deepEqual(buyByDay("2027-01-14", "2026-12-21"), { day: "2027-01-13", words: "buy by Jan 13" });
  // A Monday ex-day after a weekend: the Friday before.
  assert.equal(buyByDay("2027-01-11", "2026-12-21")?.day, "2027-01-08");
  // An estimate on a Saturday: the Friday.
  assert.equal(buyByDay("2027-01-09", "2026-12-21")?.day, "2027-01-08");
  // The day after a holiday (New Year's Day 2027 is a Friday): the Thursday.
  assert.equal(buyByDay("2027-01-04", "2026-12-21")?.day, "2026-12-31");
  // Tomorrow's ex-day: today's close.
  assert.equal(buyByDay("2026-12-22", "2026-12-21")?.words, "buy by today's close");
  // No estimate, or one not after today: nothing.
  assert.equal(buyByDay(null, "2026-12-21"), null);
  assert.equal(buyByDay("2026-12-21", "2026-12-21"), null);
  assert.equal(buyByDay("2026-12-01", "2026-12-21"), null);
  const ui = src("components/dividends-tab.tsx");
  // tabs37: the cell itself leaves out an estimate that has passed (upcomingEx), then gives the buy-by day.
  assert.match(ui, /cell: \(r\) => <NextExCell nextEst=\{r\.nextEst\} \/>/);
  assert.match(ui, /const today = newYorkNow\(Date\.now\(\)\)\.day;\n\s*const nextEst = upcomingEx\(stored, today\);[^]*?const by = buyByDay\(nextEst, today\);/);
});
