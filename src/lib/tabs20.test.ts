// tabs20: every tab, next round. Item 1: every BUY / NOT A BUY word drawn outside a badge goes through rating-words.ts;
// item 2: Undervalued's short share of the count is withheld, with why, when the filed count fails shortOverCount.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BOARD_RECORDS, NOT_PROVEN, ratingWords, recordFor, verdictNote, verdictWord, type Board } from "./rating-words.ts";
import { flipNotice } from "./buy-flip.ts";
import { shortOf } from "./value/view.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const src = (p: string) => readFileSync(join(root, p), "utf8");

test("verdictWord and verdictNote follow ratingWords on every board", () => {
  for (const board of Object.keys(BOARD_RECORDS) as Board[]) {
    const w = ratingWords(board, "buy");
    assert.equal(verdictWord(board, true), w.word, board);
    assert.equal(verdictWord(board, false), "NOT A BUY", board);
    assert.equal(verdictNote(board), w.proven ? "" : ` (${NOT_PROVEN})`, board);
    // a passed record of the board's own rule and market gives the plain word and no note (tests1: a board with none
    // never does), and so does a passing rule named beside it, except on the stricter stock BUY, which waits for its own
    const own = recordFor(board, "buy") != null;
    assert.equal(verdictWord(board, true, { verdict: "passed" }), own ? "BUY" : "LEANS UP", board);
    assert.equal(verdictWord(board, true, { passingRule: true }), BOARD_RECORDS[board].rule === "strict-v1" ? "LEANS UP" : "BUY", board);
    assert.equal(verdictNote(board, { verdict: "passed" }), own ? "" : ` (${NOT_PROVEN})`, board);
  }
});

test("buys6: Undervalued's badge and counts take the stock BUY word every page shows from rating-words", () => {
  const ui = src("src/components/undervalued-tab.tsx");
  assert.match(ui, /const BUY_WORDS = ratingWords\("stocks-indicator", "buy"\);/);
  assert.match(ui, /\{v\.buy \? BUY_WORDS\.word : "NOT A BUY"\}/);
  assert.doesNotMatch(ui, /\{v\.buy \? "BUY" : "NOT A BUY"\}/);
  // The older rule's own Signal column is gone: it could say BUY beside a stock that is not one.
  assert.doesNotMatch(ui, /signalVerdict/);
});

test("the alerts poller's notification says what the badge says, never a plain BUY before the record passes", () => {
  const n = flipNotice("NVDA");
  const w = ratingWords("stocks-indicator", "buy");
  assert.equal(n.title, `Pulse Desk: NVDA turned ${w.word}`);
  if (!w.proven) {
    assert.doesNotMatch(n.title, /turned BUY/);
    assert.match(n.body, /not a proven edge/);
  }
  const poller = src("src/components/alerts-poller.tsx");
  assert.match(poller, /const t = flipNotice\(sym, boards\.get\(sym\)\); new Notification\(t\.title/);
  assert.doesNotMatch(poller, /turned BUY`/);
});

/** Every non-test source file under src/components and src/lib. */
function sources(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(join(root, d))) {
      const p = `${d}/${f}`;
      if (statSync(join(root, p)).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !/-results\.ts$/.test(f) && f !== "changelog.ts") out.push(p);
    }
  };
  walk("src/components");
  walk("src/lib");
  return out;
}

test("no source draws a plain BUY rating word outside rating-words.ts (the forms the grep found, tabs20)", () => {
  // The forms that drew a plain BUY as a rating word: a ternary yielding "BUY", a count "N BUY", "turned BUY". Trade
  // sides (side === "BUY") and the stored tokens are not drawn words. commodities-round2.tsx is commodities4's this round.
  const drawn = [/\? "BUY"\s*:/, /\? `BUY[ $]/, /\} BUY`/, /turned BUY[`"]/, /"BUY first"|"BUY only"/];
  const allowed = new Set(["src/lib/rating-words.ts", "src/lib/value/view.ts", "src/lib/buy-flip.ts", "src/components/commodities-round2.tsx"]);
  const hits: string[] = [];
  for (const f of sources()) {
    if (allowed.has(f)) continue;
    src(f).split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      if (drawn.some((re) => re.test(line))) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test("the surfaces the grep found now read their word from rating-words", () => {
  const want: Array<[string, RegExp]> = [
    ["src/components/bb-squeeze.tsx", /verdictWord\(c\.board \?\? "stocks-indicator", isBuyCode\(c\.code\)\)/],
    ["src/components/catalysts-tab.tsx", /\{catalystCall\(r\.v\)\}/],
    ["src/components/screener-scans.tsx", /const BW = verdictWord\("stocks-wide", true\);/],
    ["src/components/price-chart.tsx", /verdictWord\(boardOfKind\(kind\), vp\.code > 0\)/],
    ["src/components/screener-every.tsx", /\["signal", `\$\{verdictWord\("stocks-wide", true\)\} first`\]/],
    ["src/components/screener-best.tsx", /verdictWord\("stocks-best", true\)/],
    ["src/components/screener-opps.tsx", /verdictWord\("stocks-opps", true\)/],
    ["src/components/signals-today.tsx", /verdictWord\("stocks-indicator", true\)\} calls, strongest first/],
    ["src/lib/screener-every.ts", /\$\{verdictWord\(boardOfListing\("stocks-wide", r\.kind\), true\)\}\$\{r\.verdict === 2/],
    ["src/lib/screener-scan.server.ts", /\$\{verdictWord\(boardOfListing\("stocks-wide", r\.kind\), true\)\} again/],
    ["src/lib/tab-buy-line.ts", /const word = verdictWord\(board, true\);/],
    ["src/lib/nav-badges.ts", /"buy-flip": `turned \$\{verdictWord\("stocks-indicator", true\)\}`/],
    ["src/lib/catalysts5/calendar.ts", /catalystCall\(r\.v\)/],
  ];
  for (const [f, re] of want) assert.match(src(f), re, f);
});

test("item 2: a share count the short position dwarfs gives no share of shares out, and says why (FBYD)", () => {
  // FBYD (tabs17, 2026-12-20): 2,652,956 shares sold short against a filed count of 10.
  const fbyd = shortOf({ settle: "2026-11-28", shares: 2_652_956, previous: 2_400_000, daysToCover: 3.1 }, 10);
  assert.equal(fbyd?.pctShares, null);
  assert.match(fbyd?.pctWhy ?? "", /the count is not this listing's/);
  assert.equal(fbyd?.shares, 2_652_956, "the short position itself is still shown");
  // an ordinary count: the share, no reason
  const ok = shortOf({ settle: "2026-11-28", shares: 5_000_000, previous: null, daysToCover: 2 }, 100_000_000);
  assert.equal(ok?.pctShares, 0.05);
  assert.equal(ok?.pctWhy, null);
  // short above the count but under twice it (rare, real) still shows
  assert.equal(shortOf({ settle: "2026-11-28", shares: 150, previous: null, daysToCover: null }, 100)?.pctShares, 1.5);
  // no count: no share, no reason
  const none = shortOf({ settle: "2026-11-28", shares: 150, previous: null, daysToCover: null }, null);
  assert.equal(none?.pctShares, null);
  assert.equal(none?.pctWhy, null);
  assert.match(src("src/components/undervalued-tab.tsx"), /No share of the count shown: \$\{r\.ctx\.short\.pctWhy\}/);
});

test("item 5: Undervalued, Short interest and Dividends carry their figure's lineage note on the main panel", async () => {
  const { lineageNote } = await import("./lineage.ts");
  const want: Array<[string, string]> = [
    ["src/components/undervalued-tab.tsx", 'data-lineage="value-score" title={lineageNote("value-score", { readAt: meta.at })}'],
    ["src/components/short-interest.tsx", 'data-lineage="short-share" title={lineageNote("short-share", { readAt: board.firstSeen ?? null })}'],
    ["src/components/dividends-tab.tsx", 'data-lineage="dividend-yield" title={lineageNote("dividend-yield", { readAt: view.newestRead ?? null })}'],
  ];
  for (const [f, s] of want) assert.ok(src(f).includes(s), f);
  assert.match(lineageNote("short-share", { readAt: "2026-12-12" }), /^Short share: shares sold short over the share count, as of FINRA's settlement day\. From FINRA, read 2026-12-12\./);
});

test("item 4: the chart's plot is a new box, never the loading holder restyled", () => {
  const pc = src("src/components/price-chart.tsx");
  // the holder and the plot carry different keys, so React mounts the plot instead of reusing the holder's box
  assert.match(pc, /<div key="holder" data-chart-holder role=/);
  assert.match(pc, /<div\s+key="plot"\s+className="relative h-\[calc/);
  // charts2: the plot's height is the holder's (21.5rem with a volume pane, h-72 without; price-plot.test.ts checks the
  // px), 6rem more on a phone for both (charts2-b), 8rem more on a wide screen (charts3)
  assert.match(pc, /style=\{\{ "--plot-h": `\$\{plotPx\}px` \} as CSSProperties\}/);
  assert.match(pc, /h-\[calc\(var\(--plot-h\)\+6rem\)\] w-full touch-pan-y rounded-md sm:h-\[var\(--plot-h\)\]/);
  assert.match(pc, /const plotPx = plotHeight\(\{ vol, panes: shownPanes\.length \}\);/);
  // every loading, failed and empty state draws through the one holder
  assert.equal((pc.match(/className=\{`flex \$\{kind === "fx" \? "h-\[24rem\] sm:h-72 lg:h-\[26rem\]" : "h-\[27\.5rem\] sm:h-\[21\.5rem\] lg:h-\[29\.5rem\]"\}/g) ?? []).length, 1);
});

test("item 4: the market section holds a phone screen until a market is open; the Signal card holds 40rem from sm up", async () => {
  const { MARKET_WAIT_HOLD } = await import("./market-layout.ts");
  assert.equal(MARKET_WAIT_HOLD, "min-h-[100dvh] lg:min-h-0");
  const desk = src("src/components/desk.tsx");
  assert.ok(desk.includes('lg:order-2 ${!selected && board === null && !boardError ? MARKET_WAIT_HOLD : ""}'));
  assert.match(desk, /board === null && !boardError \? "Opening the market…" : "Pick a market\."/);
  assert.match(src("src/components/signal-card.tsx"), /export const SIGNAL_READING_HOLD = "min-h-\[100dvh\] sm:min-h-\[40rem\]";/);
});
