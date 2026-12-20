// The Explosive board's pure parts: listing parser, bands, stored volumes, shortlist, ingredients, asset reads and the
// forward test's arithmetic. No network, no database.
//
//   node --experimental-strip-types --test src/lib/explosive-board.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOARD,
  addVolumes,
  bandOf,
  boardRow,
  boardTally,
  buildAssets,
  gasStorageRead,
  calendarSymbols,
  earningsDays,
  earningsWhen,
  eligible,
  fnv1a,
  inPanel,
  judgeSeries,
  keepRows,
  labelsAfter,
  parseListing,
  preScore,
  sessionObs,
  shortlist,
  sortRows,
  storedRelVol,
  tiltWords,
  universeOf,
  type BoardDay,
  type DayOutcome,
  type PreRead,
  type RowInput,
} from "./explosive-board.ts";

test("price bands: under $1 is not eligible; $10 and $50 open the next band", () => {
  assert.equal(bandOf(0.99), null);
  assert.equal(bandOf(1), "under10");
  assert.equal(bandOf(9.99), "under10");
  assert.equal(bandOf(10), "10to50");
  assert.equal(bandOf(49.99), "10to50");
  assert.equal(bandOf(50), "50plus");
  assert.equal(eligible({ price: 2, vol: 600_000 }), true, "$1.2M traded");
  assert.equal(eligible({ price: 2, vol: 400_000 }), false, "$800k traded");
  assert.equal(eligible({ price: 0.5, vol: 1e9 }), false);
});

test("the listing feed: dollars, percent, class shares, junk symbols, too few rows", () => {
  const rows = [
    { symbol: "AAA", name: "Alpha Inc. Common Stock", lastsale: "$1,234.50", netchange: "-1.2", pctchange: "-1.207%", volume: "1597564", marketCap: "51226472772.00", sector: "Technology", industry: "Software" },
    { symbol: "BRK/B", name: "Berkshire", lastsale: "$574.63", pctchange: "-0.231%", volume: "3564999", marketCap: "1267812703118.00", sector: "", industry: "" },
    { symbol: "ABC^A", lastsale: "$20", pctchange: "1%", volume: "1" },
    { symbol: "ZZZ", lastsale: "", pctchange: "", volume: "" },
  ];
  const m = parseListing({ data: { rows } }, 2)!;
  assert.equal(m.size, 2);
  assert.equal(m.get("AAA")!.price, 1234.5);
  assert.ok(Math.abs((m.get("AAA")!.chg as number) + 0.01207) < 1e-12);
  assert.equal(m.get("BRK-B")!.vol, 3564999);
  assert.equal(parseListing({ data: { rows } }), null, "a short answer is not a whole listing");
  assert.equal(parseListing("<html>"), null);
});

test("the earnings window: the session before D, D, and five sessions after (holidays skipped)", () => {
  assert.deepEqual(earningsDays("2026-12-23"), ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]);
  assert.equal(earningsWhen("2026-12-28", "2026-12-23"), "ahead");
  assert.equal(earningsWhen("2026-12-22", "2026-12-23"), "just reported");
  assert.equal(earningsWhen("2027-01-04", "2026-12-23"), null);
  assert.deepEqual(calendarSymbols({ data: { rows: [{ symbol: "BRK.B" }, { symbol: "aapl" }] } }), ["BRK-B", "AAPL"]);
  assert.deepEqual(calendarSymbols({ data: { rows: null } }), []);
  assert.equal(calendarSymbols({}), null);
});

test("the universe merges both lists once, the $100M list first", () => {
  const u = universeOf([[{ s: "AAA", n: "A", sec: "x", ind: "y", cap: 200 }], [{ s: "AAA", n: "A big", sec: "x", ind: "y", cap: 2000 }, { s: "BRK.B", n: "B", sec: "", ind: "", cap: 9 }]]);
  assert.deepEqual([...u.keys()], ["AAA", "BRK-B"]);
  assert.equal(u.get("AAA")!.n, "A");
});

test("stored volumes: relative volume needs 10 earlier sessions; 25 are kept", () => {
  let st = addVolumes(null, "d00", new Map([["A", 100]]));
  for (let i = 1; i <= 10; i++) st = addVolumes(st, `d${String(i).padStart(2, "0")}`, new Map([["A", i === 10 ? 300 : 100]]));
  assert.equal(storedRelVol(st, "A", "d10"), 3);
  assert.equal(storedRelVol(st, "A", "d09"), null, "only 9 earlier sessions");
  assert.equal(addVolumes(st, "d10", new Map([["A", 5]])), st, "a session already stored is not added twice");
  for (let i = 11; i < 40; i++) st = addVolumes(st, `d${i}`, new Map([["A", 1]]));
  assert.equal(st.days.length, BOARD.volKeep);
  assert.equal(st.v.A.length, BOARD.volKeep);
});

const pre = (s: string, band: PreRead["band"], over: Partial<PreRead> = {}): PreRead => ({ s, band, price: band === "under10" ? 5 : band === "10to50" ? 20 : 80, chg: 0, dollarVol: 1e7, dtc: null, regSho: false, earnings: null, callsTopFifth: false, storedRvol: null, ...over });

test("the shortlist takes the highest pre-scores in each band and interleaves the bands", () => {
  const reads = [pre("A1", "under10", { dtc: 6, regSho: true }), pre("A2", "under10"), pre("B1", "10to50", { earnings: "ahead" }), pre("B2", "10to50", { dollarVol: 5e8 }), pre("C1", "50plus", { callsTopFifth: true })];
  assert.equal(preScore(reads[0]), 2);
  assert.deepEqual(shortlist(reads, 2), ["A1", "B1", "C1", "A2", "B2"]);
  assert.deepEqual(shortlist(reads, 1), ["A1", "B1", "C1"]);
});

const listingRow = { s: "AAA", price: 12, chg: 0.06, vol: 1e6, cap: 5e8, sec: "Tech", ind: "Soft", name: "" };
const input = (over: Partial<RowInput> = {}): RowInput => ({ s: "AAA", name: "Alpha", sec: "Tech", ind: "Soft", listing: listingRow, band: "10to50", day: "2026-12-07", bar: null, storedRvol: null, dtc: null, siDate: null, siChange: null, regSho: null, earningsDate: null, options: null, media: null, health: null, ...over });

test("ingredients without a chart: days to cover, Reg SHO, earnings, stored volume, calls-heavy", () => {
  const r = boardRow(input({ dtc: 7.2, regSho: true, earningsDate: "2026-12-09", storedRvol: 2.5, options: { label: "calls-heavy", pct: 0.9, share: 0.8, calls: 900, puts: 100, topFifth: true, day: "2026-12-07" } }));
  assert.deepEqual(r.ingredients.map((i) => i.part), ["fuel", "confirmation", "fuel", "spark", "confirmation"]);
  assert.equal(r.parts, 3);
  assert.equal(r.lined, false, "the arm needs the chart read");
  assert.deepEqual(r.tested, ["callsTopFifth"]);
  assert.equal(r.rvolBasis, "stored");
  assert.equal(r.price, 12);
});

test("a charted row uses the chart's close, gap and 50-session volume; lined up only with all three parts", () => {
  const bar = { day: "2026-12-07", close: 13, chg: 0.08, gap: 0.05, rvol: 3.1, high252: 13, fromHigh: 0, ret20: 0.2, adv20: 2e7, ex1d: true, bars: 300, radar: null };
  const r = boardRow(input({ bar, dtc: 6 }));
  assert.equal(r.price, 13);
  assert.equal(r.rvolBasis, "50d");
  assert.deepEqual(new Set(r.ingredients.map((i) => i.part)), new Set(["fuel", "spark", "confirmation"]));
  assert.equal(r.lined, true);
  const none = boardRow(input({ bar: { ...bar, gap: 0, rvol: 1, high252: 30 } }));
  assert.equal(none.parts, 0);
  assert.equal(none.lined, false);
});

test("sorting and keeping rows", () => {
  const a = boardRow(input({ s: "A", dtc: 6, regSho: true }));
  const b = boardRow(input({ s: "B", dtc: 6, earningsDate: "2026-12-08", options: { label: "calls-heavy", pct: 0.95, share: 0.9, calls: 9, puts: 1, topFifth: true, day: "x" } }));
  const c = boardRow(input({ s: "C" }));
  assert.deepEqual(sortRows([a, b, c], "lined").map((r) => r.s), ["B", "A", "C"]);
  assert.deepEqual(sortRows([a, b, c], "tested").map((r) => r.s), ["B", "A", "C"]);
  assert.deepEqual(keepRows([a, b, c]).map((r) => r.s), ["B"], "uncharted rows need two parts");
});

test("asset reads: positioning at the top of the year's range adds, at the bottom subtracts; exact numbers and dates", () => {
  const assets = buildAssets({
    mm: { at: "2026-12-05T00:00:00Z", data: { date: "2026-12-01", rows: [{ code: "088691", date: "2026-12-01", net: 150000, netShare: 0.3, change: 5000, inRange: 0.9, weeks: 52, producerNet: -200000 }, { code: "067651", date: "2026-12-01", net: 10000, netShare: 0.01, change: -3000, inRange: 0.1, weeks: 52, producerNet: null }] } },
    krakenOi: { at: "2026-12-06T00:00:00Z", data: [{ coin: "BTC", latest: { date: "2026-12-05", close: 4000 }, change7d: 12.5, change30d: 20 }] },
    etf: { at: "2026-12-06T00:00:00Z", data: { updatedThrough: "2026-12-04", sum5: 5e8, sum20: 1e9 } },
    stables: { at: "2026-12-06T00:00:00Z", data: { total: 2.5e11, change7d: 0.4, change30d: 1.2 } },
  });
  const gold = assets.find((a) => a.id === "GC")!;
  assert.equal(gold.readings[0].lean, 1);
  assert.match(gold.readings[0].value, /net \+150,000 contracts \(\+5,000 contracts on the week\), 90% of the way/);
  assert.equal(gold.readings[0].date, "2026-12-01");
  assert.equal(assets.find((a) => a.id === "CL")!.tilt, -1);
  const btc = assets.find((a) => a.id === "BTC")!;
  assert.equal(btc.tilt, 3, "open interest +12.5%, ETF inflow, stablecoins up");
  assert.equal(btc.tight, true);
  assert.match(btc.readings[0].value, /\+12\.5% to 4,000 BTC/);
  assert.match(tiltWords(btc), /3 readings point to demand building/);
  assert.equal(assets.find((a) => a.id === "6E")!.readings.length, 0);
  assert.match(tiltWords(assets.find((a) => a.id === "6E")!), /No supply-and-demand reading/);
});

test("the panel is a fixed eighth of the symbols, by hash", () => {
  assert.equal(fnv1a(""), 0x811c9dc5);
  const syms = Array.from({ length: 4000 }, (_, i) => `S${i}`);
  const share = syms.filter(inPanel).length / syms.length;
  assert.ok(share > 0.1 && share < 0.15, `share ${share}`);
  assert.equal(inPanel("AAPL"), inPanel("AAPL"));
});

test("labels: EXPLODE_1D on the 5 sessions after D (60 earlier returns), EXPLODE_RUN a close 50% above D's", () => {
  const days = Array.from({ length: 80 }, (_, i) => `d${String(i).padStart(3, "0")}`);
  const closes = days.map((_, i) => 10 * (1 + 0.001 * (i % 2)));
  const flat = labelsAfter(days, closes, "d070")!;
  assert.deepEqual(flat, { ex1d: false, run: false });
  const jump = [...closes];
  jump[73] = 16;
  jump[74] = 16;
  assert.deepEqual(labelsAfter(days, jump, "d070"), { ex1d: true, run: true });
  assert.equal(labelsAfter(days, closes, "d076"), null, "the bars do not reach 5 sessions on");
  assert.equal(labelsAfter(days, closes, "d020")!.ex1d, null, "fewer than 60 earlier returns");
});

const rec = (day: string, over: Partial<BoardDay> = {}): BoardDay => ({ day, version: "board-v1", writtenAt: `${day}T22:00:00Z`, eligible: { under10: 10, "10to50": 10, "50plus": 10 }, panel: [], arm: [], shortlist: 150, charted: 150, listingOk: true, assets: [], ...over });

test("a session's daily difference is each arm stock's hit less its band's panel rate", () => {
  const out: DayOutcome = { gradedAt: "x", arm: [["A", "under10", 1, 0], ["B", "50plus", 0, 0]], panel: [["P", "under10", 0, 0], ["Q", "under10", 1, 0], ["R", "50plus", 0, 0], ["S", "50plus", 0, 0]], missingArm: 0, missingPanel: 0, assets: [] };
  const o = sessionObs(rec("2026-12-07", { panel: [["P", "under10", 1], ["Q", "under10", 1], ["R", "50plus", 1], ["S", "50plus", 1]], arm: [["A", "under10", 1], ["B", "50plus", 1]] }), out);
  assert.equal(o.counts, true);
  assert.equal(o.diff, ((1 - 0.5) + (0 - 0)) / 2);
  const bad = sessionObs(rec("2026-12-08", { charted: 100 }), out);
  assert.equal(bad.counts, false);
  assert.match(bad.why!, /80% of the shortlist/);
});

test("judging: Newey-West t of at least 2, above zero in each half", () => {
  const up = Array.from({ length: 80 }, (_, i) => 0.05 + 0.01 * Math.sin(i));
  assert.equal(judgeSeries(up).pass, true);
  const mixed = Array.from({ length: 80 }, (_, i) => (i < 40 ? 0.05 : -0.04));
  assert.equal(judgeSeries(mixed).pass, false);
  assert.equal(judgeSeries([]).pass, false);
});

test("the tally collects until the bar, then judges with the placebo", () => {
  const out = (k: number): DayOutcome => ({ gradedAt: "x", arm: Array.from({ length: 6 }, (_, i) => [`A${i}`, "under10", i < 3 ? 1 : 0, 0] as [string, "under10", 0 | 1, 0 | 1]), panel: Array.from({ length: 30 }, (_, i) => [`P${i}`, "under10", i === k % 30 ? 1 : 0, 0] as [string, "under10", 0 | 1, 0 | 1]), missingArm: 0, missingPanel: 0, assets: [["BTC", "coin", 1, 0, 0]] });
  const few = Array.from({ length: 5 }, (_, k) => ({ rec: rec(`2027-01-${String(k + 4).padStart(2, "0")}`), out: out(k) }));
  const t = boardTally(few, "2027-02-01");
  assert.equal(t.verdict, "COLLECTING");
  assert.equal(t.counted, 5);
  assert.equal(t.bands.under10.arm.n, 30);
  assert.equal(t.bands.under10.arm.hits, 15);
  assert.equal(t.assets.coin.tight.n, 5);
  const many = Array.from({ length: 70 }, (_, k) => ({ rec: rec(`d${String(k).padStart(3, "0")}`), out: out(k) }));
  const judged = boardTally(many, "2027-06-01", true);
  assert.equal(judged.armStockSessions, 420);
  assert.ok(judged.verdict === "PASS" || judged.verdict === "VOID", judged.note);
  const late = boardTally(few, BOARD.endDay, false);
  assert.equal(late.verdict, "TOO FEW TO TELL");
});

test("sources3: natural gas storage reads ir.eia.gov's copy of the weekly report while api.eia.gov's is missing or older", () => {
  const wngsr = { week: "2026-12-11", total: { value: 3500, netChange: -120, yearAgo: 3700 } };
  const ng = buildAssets({ eiaGas: { at: "2026-12-12T00:00:00Z", data: wngsr } }).find((a) => a.id === "NG")!;
  const r = ng.readings.find((x) => /Working gas/.test(x.label))!;
  assert.equal(r.value, "3,500 Bcf (\u2212120 Bcf on the week), \u2212200 Bcf against a year earlier");
  assert.equal(r.date, "2026-12-11");
  assert.equal(r.lean, 1, "less than a year ago and drawing down");
  const api = { latest: { period: "2026-12-04", value: 3620 }, yearAgo: null, change: -60 };
  assert.equal(gasStorageRead(api, wngsr)!.latest.period, "2026-12-11", "the newer week wins");
  assert.equal(gasStorageRead({ ...api, latest: { period: "2026-12-11", value: 3500 } }, wngsr)!.change, -60, "same week: the API's copy is kept");
  assert.equal(gasStorageRead(null, { week: "12/11/2026", total: { value: 3500, netChange: null, yearAgo: null } }), null, "an unknown week format is left out");
  assert.equal(gasStorageRead(null, null), null);
});
