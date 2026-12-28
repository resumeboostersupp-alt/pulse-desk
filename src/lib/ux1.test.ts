// ux1 (owner 2026-12-14: "continue making upgrades to each tab and our charts and the ui/ux. Everything from back end
// to front end"; "You need To clearly indicate if something is a buy or not"). Pure parts and the source facts each
// stage rests on. The live check is the proof of the page-weight figures; these keep the mechanism from sliding back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL_VIEW, foldsInAll, viewForAnchor, viewsOf } from "./page-views.ts";

const source = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");

// ------------------------------------------------------------------ stage A: page weight

// Live check 49368940963 (build 5da8014d): every Model sub-tab rendered 86,889 words, every Exploder sub-tab 18,000-36,000
// on a page 1,250-2,200 px tall, because each View mounted every other sub-tab hidden.
test("stage A: a View mounts on first show and stays mounted; `eager` opts out; the old `lazy` prop is accepted", () => {
  const src = source("ui/page-views.tsx");
  assert.match(src, /export function View\(\{ k, children, className = "", defer = false, eager = false \}/);
  assert.match(src, /const isLazy = !eager \|\| deferred;/);
  assert.match(src, /\{isLazy && !seen\.current \? null : children\}/);
  assert.match(src, /lazy\?: boolean;/);
  // A search or old link naming something inside a part not yet mounted mounts it.
  assert.match(src, /window\.addEventListener\(WANT_EVENT, onWant, \{ once: true \}\)/);
  // An old #sec- address asks the unmounted parts to mount before it gives up.
  assert.match(src, /if \(tries === 3\) window\.dispatchEvent\(new CustomEvent\(WANT_EVENT, \{ detail: hash \}\)\);/);
});

test("stage A: Everything folds every sub-tab but the default on the tabs over the word budget", () => {
  for (const tab of ["model", "cheap", "record", "nfl", "screener", "works", "buy", "weather", "sports", "commodities", "exploder", "report", "sources"]) {
    const def = viewsOf(tab);
    assert.ok(def?.foldInAll, `${tab} folds Everything`);
    assert.equal(foldsInAll(tab, def!.fallback, ALL_VIEW), false, `${tab}: its default is drawn in full`);
    const other = def!.views.find((v) => v.key !== def!.fallback)!;
    assert.equal(foldsInAll(tab, other.key, ALL_VIEW), true, `${tab}: ${other.key} folds on Everything`);
    assert.equal(foldsInAll(tab, other.key, other.key), false, `${tab}: ${other.key}'s own sub-tab draws it`);
  }
});

test("stage A: a plain #link into a closed or unmounted sub-tab opens it; Buy's record ids are declared", () => {
  assert.equal(viewForAnchor("buy", "record-stocks"), "record");
  assert.equal(viewForAnchor("model", "test-2026-12-02-price-target-12m"), "tests");
  const desk = source("desk.tsx");
  assert.match(desk, /closest<HTMLAnchorElement>\("a\[href\^='#'\]"\)/);
  assert.match(desk, /if \(el && !el\.closest\("\[data-view\]\[hidden\]"\)\) return;/);
});

test("stage A: the market page header carries the verdict, read once with the Signal card", () => {
  const card = source("signal-card.tsx");
  assert.match(card, /export function useAssetVerdict\(/);
  assert.match(card, /export function HeaderVerdict\(/);
  // One request per market for both: a module memo, five minutes, failures not kept.
  assert.match(card, /const answerMemo = new Map</);
  assert.match(card, /v\.unavailable && answerMemo\.get\(key\) === hit && answerMemo\.delete\(key\)/);
  // Both read through the hook; nothing else calls the server function.
  assert.equal((card.match(/useServerFn\(loadAssetSignal\)/g) ?? []).length, 1);
  assert.match(card, /const \{ answer, loading, read, waitingForChart, card \} = useAssetVerdict\(/);
  const desk = source("desk.tsx");
  assert.match(desk, /<HeaderVerdict\s+kind=\{selected\.kind\}/);
  // The header's "why" lands on the card, which carries the id on every state.
  assert.equal((card.match(/<section id="signal"/g) ?? []).length, 2);
});

// ------------------------------------------------------------------ stage B: the chart's BUY / NOT A BUY history

import { verdictWord } from "./rating-words.ts";
import { REPLAY_TAIL, changesOf, historyLine, runsOf, stateOf, verdictHistory, type VerdictPoint } from "./signals/verdict-history.ts";
import { cardReading, factsOf, indicatorRule, verdictOf, type DayBar } from "./signals/asset-signal.ts";

const mk = (n: number, f: (i: number) => number, start = "2024-01-01"): DayBar[] => {
  const out: DayBar[] = [];
  let c = 100;
  const t0 = Date.parse(`${start}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    c *= 1 + f(i);
    out.push({ day: new Date(t0 + i * 86_400_000).toISOString().slice(0, 10), close: c, volume: 1000 + (i % 7) * 10 });
  }
  return out;
};
const spy = mk(700, (i) => (i % 2 ? -0.005 : 0.0055));
// Rises for 450 days, then falls: the verdict should read BUY in the rise and turn NOT A BUY in the fall.
const upThenDown = mk(700, (i) => (i < 450 ? 0.002 : -0.002) + 0.015 * Math.sin(i / 7));

test("stage B: each day's verdict reads only the closes up to that day (cutting the history changes no earlier day)", () => {
  const full = verdictHistory(upThenDown, "equity", spy);
  const cut = verdictHistory(upThenDown.slice(0, 520), "equity", spy.slice(0, 520));
  assert.equal(cut.points.length, 520);
  assert.deepEqual(full.points.slice(0, 520), cut.points);
});

test("stage B: the newest day's replayed verdict is the Signal card's indicator verdict", () => {
  for (const n of [430, 600, 700]) {
    const bars = upThenDown.slice(0, n);
    const h = verdictHistory(bars, "equity", spy);
    const f = factsOf(bars, "equity", spy)!;
    const rule = indicatorRule(f, bars.length);
    const v = verdictOf(cardReading(rule, []), rule, f);
    assert.equal(h.points.at(-1)!.code, v.code, `${n} bars`);
    assert.equal(h.points.at(-1)!.reason, v.reason, `${n} bars`);
  }
});

test("stage B: no reading before the rule's 210 closes; BUY in the rise, a change to NOT A BUY in the fall", () => {
  const h = verdictHistory(upThenDown, "equity", spy);
  assert.ok(h.points.slice(0, 209).every((p) => p.code == null));
  assert.ok(h.points.slice(300, 440).some((p) => (p.code ?? 0) > 0), "BUY somewhere in the rise");
  assert.ok(h.changes.some((c) => c.to === "not" && c.day >= upThenDown[450].day), "turned NOT A BUY after the top");
  assert.ok(h.points.slice(600).every((p) => (p.code ?? 0) <= 0), "no BUY deep in the fall");
  // Runs cover every point once, in order.
  assert.equal(h.runs.reduce((s, r) => s + r.days, 0), h.points.length);
  assert.equal(h.runs[0].state, "none");
  // `from` replays only the asked days, with the same answers.
  const late = verdictHistory(upThenDown, "equity", spy, upThenDown[650].day);
  assert.deepEqual(late.points, h.points.slice(650));
  assert.ok(REPLAY_TAIL >= 365, "the tail holds a year of closes");
});

test("stage B: runs, changes and the one-line summary", () => {
  const p = (day: string, code: VerdictPoint["code"], reading: VerdictPoint["reading"] = code && code > 0 ? "buy" : "none", reason = ""): VerdictPoint => ({ day, code, reading, reason });
  const pts = [p("d1", null, null), p("d2", -6), p("d3", 1), p("d4", 2), p("d5", null, null), p("d6", -1, "sell", "Sell signal"), p("d7", -3, "watch", "watch")];
  assert.deepEqual(runsOf(pts).map((r) => [r.state, r.days]), [["none", 1], ["not", 1], ["buy", 2], ["none", 1], ["sell", 1], ["not", 1]]);
  assert.deepEqual(changesOf(pts), [{ day: "d3", to: "buy", reason: "weak" }, { day: "d6", to: "not", reason: "Sell signal" }]);
  assert.equal(stateOf(pts[5]), "sell");
  assert.equal(historyLine({ points: pts, runs: runsOf(pts), changes: changesOf(pts) }), `${verdictWord("stocks-indicator", true)} on 2 of 5 days read (40%) · 2 changes`);
  assert.equal(historyLine({ points: [p("d1", null, null)], runs: [], changes: [] }), null);
});

test("stage B: ten years of daily closes replay in well under a second", () => {
  const long = mk(2520, (i) => Math.sin(i / 40) * 0.01 + (i % 2 ? -0.004 : 0.0045), "2016-01-01");
  const bench = mk(2520, (i) => (i % 2 ? -0.004 : 0.0045), "2016-01-01");
  // weak9: the 3 s bar is on the replay's own CPU time (this process, user + system), not the wall clock. On a loaded
  // machine the wall clock also counted other processes' turns: 4.2-5.4 s wall at load averages 66-101 (6 of 6 runs
  // failed) against 0.75-0.85 s of the replay's own work. A slower replay still spends more CPU and still fails.
  const t0 = performance.now();
  const c0 = process.cpuUsage();
  const h = verdictHistory(long, "equity", bench);
  const cpu = process.cpuUsage(c0);
  const ms = (cpu.user + cpu.system) / 1000;
  const wall = performance.now() - t0;
  assert.equal(h.points.length, 2520);
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
  console.log(`replay of 2,520 closes: ${Math.round(ms)} ms of CPU (${Math.round(wall)} ms wall), ${h.changes.length} changes`);
});

import { BAND_SLICE, finishedDays } from "./signals/use-verdict-band.ts";
import { compareShortcuts } from "./compare-shortcuts.ts";

test("stage B: the band reads the same finished days as the Signal card (today's moving bar left out)", () => {
  const t = (d: string) => Date.parse(`${d}T14:30:00Z`);
  const bars = [{ t: t("2026-12-10"), c: 10 }, { t: t("2026-12-11"), c: 11 }, { t: t("2026-12-14"), c: 12 }, { t: t("2026-12-14") + 3600_000, c: 0 }];
  assert.deepEqual(finishedDays(bars, "equity", new Date("2026-12-14T18:00:00Z")).map((b) => b.day), ["2026-12-10", "2026-12-11"]);
  // After 22:00 UTC a stock's day is finished; a coin's day runs to midnight UTC.
  assert.deepEqual(finishedDays(bars, "equity", new Date("2026-12-14T22:30:00Z")).map((b) => b.day), ["2026-12-10", "2026-12-11", "2026-12-14"]);
  assert.deepEqual(finishedDays(bars, "crypto", new Date("2026-12-14T22:30:00Z")).map((b) => b.day), ["2026-12-10", "2026-12-11"]);
  assert.ok(BAND_SLICE >= 10 && BAND_SLICE <= 100);
});

test("stage B: the chart draws the band, its marks, a keyboard crosshair and a spoken line", () => {
  const src = source("price-chart.tsx");
  assert.match(src, /useVerdictBand\(!ibars && showVerdict && rows\.length \? bars : null, kind, verdictBench \?\? null/);
  // charts2: the band is drawn by the chart engine's layer from the plot (price-plot.ts), at most 40 change marks.
  assert.match(src, /verdict: !intra && showVerdict \? \{ runs: band\.runs, changes: band\.changes \} : null/);
  const plot = readFileSync(new URL("./price-plot.ts", import.meta.url), "utf8");
  assert.match(plot, /inp\.verdict\.changes\.length <= 40 \? inp\.verdict\.changes : \[\]/);
  // buys6: on a stock the replay is the older rule and says it is no BUY call.
  assert.match(src, /equity \? "Older uptrend rule that day \(not a BUY call\)" : "Verdict that day \(replayed\)"/);
  // Keyboard: the plot takes focus; arrows, Home, End and Escape move or clear the crosshair; a live region speaks it.
  assert.match(src, /tabIndex=\{0\}/);
  for (const k of ["ArrowLeft", "ArrowRight", "Home", "End", "Escape"]) assert.ok(src.includes(`e.key === "${k}"`), k);
  assert.match(src, /aria-live="polite"/);
  assert.match(src, /touch-pan-y/);
  // The honest note: replayed, board rules not replayed, not tested yet.
  // ratings4: the rule's record now comes from rating-evidence.ts (live n, first grade, past record), not "not tested yet".
  assert.match(src, /the Signal card's tested board rules are not replayed\. \{equity \? "A stock's verdict today uses a stricter rule, so a green day here is not a BUY call\."/);
  assert.match(source("desk.tsx"), /verdictBench=\{spyBars\}/);
});

test("stage B: compare-with shortcuts: SPY and the sector fund for a stock, Bitcoin for a coin, never itself", () => {
  assert.deepEqual(compareShortcuts({ id: "AAPL", kind: "equity" }, "XLK", "Technology").map((q) => q.id), ["SPY", "XLK"]);
  assert.deepEqual(compareShortcuts({ id: "SPY", kind: "equity" }, null, null).map((q) => q.id), []);
  assert.deepEqual(compareShortcuts({ id: "XLK", kind: "equity" }, "XLK", "Technology").map((q) => q.id), ["SPY"]);
  assert.deepEqual(compareShortcuts({ id: "ETH-USD", kind: "crypto" }, null, null).map((q) => q.id), ["BTC-USD"]);
  assert.deepEqual(compareShortcuts({ id: "BTC-USD", kind: "crypto" }, null, null), []);
  assert.deepEqual(compareShortcuts({ id: "EURUSD=X", kind: "fx" }, null, null), []);
  assert.match(source("ticker-header.tsx"), /compareShortcuts\(market, isStock \? profile\?\.sectorFund \?\? null : null/);
});

// ------------------------------------------------------------------ stage C: themes checked for contrast

import { contrast, over, themesOf } from "./theme-contrast.ts";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

test("stage C: contrast arithmetic matches WCAG's own examples", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff") * 10) / 10, 21);
  assert.equal(Math.round(contrast("#767676", "#ffffff") * 100) / 100, 4.54);
  assert.equal(over("#ffffff", "#000000", 0.5), "#808080");
});

test("stage C: every text colour reads at 4.5:1 or more on every page and card background, dark and light", () => {
  const themes = themesOf(css);
  const rows: string[] = [];
  for (const [name, t] of Object.entries(themes)) {
    for (const fg of ["fg", "muted", "primary", "up", "down", "warn", "info"]) {
      for (const bg of ["bg", "surface", "surface-2", "surface-3"]) {
        const r = contrast(t[fg], t[bg]);
        if (r < 4.5) rows.push(`${name}: ${fg} on ${bg} ${r.toFixed(2)}`);
      }
    }
    // Filled buttons (the open span, the primary action).
    assert.ok(contrast(t["primary-ink"], t.primary) >= 4.5, `${name}: primary-ink on primary`);
    // The BUY badge: green words on a 10% green tint over a card; NOT A BUY on a sell: red words on the card.
    assert.ok(contrast(t.up, over(t.up, t.surface, 0.1)) >= 4.5, `${name}: BUY badge ${contrast(t.up, over(t.up, t.surface, 0.1)).toFixed(2)}`);
  }
  assert.deepEqual(rows, []);
});

test("stage C: chart colours and the verdict band's BUY and sell fills reach 3:1 (graphics) on the card, dark and light", () => {
  const themes = themesOf(css);
  for (const [name, t] of Object.entries(themes)) {
    const series = Object.keys(t).filter((k) => k.startsWith("series-"));
    assert.ok(series.length >= 10, `${name}: ${series.length} series colours`);
    for (const k of [...series, "up", "down", "fg"]) assert.ok(contrast(t[k], t.surface) >= 3, `${name}: ${k} ${contrast(t[k], t.surface).toFixed(2)}`);
    // The band draws BUY at 85% and a sell at 75% over the plot (price-chart.tsx BAND_OPACITY).
    assert.ok(contrast(over(t.up, t.surface, 0.85), t.surface) >= 3, `${name}: BUY band`);
    assert.ok(contrast(over(t.down, t.surface, 0.75), t.surface) >= 3, `${name}: sell band ${contrast(over(t.down, t.surface, 0.75), t.surface).toFixed(2)}`);
  }
});

// ------------------------------------------------------------------ stage C: the search finds bets

import { GROUP_ORDER, betEntry, rankPalette, type PaletteEntry } from "./palette.ts";
import { BET_QUERY_PARAM, betQueryOf, requestBetSearch, takeBetSearch, withBetQuery } from "./bet-search-request.ts";

test("stage C: a stored question becomes a Bets hit that opens the question list searched for it", () => {
  const e = betEntry({ venue: "kalshi", key: "FED-26DEC", title: "Fed decision in December?", category: "Economics", top: [{ outcome: "Hold", price: 0.874 }], verdict: { call: "NO BET", outcome: "Hold" } });
  assert.equal(e.kind, "bet");
  assert.equal(e.tab, "bets");
  assert.equal(e.view, "questions");
  assert.equal(e.betQuery, "Fed decision in December?");
  assert.equal(e.sub, "Kalshi · Economics · Hold 87%");
  assert.equal(e.tag, "NO BET");
  assert.equal(betEntry({ venue: "polymarket", key: "x", title: "Q", category: "", top: [{ outcome: "Yes", price: 0.4 }], verdict: { call: "BUY YES", outcome: "Yes" } }).tag, "BUY YES · Yes");
  assert.equal(betEntry({ venue: "polymarket", key: "x", title: "Q", category: "", top: [] }).sub, "Polymarket · bet · no price stored");
  assert.ok(GROUP_ORDER.indexOf("bet") > GROUP_ORDER.indexOf("market"));
});

test("stage C: an exact page or market match still leads; bet hits follow in their own group", () => {
  const page: PaletteEntry = { kind: "page", key: "page:nfl", title: "NFL", sub: "Games, lines and the model", tab: "nfl" };
  const bet = betEntry({ venue: "kalshi", key: "NFL-1", title: "Who wins the NFL title?", category: "Sports", top: [{ outcome: "KC", price: 0.2 }] });
  const groups = rankPalette([page, bet], "nfl");
  assert.equal(groups[0].kind, "page");
  assert.deepEqual(groups.map((g) => g.kind), ["page", "bet"]);
});

test("stage C: the bet list's words wait for it, and live in the address as ?bq= on bet pages only", () => {
  requestBetSearch("  fed december  ");
  assert.equal(takeBetSearch(), "fed december");
  assert.equal(takeBetSearch(), null, "taken once");
  assert.equal(BET_QUERY_PARAM, "bq");
  assert.equal(betQueryOf("?tab=bets&v=questions&bq=fed"), "fed");
  assert.equal(betQueryOf("?tab=kalshi&bq=%20"), null);
  assert.equal(betQueryOf("?tab=today&bq=fed"), null);
  assert.equal(withBetQuery("https://x.test/?tab=bets&v=questions", "fed cut"), "/?tab=bets&v=questions&bq=fed+cut");
  assert.equal(withBetQuery("https://x.test/?tab=bets&v=questions&bq=fed", ""), "/?tab=bets&v=questions");
  assert.equal(withBetQuery("https://x.test/?tab=today", "fed"), null);
  const bets = source("bets.tsx");
  assert.match(bets, /const fromAddress = betQueryOf\(window\.location\.search\);/);
  assert.match(bets, /window\.addEventListener\(BET_SEARCH_EVENT, take\);/);
  assert.match(source("desk.tsx"), /if \(e\.betQuery\) requestBetSearch\(e\.betQuery\);/);
  assert.match(source("ui/command-palette.tsx"), /fetchQuestions\(\{ data: \{ q: betWords, sort: "volume" \} \}\)/);
});
