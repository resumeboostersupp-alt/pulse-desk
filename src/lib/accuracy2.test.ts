// accuracy2 (2026-12-21): the after-session prior close of a future across a contract roll (item 2), on the real rows
// of the December roll week as the live check read the Futures list (src/lib/__fixtures__/accuracy2).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { futuresPrior, futuresTradeDate, mergeSessionPrevs, sameContractPriors, sessionPrevOf, SESSION_PREV_FRESH_MS, type SessionPrevs } from "./futures-prior.ts";
import { SAME_CONTRACT as PAIRS } from "./signals/same-contract.ts";
import { heldSessionPrevs, noteSessionPrevs, resetSessionPrevsForTests, sessionPrevSyncDue, syncSessionPrevs, SESSION_PREV_KEY } from "./futures-session-prev.server.ts";

type Side = { price: number; change: number; status: string };
const FIX = JSON.parse(readFileSync(new URL("./__fixtures__/accuracy2/futures-roll-week.json", import.meta.url), "utf8")) as {
  fridayRead: string; sundayPrinted: string; sundayRead: string; rows: Array<{ symbol: string; friday: Side; sunday: Side }>;
};
const FRI_AT = Date.parse(FIX.fridayRead);
const SUN_PRINTED = Date.parse(FIX.sundayPrinted);
const SUN_READ = Date.parse(FIX.sundayRead);
const DAY = 86_400_000;
const bySymbol = new Map(FIX.rows.map((r) => [r.symbol, r]));

/** Friday's reading as the board's kept entry: read on Friday, about nine minutes after the print. */
function keptFromFriday(): SessionPrevs {
  const out: SessionPrevs = {};
  for (const r of FIX.rows) {
    const e = sessionPrevOf({ price: r.friday.price, change: r.friday.change, asOf: FRI_AT }, FRI_AT + 9 * 60_000);
    if (e) out[r.symbol] = e;
  }
  return out;
}

/** Sunday's bars as the board read them: Friday's close at the price, and before it the close the page's change implies. */
function sundayBars(r: { sunday: Side }) {
  const thu = Date.parse("2026-12-17T05:00:00Z");
  return [{ t: thu, c: r.sunday.price / (1 + r.sunday.change) }, { t: thu + DAY, c: r.sunday.price }];
}

test("the fixture is the roll week as read: both days, every Sunday row's session over", () => {
  assert.equal(FIX.rows.length, 65);
  for (const r of FIX.rows) assert.match(r.sunday.status, /Closed · last Dec 18/);
  assert.equal(futuresTradeDate(FRI_AT), "2026-12-18");
  assert.equal(futuresTradeDate(SUN_PRINTED), "2026-12-18");
  assert.ok(futuresTradeDate(SUN_READ) > "2026-12-18", "Sunday's read is after Friday's session");
  // 34 of the 65 Sunday priors are more than 0.3% from the settlement Yahoo gave as Friday's previous close.
  const apart = FIX.rows.filter((r) => Math.abs((r.sunday.price / (1 + r.sunday.change)) / (r.friday.price / (1 + r.friday.change)) - 1) > 0.003).map((r) => r.symbol);
  assert.equal(apart.length, 34);
  for (const s of ["MGC=F", "CL=F", "MCL=F", "QM=F", "ES=F", "MES=F", "NQ=F", "MNQ=F", "SI=F", "SIL=F", "HG=F", "MHG=F"]) assert.ok(apart.includes(s), s);
  assert.ok(!apart.includes("GC=F"), "GC=F's bars did not roll");
});

test("gold: GC=F's -1.52% was right and MGC=F's -0.98% wrong; with Friday's kept close both read -1.52%", () => {
  const gc = bySymbol.get("GC=F")!;
  const mgc = bySymbol.get("MGC=F")!;
  // Friday, both trading: the same previous close (Thursday's settlement of the same contract), within the page's rounding.
  const thuGc = gc.friday.price / (1 + gc.friday.change);
  const thuMgc = mgc.friday.price / (1 + mgc.friday.change);
  assert.ok(Math.abs(thuGc / thuMgc - 1) < 0.0002, `${thuGc} vs ${thuMgc}`);
  // Sunday, the old rule (bars): the two priors differ by 0.55%; MGC=F's is the rolled series' old contract.
  const oldGc = futuresPrior({ bars: sundayBars(gc), price: gc.sunday.price, priceAt: SUN_PRINTED, now: SUN_READ, yahooPrev: null });
  const oldMgc = futuresPrior({ bars: sundayBars(mgc), price: mgc.sunday.price, priceAt: SUN_PRINTED, now: SUN_READ, yahooPrev: null });
  assert.equal(oldGc?.from, "bars");
  assert.ok(Math.abs(oldGc!.prior / thuGc - 1) < 0.0002, "GC=F's bars agree with Friday's own previous close");
  assert.ok(Math.abs(oldMgc!.prior / thuMgc - 1) > 0.005, "MGC=F's bars do not");
  // The new rule: the kept Friday entry comes first, and the two contracts agree.
  const kept = keptFromFriday();
  const newGc = futuresPrior({ bars: sundayBars(gc), price: gc.sunday.price, priceAt: SUN_PRINTED, now: SUN_READ, yahooPrev: null, kept: kept["GC=F"] });
  const newMgc = futuresPrior({ bars: sundayBars(mgc), price: mgc.sunday.price, priceAt: SUN_PRINTED, now: SUN_READ, yahooPrev: null, kept: kept["MGC=F"] });
  assert.equal(newGc?.from, "kept");
  assert.equal(newMgc?.from, "kept");
  const pct = (x: number) => Math.round(x * 10000) / 100;
  assert.equal(pct(gc.sunday.price / newGc!.prior - 1), -1.52);
  assert.equal(pct(mgc.sunday.price / newMgc!.prior - 1), -1.52);
});

test("every pair on one underlying agrees after the session once the kept close is read (ES/MES, NQ/MNQ, CL/MCL/QM, GC/MGC, SI/SIL, HG/MHG, ...)", () => {
  const kept = keptFromFriday();
  const change = (s: string) => {
    const r = bySymbol.get(s)!;
    const got = futuresPrior({ bars: sundayBars(r), price: r.sunday.price, priceAt: SUN_PRINTED, now: SUN_READ, yahooPrev: null, kept: kept[s] });
    assert.equal(got?.from, "kept", s);
    return r.sunday.price / got!.prior - 1;
  };
  let pairs = 0;
  for (const [small, full] of Object.entries(PAIRS)) {
    if (!bySymbol.has(small) || !bySymbol.has(full)) continue;
    const a = bySymbol.get(small)!.sunday.price;
    const b = bySymbol.get(full)!.sunday.price;
    if (Math.abs(a / b - 1) > 0.005) continue; // another month (none in this fixture)
    pairs++;
    // Within 0.1 point: the page rounds each change and price, and QM=F's last print was 4:56 PM.
    assert.ok(Math.abs(change(small) - change(full)) < 0.001, `${small} ${change(small)} vs ${full} ${change(full)}`);
  }
  assert.ok(pairs >= 12, `pairs checked: ${pairs}`);
  // Crude: -0.27% (the day's move against Thursday's settlement), not the -1.01% the old contract's bar gave, and the
  // micro no longer copies the full-size contract's wrong prior (tabs13's rule only fills a contract with no prior).
  assert.equal(Math.round(change("CL=F") * 10000) / 100, -0.27);
  assert.equal(Math.round(change("MCL=F") * 10000) / 100, -0.27);
  assert.equal(sameContractPriors(new Map([["CL=F", 80.9], ["MCL=F", 80.9]]), new Set(["CL=F", "MCL=F"]), new Map([["CL=F", 80.69], ["MCL=F", 80.69]]), PAIRS).size, 0);
  // The S&P future: +1.53% on the day, not +2.44% (the September-to-March roll's gap in the bars).
  assert.equal(Math.round(change("ES=F") * 10000) / 100, 1.53);
});

test("a kept close is only taken while its session trades, from a fresh print, and only for that session", () => {
  const q = { price: 100, change: 0.01, asOf: FRI_AT };
  assert.ok(sessionPrevOf(q, FRI_AT + 5 * 60_000));
  assert.equal(sessionPrevOf(q, FRI_AT + SESSION_PREV_FRESH_MS + 1), null, "a stale print (halt, or a softs session closed at 1:30 p.m.)");
  assert.equal(sessionPrevOf(q, SUN_READ), null, "the session is over: Yahoo's previous close is its own last trade");
  assert.equal(sessionPrevOf({ ...q, change: -1 }, FRI_AT), null);
  assert.equal(sessionPrevOf({ ...q, asOf: undefined }, FRI_AT), null);
  const e = sessionPrevOf(q, FRI_AT)!;
  assert.ok(Math.abs(e.prev - 100 / 1.01) < 1e-9);
  // A kept entry of another session is not used: the bars (then Yahoo) stand as before.
  const bars = [{ t: Date.parse("2026-12-17T05:00:00Z"), c: 99 }, { t: Date.parse("2026-12-18T05:00:00Z"), c: 100 }];
  assert.equal(futuresPrior({ bars, price: 100, priceAt: SUN_PRINTED, now: SUN_READ, yahooPrev: 100, kept: { ...e, session: "2026-12-17" } })?.from, "bars");
  // While the session still trades the kept entry is not needed: Yahoo's own previous close is the settlement.
  assert.equal(futuresPrior({ bars, price: 100, priceAt: FRI_AT, now: FRI_AT + 60_000, yahooPrev: 99.5, kept: e })?.from, "yahoo");
});

test("merging: the later session wins, within a session the latest read (audit29), entries over six days old dropped", () => {
  const now = SUN_READ;
  const a: SessionPrevs = { "GC=F": { session: "2026-12-18", prev: 3700, at: FRI_AT - 3_600_000 }, "OLD=F": { session: "2026-12-10", prev: 1, at: FRI_AT - 8 * DAY } };
  const b: SessionPrevs = { "GC=F": { session: "2026-12-18", prev: 3734.7, at: FRI_AT }, "CL=F": { session: "2026-12-17", prev: 81.5, at: FRI_AT - DAY } };
  const c: SessionPrevs = { "CL=F": { session: "2026-12-18", prev: 80.907, at: FRI_AT } };
  const m = mergeSessionPrevs(mergeSessionPrevs(a, b, now), c, now);
  assert.equal(m["GC=F"].prev, 3734.7);
  assert.equal(m["CL=F"].prev, 80.907);
  assert.equal(m["OLD=F"], undefined);
  assert.deepEqual(mergeSessionPrevs(b, a, now)["GC=F"].prev, 3734.7, "order does not matter");
});

test("the store: memory always; kv only inside the database window, at most every ten minutes, never with db off", async () => {
  resetSessionPrevsForTests();
  const inWindow = Date.parse("2026-12-18T18:33:00Z");
  const outWindow = Date.parse("2026-12-18T18:45:00Z");
  assert.equal(sessionPrevSyncDue(inWindow, null), true);
  assert.equal(sessionPrevSyncDue(outWindow, null), false);
  assert.equal(sessionPrevSyncDue(inWindow, inWindow - 5 * 60_000), false);
  assert.equal(sessionPrevSyncDue(inWindow, inWindow - 11 * 60_000), true);
  noteSessionPrevs([["GC=F", { session: "2026-12-18", prev: 3734.7, at: inWindow }], ["X=F", null]], inWindow);
  assert.deepEqual(Object.keys(heldSessionPrevs()), ["GC=F"]);
  const calls: string[] = [];
  let stored: unknown = { at: 1, rows: { "CL=F": { session: "2026-12-18", prev: 80.907, at: inWindow - 60_000 } } };
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    calls.push(text.trim().split(/\s+/)[0]);
    if (/^\s*select/.test(text)) return [{ value: stored }];
    assert.equal(values[0], SESSION_PREV_KEY);
    stored = JSON.parse(String(values[1]));
    return [];
  }) as never;
  await syncSessionPrevs(outWindow, { db: true, sqlOf: async () => sql });
  await syncSessionPrevs(inWindow, { db: false, sqlOf: async () => sql });
  assert.deepEqual(calls, [], "outside the window, or with db off, the database is not touched");
  await syncSessionPrevs(inWindow, { db: true, sqlOf: async () => sql });
  assert.deepEqual(calls, ["select", "insert"]);
  assert.deepEqual(Object.keys(heldSessionPrevs()).sort(), ["CL=F", "GC=F"], "the other instance's entry is merged in");
  assert.deepEqual(Object.keys((stored as { rows: SessionPrevs }).rows).sort(), ["CL=F", "GC=F"]);
  await syncSessionPrevs(inWindow + 60_000, { db: true, sqlOf: async () => sql });
  assert.equal(calls.length, 2, "not again within ten minutes");
  resetSessionPrevsForTests();
});

test("the board reads the kept close after the session and keeps the market-hours refresh off the database", () => {
  const src = readFileSync(new URL("./market.functions.ts", import.meta.url), "utf8");
  assert.match(src, /kept: kept\[item\.yahoo\] \?\? null/);
  assert.match(src, /if \(got && got\.from !== "yahoo"\) out\.set/);
  assert.match(src, /void store\.syncSessionPrevs\(now, \{ db \}\)/, "not awaited: no answer waits on the database");
  assert.match(src, /: WIDE_BOARD_ITEMS, \{ db: opts\.store !== false, origin: opts\.origin \}\)/, "store: false (the market-hours refresh) leaves the database alone");
  const com = readFileSync(new URL("./outside/commodities.ts", import.meta.url), "utf8");
  assert.match(com, /kept: kept\?\.\[c\.yahoo\] \?\? null/);
});

test("item 5: the live check's settle rule leaves out the table's stream split, which says how rows are connected, not what they show", async () => {
  const { CONNECTION_LINE, settleSize } = await import("../../scripts/smoke-lib.mjs");
  const { tableSplitText } = await import("./stream-hub.ts");
  const ids = Array.from({ length: 134 }, (_, i) => `F${i}`);
  const partial = tableSplitText(ids, new Set(ids.slice(0, 85)));
  const all = tableSplitText(ids, new Set(ids));
  assert.match(partial, /^85 of the 134 rows here ride the live stream; 49 are priced by the 15-second poll/);
  assert.equal(all, "All 134 rows here ride the live stream.");
  assert.match(partial, CONNECTION_LINE);
  assert.match(all, CONNECTION_LINE);
  // As read on futures/all@phone at 5.2 s (live check 50696760744): only the sentence changed. Same size before and after.
  const page = (note: string, price: string) => `Futures prices\n\nGC=F Gold futures\t${price}\t+0.41%\n\n${note}\n\nSignals firing on this page (6)`;
  assert.equal(settleSize(page(partial, "3,692.90"), 900, 1), settleSize(page(all, "3,692.90"), 900, 1));
  assert.equal(settleSize(page("", "3,692.90"), 899, 0), settleSize(page(all, "3,692.90"), 900, 1), "the sentence appearing does not count either");
  // A figure that changes still counts, and so does any other line.
  assert.notEqual(settleSize(page(all, "3,692.90"), 900, 1), settleSize(page(all, "3,693.10 x"), 900, 1));
  assert.doesNotMatch("85 of the 134 rows rose today", CONNECTION_LINE);
  assert.doesNotMatch("Gold futures: All 134 rows here ride the live stream.", CONNECTION_LINE, "only a line of its own");
  const smoke = readFileSync(new URL("../../scripts/smoke.mjs", import.meta.url), "utf8");
  assert.equal((smoke.match(/page\.evaluate\(PROBE, CONNECTION_LINE\.source\)/g) ?? []).length, 2);
  // tabs31: the probe also ignores ticking "N s ago" digits (smoke-lib TICK_AGE); polish1: and Live's live-price count (LIVE_COUNT).
  assert.match(smoke, /size: kept\.join\("\\n"\)\.replace\(\/\\b\\d\{1,2\} s ago\\b\/g, "# s ago"\)(?:\.replace\(.+?, "#"\))?\.length \+ document\.querySelectorAll\("main \*"\)\.length - connectionEls/);
});

test("item 6: Best bets draws its top ten ranked rows until opened, the order and the ranks unchanged", async () => {
  const { BEST_SHOWN_FIRST, BEST_BETS_RULE, shownBestRows } = await import("./best-bets.ts");
  assert.equal(BEST_SHOWN_FIRST, 10);
  assert.equal(BEST_BETS_RULE.top, 40, "the list itself still holds forty rows");
  const rows = Array.from({ length: 40 }, (_, i) => ({ rank: i + 1 }));
  assert.deepEqual(shownBestRows(rows, false).map((r) => r.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(shownBestRows(rows, true).length, 40);
  assert.equal(shownBestRows(rows.slice(0, 6), false).length, 6);
  const tsx = readFileSync(new URL("../components/best-bets.tsx", import.meta.url), "utf8");
  assert.match(tsx, /groupByEvent\(shownBestRows\(part\.rows, all\)\)/);
  assert.match(tsx, /Show all \$\{part\.rows\.length\} rows/);
});

test("item 1: NFL closing-line value on made-up rows: the lean, the sign of the move, the join, the placebo", async () => {
  const { CLV_RULE, clvLine, clvPlacebo, clvSummary } = await import("./nfl-clv.ts");
  // Four games of one week: two leaned home (the line moved home in one, away in the other), one leaned away (the line
  // moved away: toward), one inside the lean band (not leaned), one with no closing line yet.
  const rows = [
    { id: "a", season: 2026, week: 14, market: 0.6, figure: 0.63 },
    { id: "b", season: 2026, week: 14, market: 0.5, figure: 0.52 },
    { id: "c", season: 2026, week: 14, market: 0.4, figure: 0.37 },
    { id: "d", season: 2026, week: 14, market: 0.55, figure: 0.555 },
    { id: "e", season: 2026, week: 15, market: 0.5, figure: 0.6 },
    { id: "f", season: 2026, week: 15, market: null, figure: 0.6 },
  ];
  const results = [{ id: "a", close: 0.62 }, { id: "b", close: 0.49 }, { id: "c", close: 0.38 }, { id: "d", close: 0.6 }, { id: "f", close: 0.5 }];
  const s = clvSummary("anchored", rows, results);
  assert.equal(s.joined, 4, "e has no closing line, f no written market");
  assert.equal(s.waiting, 1);
  assert.equal(s.leaned, 3);
  assert.equal(s.toward, 2);
  assert.equal(s.against, 1);
  assert.equal(s.unmoved, 0);
  assert.ok(Math.abs(s.mean! - (0.02 - 0.01 + 0.02) / 3) < 1e-12, String(s.mean));
  assert.equal(s.weeks, 1);
  assert.ok(Math.abs(s.meanMove! - (0.02 + 0.01 + 0.02 + 0.05) / 4) < 1e-12);
  assert.match(clvLine(s), /described, not tested yet; judged 2028-01-10/);
  assert.match(clvLine(s), /in 3 of 4 games; the line then moved its way in 2, against it in 1, not at all in 0, mean \+1\.00 points/);
  assert.match(clvLine(null), /not read/);
  assert.match(clvLine(clvSummary("model", rows, [])), /no game with a closing line yet/);
  // Exactly a point off the market leans (the registered band is inclusive).
  assert.equal(clvSummary("model", [{ id: "x", season: 2026, week: 14, market: 0.5, figure: 0.51 }], [{ id: "x", close: 0.5 }]).leaned, 1);
  assert.equal(CLV_RULE.t, 2.24);
  // Placebo: deterministic, and a share between 0 and 1.
  const p = clvPlacebo(rows, results, 50);
  assert.ok(p >= 0 && p <= 1);
  assert.equal(clvPlacebo(rows, results, 50), p);
});

test("item 1: the closing line is the games file's moneylines after the game, carried on the core's results", async () => {
  const src = readFileSync(new URL("./nfl-data.ts", import.meta.url), "utf8");
  assert.match(src, /homeScore: g\.homeScore!, awayScore: g\.awayScore!, close: marketChance\(g\.homeMl, g\.awayMl\)/);
  const server = readFileSync(new URL("./nfl-data.server.ts", import.meta.url), "utf8");
  assert.match(server, /clvSummary\("model", Object\.values\(store\.rows\)\.map\(\(r\) => \(\{ id: r\.id, season: r\.season, week: r\.week, market: r\.market\.home, figure: r\.model\.home \}\)\)/);
  assert.match(server, /clvSummary\("anchored", Object\.values\(store\.rows\)\.map\(\(r\) => \(\{ id: r\.id, season: r\.season, week: r\.week, market: r\.market, figure: r\.anchored \}\)\)/);
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> };
  const { CLV_ID } = await import("./nfl-clv.ts");
  assert.ok(reg.entries.some((e) => e.id === CLV_ID), "registered before the join");
});
