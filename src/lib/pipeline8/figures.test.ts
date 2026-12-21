// pipeline8: each tab family's recompute agrees with a right figure and finds a wrong one. The right figures are the
// ones the site showed on 2026-12-20 20:01Z where a real row was at hand; the wrong ones are those rows, changed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reconcileKind, type ReconcileKind, type Subject } from "../reconcile/reconcile.ts";
import { bucketChance } from "../events.ts";
import { fedPath } from "../econ-calendar.ts";
import { favTally, type FavRow } from "../sports-slate.ts";
import { boardFigures, cryptoFigures, futuresFigures, fxFigures, macroFigures, noonNewYork, normalBetween, pollFigures, sportsFigures, weatherFigures } from "./figures.ts";
import { movesOf, moveSubject, MOVE_KINDS, type Close } from "./callmoves.ts";

const apart = (kind: ReconcileKind, s: Subject[]) => {
  const k = reconcileKind(kind, s);
  return { n: k.compared, apart: k.top.map((a) => a.subject) };
};

test("a figure's own tolerance is used, in its own unit; without one the kind's stays", () => {
  const s = (tol?: Subject["tol"]): Subject => ({ subject: "x", day: null, copies: [{ where: "a", value: 4.12 }, { where: "b", value: 4.125 }], ...(tol ? { tol } : {}) });
  assert.equal(reconcileKind("tab-macro", [s({ abs: 0.001 })]).apart, 1);
  assert.equal(reconcileKind("tab-macro", [s({ abs: 0.01 })]).apart, 0);
  assert.equal(reconcileKind("tab-macro", [s({ rel: 0.0001 })]).apart, 1);
  assert.equal(reconcileKind("page-ratio", [s()]).apart, 0);
  assert.equal(reconcileKind("tab-sports", [{ subject: "n", day: null, copies: [{ where: "a", value: 91 }, { where: "b", value: 90 }], tol: { abs: 0 } }]).apart, 1, "a count is exact");
});

test("weather: every contract type's chance from the centre and spread shown; a chance read off the wrong centre is found", () => {
  assert.ok(Math.abs(normalBetween(-1.96, 1.96, 0, 1) - 0.95) < 1e-4);
  const strikes = [{ type: "less", floor: null, cap: 38 }, { type: "between", floor: 38, cap: 39 }, { type: "between", floor: 40, cap: 41 }, { type: "greater", floor: 41, cap: null }, { type: "greater_or_equal", floor: 40, cap: null }, { type: "less_or_equal", floor: null, cap: 39 }];
  const day = (center: number, from = center) => ({ day: "2026-12-21", ensemble: 40.2, center, rows: strikes.map((k) => ({ label: `${k.type} ${k.floor ?? k.cap}`, ours: bucketChance(k as never, [from], 1.9), strike: k })) });
  const city = (d: object) => [{ place: "Chicago Midway", kind: "high", shift: -0.8, spread: 1.9, days: [d] }];
  assert.deepEqual(apart("tab-weather", weatherFigures(city(day(39.4)))), { n: 7, apart: [] });
  assert.ok(apart("tab-weather", weatherFigures(city(day(39.4, 40.2)))).apart.length >= 3, "chances off the uncorrected average");
  assert.deepEqual(apart("tab-weather", weatherFigures(city({ ...day(39.4), center: 41, rows: [] }))).apart, ["Chicago Midway high 2026-12-21 our centre"]);
  // No bias record yet: the plain average with the day-ahead blur.
  const raw = [{ place: "X", kind: "low", shift: null, spread: null, days: [{ day: "2026-12-21", ensemble: 30, center: null, rows: [{ label: "30", ours: bucketChance({ type: "between", floor: 30, cap: 31 } as never, [30], 2.5), strike: { type: "between", floor: 30, cap: 31 } }] }] }];
  assert.deepEqual(apart("tab-weather", weatherFigures(raw)), { n: 1, apart: [] });
});

test("politics: a day's polling average from the stored polls, only when the same polls are found; a listed chance from its bid and ask", () => {
  const poll = (pollster: string, end: string, pct: number, firstSeen = 1) => ({ type: "approval", subject: "Donald Trump", pollster, end, firstSeen, answers: [{ choice: "Approve", pct }] });
  const reads = [poll("A", "2026-12-14", 40), poll("A", "2026-12-01", 30), poll("B", "2026-12-10", 43), poll("C", "2026-12-12", 41), poll("D", "2026-12-13", 90, 9e15)];
  const day = (pct: number, polls = 3) => ({ day: "2026-12-20", type: "approval", subject: "Donald Trump", choice: "Approve", pct, polls, newest: "2026-12-14", oldest: "2026-12-01", readAt: 1000 });
  assert.deepEqual(apart("tab-politics", pollFigures([day(41.33)], reads)), { n: 1, apart: [] });
  assert.equal(apart("tab-politics", pollFigures([day(38.5)], reads)).apart.length, 1, "the mean of all four polls is not the average");
  assert.equal(pollFigures([day(41.33, 8)], reads).length, 0, "other polls: not compared");
  const stored = new Map([["kalshi:E|Yes", { price: 0.2, bid: 0.4, ask: 0.44 }], ["kalshi:E|Wide", { price: 0.2, bid: 0.1, ask: 0.9 }]]);
  const row = (outcome: string, p: number) => ({ event: "kalshi:E", outcome, p, at: null });
  assert.deepEqual(apart("tab-politics", boardFigures([row("Yes", 0.42), row("Wide", 0.2), row("Gone", 0.5)], stored)), { n: 2, apart: [] });
  assert.equal(apart("tab-politics", boardFigures([row("Yes", 0.2)], stored)).apart.length, 1);
});

test("sports: the favourites' record recounted from locked prices and finals, 60- and 70-cent favourites in their own bands", () => {
  const rows: Record<string, FavRow> = {};
  const finals: Record<string, { home: number; away: number }> = {};
  [[0.6, 3, 1], [0.4, 3, 1], [0.7, 1, 2], [0.5, 2, 1], [0.505, 0, 4], [0.93, 5, 1], [0.3, 1, 4]].forEach(([p, h, a], i) => {
    rows[`g${i}`] = { id: `g${i}`, day: "2026-12-10", start: 0, home: "MTL", away: "OTT", writtenAt: 0, kalshi: p, kalshiAt: null, polymarket: i % 2 ? p : null, polymarketAt: null };
    finals[`g${i}`] = { home: h, away: a };
  });
  const t = favTally(rows, [], 0, finals);
  const ok = apart("tab-sports", sportsFigures(t, rows, finals));
  assert.ok(ok.n > 18);
  assert.deepEqual(ok.apart, []);
  const wrong = { ...t, kalshi: { ...t.kalshi, favouriteWon: t.kalshi.favouriteWon + 1 } };
  assert.deepEqual(apart("tab-sports", sportsFigures(wrong, rows, finals)).apart, ["Kalshi favourites that won"]);
});

test("macro and economy: second sources on the same date, and each change from the figures it is made of", () => {
  const prices = { "ZQF27.CBT": 95.83, "ZQG27.CBT": 95.65, "ZQH27.CBT": 95.57, "ZQJ27.CBT": 95.47 };
  const rows = fedPath(4.14, [{ decision: "2027-01-27" }, { decision: "2027-03-17" }], prices);
  const r = {
    curve: { date: "2026-12-18", y10: 4.98, y2: 4.81, m3: 4.42, s2s10: 0.17, s3m10: 0.56, inverted2s10Days: 0, inverted3m10Days: 0, history: [{ date: "2026-12-17", s2s10: -0.1, s3m10: 0.5 }, { date: "2026-12-18", s2s10: 0.17, s3m10: 0.56 }] },
    fred: [{ id: "DGS10", date: "2026-12-18", value: 4.98 }, { id: "T10Y2Y", date: "2026-12-18", value: 0.17 }, { id: "T10Y3M", date: "2026-12-17", value: 9 }, { id: "ICSA", date: "2026-11-21", value: 191000 }],
    census: [{ label: "Retail", latest: { month: "2026-11", value: 748738 }, prior: { value: 748693 }, yearAgo: { value: 704706 }, change: 0.0000601, yearChange: 0.0624828 }],
    bls: [{ name: "Job openings", unit: "k", period: "2026-10", value: 7739, prev: 7525, mom: 214 }, { name: "Hourly earnings", unit: "$", period: "2026-11", value: 38.1, prev: 38.02, mom: 0.2 }],
    fedPath: { effr: 4.14, quotedAt: "2026-12-18T21:59:59Z", prices, rows },
    claims: { weeks: [["2026-11-21", 191000, 196500], ["2026-11-14", 195000, 0], ["2026-11-07", 200000, 0], ["2026-10-31", 200000, 0]].map(([weekEnded, sa, sa4]) => ({ weekEnded, sa, sa4 })) },
    banks: [{ ccy: "CHF", bank: "Swiss National Bank", date: "2026-12-11", rate: 0 }, { ccy: "NOK", bank: "Norges Bank", date: "2026-12-17", rate: 4.5 }],
    bis: [{ area: "CH", asOf: "2026-12-15", rate: 0 }, { area: "NO", asOf: "2026-12-01", rate: 4.25 }],
  };
  const good = apart("tab-macro", macroFigures(r));
  assert.deepEqual(good.apart, []);
  assert.ok(good.n >= 16);
  const bad = { ...r, curve: { ...r.curve, s2s10: 0.27 }, fred: [{ id: "ICSA", date: "2026-11-21", value: 230000 }, { id: "DGS10", date: "2026-12-18", value: 4.7 }], bls: [{ ...r.bls[0], mom: -214 }], fedPath: { ...r.fedPath, rows: rows.map((x, i) => (i ? { ...x, post: x.post + 0.1 } : x)) }, bis: [{ area: "CH", asOf: "2026-12-15", rate: 0.25 }] };
  const names = apart("tab-macro", macroFigures(bad)).apart.sort();
  assert.deepEqual(names, ["10-year Treasury yield", "10-year less 2-year, from its two yields", "Fed funds after 2027-03-17", "Job openings: change on the month before", "Jobless claims against FRED, same week", "Swiss National Bank policy rate"]);
});

test("crypto: fund flow sums, shares, open interest, and Deribit's index beside the site's stored price", () => {
  const days = Array.from({ length: 22 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, net: (i - 10) * 1e6, funds: [] }));
  const sum = (k: number) => days.slice(-k).reduce((a, d) => a + d.net, 0);
  const at = Date.parse("2026-12-20T09:01:00Z");
  const r = { etf: { days, sum5: sum(5), sum20: sum(20) }, stables: { total: 2.81e11, top: [{ name: "Tether", supply: 1.7e11, share: 60.5 }] }, oi: [{ day: "2026-12-20", coin: "ETH", index: 1553, perpUsd: 245, futuresUsd: 172, totalUsd: 417, totalCoins: 417 / 1553 }], paprika: { marketCap: 1823365953068, marketCapAth: 4823580636226, fromAth: -62.2 }, basis: { at, rows: [{ coin: "BTC", index: 46855 }] }, prices: [{ coin: "BTC", at: at + 60_000, price: 46900 }, { coin: "BTC", at: at + 3_600_000, price: 40000 }] };
  assert.deepEqual(apart("tab-crypto", cryptoFigures(r)), { n: 7, apart: [] });
  // The five oldest days summed instead of the five newest; a coin price from another token.
  const bad = { ...r, etf: { ...r.etf, sum5: days.slice(0, 5).reduce((a, d) => a + d.net, 0) }, basis: { at, rows: [{ coin: "BTC", index: 0.93 }] } };
  assert.deepEqual(apart("tab-crypto", cryptoFigures(bad)).apart.sort(), ["BTC price: Deribit's index against the site's stored price", "Bitcoin fund flows, last 5 days"]);
});

test("currencies: H.10's noon rates beside the site's stored prices, summer and winter; a holiday's last rate is not compared with the wrong day", () => {
  assert.equal(new Date(noonNewYork("2026-12-11")).toISOString(), "2026-12-11T17:00:00.000Z");
  assert.equal(new Date(noonNewYork("2026-07-10")).toISOString(), "2026-07-10T16:00:00.000Z");
  const h10 = { dates: ["2026-12-07", "2026-12-11"], rates: [{ name: "EMU MEMBERS", values: [1.075, 1.079], latest: 1.079, change: 0.37 }, { name: "JAPAN", values: [161, null], latest: 161, change: null }], indexes: [{ name: "BROAD", values: [124.583, 125.16], change: 0.46 }] };
  const at = noonNewYork("2026-12-11");
  const points = [{ pair: "EURUSD", at, price: 1.0785 }, { pair: "USDJPY", at, price: 150 }];
  assert.deepEqual(apart("tab-fx", fxFigures({ h10, points })), { n: 3, apart: [] });
  assert.deepEqual(apart("tab-fx", fxFigures({ h10, points: [{ pair: "EURUSD", at, price: 0.927 }] })).apart, ["EURUSD (Fed H.10 noon rate)"], "the pair the other way round");
});

test("futures and commodities: curves, roll yield, range place, spreads and month changes; a price from no contract on its curve is found", () => {
  const points = [["Feb 2027", "2027-02", 90.02], ["Mar 2027", "2027-03", 87.8], ["Apr 2027", "2027-04", 85.73], ["May 2027", "2027-05", 84.08]].map(([label, month, price]) => ({ label, month, price, date: "2026-12-18" }));
  const curves = { BZ: { points, frontToNext: -0.0247, frontToFar: -0.066, far12: { month: "2028-02", price: 74.19 }, roll12: 0.2134 } };
  const g = (id: string, price: number) => ({ id, changes: { price, hi52: price * 2, lo52: price / 2, place52: 1 / 3, lastAt: Date.parse("2026-12-18T05:00:00Z") } });
  const prices = { rows: [g("BZ", 87.8), g("CL", 80.69), g("RB", 2.4525), g("HO", 3.3354), g("GC", 3677.9), g("SI", 43.139)], spreads: [{ id: "crack", name: "3-2-1 crack spread", date: "2026-12-18", value: 34.68 }, { id: "goldSilver", name: "Gold/silver ratio", date: "2026-12-18", value: 85.26 }] };
  const pink = { series: [{ name: "Iron ore", m1: -0.0022, y1: -0.1161, points: [{ month: "2025-11", value: 102.5 }, { month: "2026-10", value: 90.8 }, { month: "2026-11", value: 90.6 }] }] };
  const r = { fin: { "6E": { front: { date: "2026-12-18", price: 1.07245 }, next: { price: 1.0771 }, spread: 0.00434 } }, curves, prices, pink, tff: [{ plain: "S&P 500", date: "2026-12-16", levNet: -176284, openInterest: 2648405, levShare: -0.067 }] };
  assert.deepEqual(apart("tab-futures", futuresFigures(r)), { n: 16, apart: [] });
  const bad = { ...r, prices: { ...prices, rows: prices.rows.map((x) => (x.id === "BZ" ? g("BZ", 95) : x)) }, curves: { BZ: { ...curves.BZ, roll12: -0.2134 } } };
  assert.deepEqual(apart("tab-futures", futuresFigures(bad)).apart.sort(), ["BZ price against the closest contract on its own curve", "BZ roll yield over a year"]);
});

test("calls: every kind's stored move is read from its own shape and worked out again from two stored closes", () => {
  const A = "2026-11-02", B5 = "2026-11-09", B20 = "2026-12-01"; // 5 and 20 sessions on (Thanksgiving between)
  const c = (raw: number, adj = raw): Close => ({ raw, adj });
  const closes = new Map([
    ["LOW", new Map([[A, c(4)], [B5, c(4.4)], [B20, c(5)]])],
    ["BIG", new Map([[A, c(300, 100)], [B5, c(330, 110)], [B20, c(120)]])], // a 3:1 split between: the move is on one basis
    ["SPY", new Map([[A, c(700)], [B5, c(707)], [B20, c(714)]])],
  ]);
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const cases: Array<[string, string, string, object, number]> = [
    ["cheap-a", "LOW", A, { jump: false, drop: false, ret: 0.25 }, 1], ["cheap-b", "LOW", A, { jump: false, drop: true, ret: -1, status: "n" }, 0],
    ["opt-call", "BIG", A, { ret: 0.1, base: 0, excess: 0.1 }, 1], ["opt-put", "BIG", A, { noPrice: true }, 0],
    ["sentiment-v2-day", "day", "2026-10-30", { entry: A, exit5: B5, exit20: B20, r5: { LOW: 0.1 }, r20: { LOW: 0.25, BIG: 0.2 } }, 3],
    ["sentiment-day", "day", "2026-10-30", { entry: A, exit: B20, rets: { BIG: 0.2 } }, 1],
    ["swing-setups-day", "day", "2026-10-30", { trades: [["BIG", "f", A, B5, "T", 0.095, 1, 0.01, 0.085]] }, 1],
    ["swing2-top20-day", "day", "2026-10-30", { trades: [["BIG", 1, A, B5, "T", 0.095, 0.01]] }, 1],
    ["signals1-day", "stocks", A, { day: A, horizonDay: B20, names: [["LOW", "buy", 0.22], ["BIG", "sell", 0.175]] }, 2],
    ["screener2-wide-day", "stocks", A, { day: A, horizonDay: B20, names: [["LOW", "buyThin", 0.22]] }, 1],
    ["screener4-best-5", "stocks", A, { day: A, horizonDay: B5, names: [["BIG", 0.085]] }, 1],
  ];
  for (const [kind, subject, slot, outcome, n] of cases) {
    assert.ok(MOVE_KINDS.includes(kind), kind);
    const ms = movesOf({ kind, subject, slot, outcome });
    assert.equal(ms.length, n, kind);
    for (const m of ms) {
      const s = moveSubject(m, closes)!;
      assert.ok(near(s.copies[0].value, s.copies[1].value), `${kind} ${m.symbol}: ${s.copies.map((x) => x.value).join(" / ")}`);
    }
  }
  const wrong = movesOf({ kind: "opt-call", subject: "BIG", slot: A, outcome: { ret: -0.63 } }).map((m) => moveSubject(m, closes)!);
  assert.equal(reconcileKind("call-move", wrong).apart, 1, "a move taken across the split");
  assert.equal(moveSubject(movesOf({ kind: "opt-call", subject: "GONE", slot: A, outcome: { ret: 0.1 } })[0], closes), null);
});
