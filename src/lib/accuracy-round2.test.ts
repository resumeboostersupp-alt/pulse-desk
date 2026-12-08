// Accuracy audit, round 2 (2026-12-07): one case per display or formula defect found, each failing before its fix.
//   node --experimental-strip-types --test src/lib/accuracy-round2.test.ts
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { fundingIntervalHours, fundingPer8h, fundingPerYear, oiChange, oiReference } from "./coin-flow.ts";
import { coinPaneRows } from "./coin-chart.ts";
import { parseKrakenOi, parseOkxOptionRatio } from "./outside/crypto-sweep.ts";
import { monthlyReturns, shownChange, wholeShares } from "./desk-figures.ts";
import { groupPolitics } from "./politics-groups.ts";
import { buyWindow } from "./buy-window.ts";
import { driverStrip } from "./coin-drivers.ts";

const H = 3_600_000;
const D = 24 * H;
const src = (rel: string) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

test("Under $10 flag table: no hook is called after the early return (rules-of-hooks)", async () => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: { plugins: { "react-hooks": (await import("eslint-plugin-react-hooks")).default }, rules: { "react-hooks/rules-of-hooks": "error" }, languageOptions: { parser: (await import("typescript-eslint")).parser, parserOptions: { ecmaFeatures: { jsx: true } } } } });
  const file = fileURLToPath(new URL("../components/cheap-stocks.tsx", import.meta.url));
  const [r] = await eslint.lintText(readFileSync(file, "utf8"), { filePath: file });
  assert.deepEqual(r.messages.filter((m) => m.ruleId === "react-hooks/rules-of-hooks").map((m) => `${m.line}: ${m.message.slice(0, 40)}`), []);
});

test("OKX funding: the interval is read from the records' own times, and annualised from it", () => {
  const t0 = Date.parse("2026-12-01T00:00:00Z");
  const every4 = Array.from({ length: 12 }, (_, k) => ({ t: t0 + k * 4 * H, rate: 0.0001 }));
  const every8 = Array.from({ length: 12 }, (_, k) => ({ t: t0 + k * 8 * H, rate: 0.0001 }));
  assert.equal(fundingIntervalHours(every4), 4);
  assert.equal(fundingIntervalHours(every8), 8);
  assert.equal(fundingIntervalHours([every8[0], every8[1], every8[3], every8[4], every8[5]]), 8, "one missing record does not change the interval");
  assert.equal(fundingIntervalHours(every8.slice(0, 1)), null);
  assert.ok(Math.abs(fundingPer8h(0.0001, 4) - 0.0002) < 1e-15, "0.01% every 4 hours is 0.02% per 8 hours");
  assert.ok(Math.abs(fundingPerYear(0.0001, 8) - 0.1095) < 1e-12, "0.01% per 8 h is 10.95% a year, simple");
  assert.ok(Math.abs(fundingPerYear(0.0001, 4) - 0.219) < 1e-12);
  // The chart's funding pane is per 8 hours: a 4-hour perpetual's day reads twice its per-record rate.
  const rows = coinPaneRows({ history: { data: { days: [], oi: [], funding: every4 } }, etf: null });
  assert.ok(Math.abs(rows.get("2026-12-01")!.funding! - 0.0002) < 1e-15, "was 0.0001: the 4-hour rate read as an 8-hour one");
  const desk = src("components/coin-desk.tsx");
  assert.ok(!desk.includes("note={`per 8 h"), "the coin page no longer says every OKX perpetual funds every 8 hours");
});

test("OI change over 7 days is dated: a missing day does not stretch it to 8", () => {
  const t0 = Date.parse("2026-11-01T16:00:00Z");
  // Daily rows with 2026-11-07 missing: counting 7 rows back from the newest lands 8 days back.
  const rows = Array.from({ length: 12 }, (_, k) => ({ t: t0 + k * D, oiUsd: 100 + k })).filter((_, k) => k !== 6);
  const newest = rows[rows.length - 1];
  assert.equal(oiReference(rows, 7)!.t, newest.t - 7 * D);
  assert.ok(Math.abs(oiChange(rows, 7)! - (111 / 104 - 1)) < 1e-12, "was 111/103 - 1, an 8-day change");
  assert.equal(oiChange(rows, 30), null, "no row near 30 days back: nothing shown, not the oldest row");
  assert.equal(oiChange(rows.filter((r) => r.t !== newest.t - 7 * D), 7), null, "the 7-day row itself missing: no stand-in");
  assert.ok(src("lib/crypto-drivers.server.ts").includes("oiChange7d: hist ? oiChange(hist.oi, 7) : null"), "the drivers card counted 8 rows back");
});

test("Kraken open interest: '30 days' is the bar nearest 30 days back, with its date; the range covers 30 days", () => {
  const t0 = Date.parse("2026-11-06T00:00:00Z") / 1000;
  const ts = Array.from({ length: 32 }, (_, k) => t0 + k * 86400); // 31 days back to today, as the reader asks
  const data = ts.map((_, k) => [0, 0, 0, k === 0 ? 1 : 100 + k]);
  const k = parseKrakenOi({ result: { timestamp: ts, data } }, "BTC")!;
  assert.equal(k.latest.date, "2026-12-07");
  assert.equal(k.from30d, "2026-11-07", "the oldest bar is 31 days back");
  assert.equal(k.change30d, Math.round((131 / 101 - 1) * 1000) / 10, "was measured from the 31-day-old bar");
  assert.equal(k.from7d, "2026-11-30");
  assert.equal(k.low30d, 101, "the 31-day-old bar is outside the month's range");
  // OKX put/call: "a month earlier" is the row nearest 30 days back, never the oldest row standing in.
  const day0 = Date.parse("2026-12-07T00:00:00Z");
  const rows = Array.from({ length: 20 }, (_, i) => [String(day0 - i * D), String(1 + i / 100), "1"]);
  const o = parseOkxOptionRatio({ code: "0", data: rows }, "BTC")!;
  assert.equal(o.oiRatio30d, null, "20 days of rows: no month-earlier figure (was the 19-day-old row)");
  const rows2 = Array.from({ length: 40 }, (_, i) => [String(day0 - i * D), String(1 + i / 100), "1"]).filter((_, i) => i !== 3);
  const o2 = parseOkxOptionRatio({ code: "0", data: rows2 }, "BTC")!;
  assert.equal(o2.oiRatio30d, 1.3, "row 30 counted with a missing day is 31 days back");
  assert.equal(o2.date30d, "2026-11-07");
  assert.equal(o2.oiRatio7d, Math.round(((1 + 1.01 + 1.02 + 1.04 + 1.05 + 1.06) / 6) * 1000) / 1000, "the week is 7 calendar days, not 7 rows");
});

test("Treasury auctions: bidder shares shown as whole percents add to 100, or show the rest as other", () => {
  // 33.4 + 33.3 + 33.3 rounded one by one is 99%.
  assert.deepEqual(wholeShares([33.4, 33.3, 33.3]), { shown: [34, 33, 33], other: null });
  assert.deepEqual(wholeShares([62.5, 17.5, 20]), { shown: [63, 17, 20], other: null });
  const part = wholeShares([60.4, null, 20.3])!;
  assert.deepEqual(part.shown, [61, null, 20]);
  assert.equal(part.other, 19);
  assert.equal(wholeShares([null, null, null]), null);
});

test("weekly oil stocks: the change is the change between the levels as shown", () => {
  // 421,512 and 420,358 thousand barrels show as 421.5 and 420.4: the change reads +1.1, not +1.2.
  assert.equal(shownChange(421.512, 420.358, 1), "+1.1");
  assert.equal(shownChange(420.358, 421.512, 1), "−1.1");
  assert.equal(shownChange(1, 1, 1), "0.0");
  assert.equal(shownChange(null, 1), null);
  assert.ok(src("components/macro-extra.tsx").includes("shownChange(line.latest.value / 1000, line.prior.value / 1000, 1)"));
});

test("Explosive tab: a median is never called the average stock's", () => {
  for (const f of ["components/exploder-forward.tsx", "components/exploder-study.tsx"]) assert.ok(!/average stock/.test(src(f)), f);
});

test("$1K challenge months: the running month follows the New York date, not UTC", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T02:00:00Z") }); // 9 p.m. on Nov 30 in New York
  try {
    const m = monthlyReturns([{ day: "2026-10-30", value: 1000, bench: 1000 }, { day: "2026-11-30", value: 1010, bench: 1000 }] as never);
    assert.equal(m.find((x) => x.month === "2026-11")!.running, true, "November is still running in New York");
  } finally {
    mock.timers.reset();
  }
});

test("coin drivers: percentile places read as ordinals (91st, 2nd), never 91th", () => {
  const s = driverStrip({ drivers: { spot: 0.912, liquidity: 0.02 } as never, fng: null, net30: null, voltrend: null, dxy30: null, fund7: null, combo: null, comboKnown: null });
  assert.match(s.find((x) => x.id === "spot")!.title, /91st percentile/);
  assert.match(s.find((x) => x.id === "liquidity")!.title, /2nd percentile/);
});

test("politics venue gap: the gap between the two chances as shown", () => {
  const field = { venue: "Kalshi" as const, id: "K1", title: "Who wins the race", volume: 1, closes: null, outcomes: [{ name: "A", p: 0.445 }] };
  const g = groupPolitics([field], [{ kalshi: { id: "K1" }, poly: { id: "p" }, shared: [{ name: "A", kalshi: 0.445, poly: 0.434, gap: 0.011 }] }]);
  assert.equal(g[0].fields[0].gap!.pts, 2, "45% against 43% read 1 pt");
  assert.ok(src("components/desk.tsx").includes("{shownGapPts(row.kalshi, row.poly)} pts"));
});

test("strongest tenth: the list is ranked on the month's last session, not a weekend day", () => {
  const w = buyWindow("2026-05", new Date("2026-06-10T15:00:00Z"))!;
  assert.equal(w.formed, "2026-05-31");
  assert.equal(w.formedClose, "2026-05-29", "May 31 2026 is a Sunday");
  assert.ok(src("components/desk.tsx").includes("ranked on the {window.formedClose} close"));
});

test("display labels: zones on clock times, sessions not days, daily prices not contracts, signs on picks", () => {
  const desk = src("components/desk.tsx");
  assert.ok(!desk.includes("Over the last ${city.sample} days"), "weather sample counts days with a full record out of 21");
  assert.ok(!desk.includes("Past 60 days' swing"), "the swing is 60 trading sessions");
  assert.ok(!desk.includes('"contract was" : "contracts were"'), "the crowd table counts daily prices");
  assert.ok(!desk.includes("It gave up ${pc(yard.all.yearly - calm.all.yearly)} a year"), "gap from the rounded figures, in points, by sign");
  assert.ok(!/toLocaleString\(undefined, \{ weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" \}\)/.test(desk + src("components/nfl-desk.tsx")), "kickoff and close times name their zone");
  assert.match(src("components/feed-panel.tsx"), /minute: "2-digit", timeZoneName: "short"/);
  const picks = src("components/picks.tsx");
  // 2026-12-08: the columns use the shared signed percent (format.ts fmtSignedPct: + and −, no sign on a figure that
  // rounds to zero; display-signs.test.ts checks its output).
  assert.ok(picks.includes('fmtSignedPct(x, digits, "not known")'), "ahead/behind columns carry + as well as −");
  assert.ok(!picks.includes("it trailed the average stock by ${signedPct("), "no 'trailed by −0.40%'");
  const ch = src("components/challenge.tsx");
  assert.ok(!ch.includes("point.value), CHALLENGE_START)"), "the high is a marked value, not the $1,000 start");
  assert.ok(!ch.includes('{signed(gap, 2)}</span> {gap >= 0 ? "ahead of" : "behind"}'), "no '−2.00% behind'");
  const bs = src("components/bets-strategy.tsx");
  assert.ok(!bs.includes('in 100 against "{r.edge.side}"') && !bs.includes(">Traded today<"));
});
