// The reference chance per kind of question, the mismatch rule and the forward record, on made-up figures.
//   node --experimental-strip-types --test src/lib/bet-models/bet-models.test.ts
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { power, powerMedian, proportional, shin } from "./devig.ts";
import { chanceAbove, cryptoReference, VARIANCE_KEPT } from "./crypto.ts";
import { combine, emptyReference, familyOfQuestion, familyOfSource, isCrowd } from "./families.ts";
import { crossAfterFees, flagFor, flagResult, gapOf, rank, MARGIN } from "./mismatch.ts";
import { applyFamilyRule, familyRecord, halves, type FlagRow, type RefRow } from "./record.ts";
import { insightFor, keyWords, newsFor } from "./insight.ts";
import { FAMILIES, NO_REFERENCE, SPECS } from "./types.ts";
import { feePerShare } from "../bet-value.ts";
import type { Blend } from "../outside/deribit-options.ts";

const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test("every family's test id is in the register, registered before any flag, with the bar the code uses", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown>> }).entries;
  const byId = new Map(entries.map((e) => [String(e.id), e]));
  for (const f of FAMILIES) {
    const spec = SPECS[f];
    const e = byId.get(spec.testId);
    assert.ok(e, spec.testId);
    assert.equal(e.family, "betsmodel-2026-12-08");
    const bar = String(e.passRule);
    assert.ok(bar.includes(`at least ${spec.minDates} close dates in each half`), `${f} dates`);
    assert.ok(bar.includes(`at least ${spec.minFlags} graded flags`), `${f} flags`);
    assert.ok(bar.includes(spec.judgeOn));
    assert.ok(String(e.test).includes(">= 0.02"));
    if (spec.skillTestId) assert.ok(byId.has(spec.skillTestId), spec.skillTestId);
    for (const r of spec.related) assert.ok(byId.has(r), r);
  }
  assert.equal(MARGIN, 0.02);
  assert.ok(String(byId.get(SPECS.crypto.testId)!.reference).includes("0.85"));
  assert.equal(VARIANCE_KEPT, 0.85);
});

test("margin removal: three ways agree on an even line and differ on a lopsided one", () => {
  for (const f of [proportional, power, (d: number[]) => shin(d)?.p ?? null]) {
    const even = f([1.909, 1.909])!;
    near(even[0], 0.5, 1e-9);
    const p = f([1.2, 5])!;
    near(p[0] + p[1], 1, 1e-6);
  }
  // 1.2 and 5.0: raw 0.8333 + 0.2 = 1.0333. Proportional keeps the ratio; power and Shin take more from the long shot.
  const prop = proportional([1.2, 5])!;
  const pow = power([1.2, 5])!;
  const sh = shin([1.2, 5])!;
  near(prop[1], 0.2 / (1 / 1.2 + 0.2), 1e-9);
  assert.ok(pow[1] < prop[1] && sh.p[1] < prop[1]);
  assert.ok(sh.z > 0 && sh.z < 0.1);
  // Power: both raised to the same k.
  const k = Math.log(pow[0]) / Math.log(1 / 1.2);
  near(Math.pow(0.2, k), pow[1], 1e-6);
  // Three sides.
  const three = power([2.1, 3.4, 3.6])!;
  near(three[0] + three[1] + three[2], 1, 1e-6);
  assert.equal(power([1.0, 5]), null);
  assert.equal(proportional([3, 3]), null, "no margin under 1 is not a book");
});

test("the registered book consensus: power method per book, then the median, and never with under five books", () => {
  const books = [[1.5, 2.7], [1.52, 2.65], [1.48, 2.8], [1.55, 2.6], [1.5, 2.75]];
  const c = powerMedian(books, 0)!;
  assert.equal(c.books, 5);
  near(c.p, power([1.5, 2.75])![0], 0.01);
  assert.ok(c.low <= c.p && c.p <= c.high);
  assert.equal(powerMedian(books.slice(0, 4), 0), null);
});

test("coin questions: cutting implied variance pulls the chance away from one half; the range covers all three readings", () => {
  // Forward 100,000, level 105,000, 60% volatility, 7 days.
  const T = 7 / 365;
  const plain = chanceAbove(100000, 105000, 0.6, T, 1)!;
  const cut = chanceAbove(100000, 105000, 0.6, T)!;
  const s = 0.6 * Math.sqrt(T);
  const d2 = Math.log(100000 / 105000) / s - s / 2;
  // s = 0.6 x sqrt(7/365) = 0.08309; d2 = ln(100/105)/s - s/2 = -0.6287; N(d2) = 0.2648.
  assert.ok(Math.abs(plain - 0.2648) < 0.0005, String(plain));
  assert.ok(cut < plain, "less movement priced: an out-of-reach level is less likely");
  assert.ok(d2 < 0);
  const itm = chanceAbove(100000, 95000, 0.6, T)!;
  assert.ok(itm > chanceAbove(100000, 95000, 0.6, T, 1)!, "and a level already cleared is more likely");
  const now = Date.parse("2026-12-10T00:00:00Z");
  const at = now + 7 * 86400000;
  const part = (K: number): Blend => ({ chance: chanceAbove(100000, K, 0.6, T, 1)! - 0.01, at: [], perExpiry: [], iv: 0.6, forward: 100000 });
  const above = cryptoReference({ kind: "above", lo: 105000 }, [part(105000)], plain - 0.01, at, now, "2026-12-10T00:00:00Z")!;
  near(above.p, cut);
  near(above.low, Math.min(cut, plain - 0.01) - 0.02);
  near(above.high, plain + 0.02);
  assert.deepEqual(above.arms.map((a) => a.id), ["deribit-haircut", "deribit-plain", "deribit-chain"]);
  const below = cryptoReference({ kind: "below", hi: 105000 }, [part(105000)], 1 - plain, at, now, "x")!;
  near(below.p, 1 - cut);
  const between = cryptoReference({ kind: "between", lo: 100000, hi: 105000 }, [part(100000), part(105000)], 0.2, at, now, "x")!;
  near(between.p, chanceAbove(100000, 100000, 0.6, T)! - cut);
  assert.equal(cryptoReference({ kind: "between", lo: 1, hi: 2 }, [part(1)], 0.2, at, now, "x"), null, "a boundary missing");
  assert.equal(cryptoReference({ kind: "above", lo: 105000 }, [part(105000)], 0.3, now, now, "x"), null, "no time left");
});

test("which source feeds which family; refused hosts and second crowds feed none", () => {
  assert.equal(familyOfSource("fed-futures"), "fed");
  assert.equal(familyOfSource("cleveland-cpi-mom"), "econ");
  assert.equal(familyOfSource("open-meteo-ensemble"), "weather");
  assert.equal(familyOfSource("bovada-moneyline"), "sports");
  for (const id of ["espn-moneyline", "espn-predictor", "binance-funding", "wikipedia-polls", "metaculus", "manifold", "predictit", "football-data-exchange", "deribit-options-btc", "deribit-dvol-btc"]) assert.equal(familyOfSource(id), null, id);
  assert.ok(isCrowd("manifold") && isCrowd("predictit") && !isCrowd("the-odds-api"));
});

test("combining arms: the registered centre and range for each family", () => {
  const arm = (id: string, chance: number, asOf = "2026-12-09T12:00:00Z") => ({ id, source: id, chance, asOf });
  const fed = combine("fed", [arm("fed-futures", 0.8), arm("manifold", 0.2)])!;
  near(fed.p!, 0.8);
  near(fed.low!, 0.75);
  near(fed.high!, 0.85);
  assert.equal(fed.arms.length, 1);
  const econ = combine("econ", [arm("cleveland-cpi-mom", 0.96)])!;
  near(econ.low!, 0.89);
  near(econ.high!, 1, 1e-9);
  // Weather: plain average; the range covers both arms even when they are further apart than the floor.
  const w = combine("weather", [arm("open-meteo-corrected", 0.5, "2026-12-09T06:00:00Z"), arm("open-meteo-ensemble", 0.3)])!;
  near(w.p!, 0.4);
  near(w.low!, 0.3);
  near(w.high!, 0.5);
  assert.equal(w.asOf, "2026-12-09T06:00:00Z", "the oldest arm's time");
  const w1 = combine("weather", [arm("open-meteo-ensemble", 0.3)])!;
  near(w1.low!, 0.25);
  // Sports: several books first, then the soccer lines, then one book with the wider floor.
  const s = combine("sports", [arm("bovada-moneyline", 0.6), arm("the-odds-api", 0.55)])!;
  near(s.p!, 0.55);
  near(s.low!, 0.52);
  near(s.high!, 0.6);
  const soccer = combine("sports", [arm("football-data-pinnacle", 0.4), arm("football-data-average", 0.44)])!;
  near(soccer.p!, 0.42);
  const one = combine("sports", [arm("bovada-moneyline", 0.6)])!;
  near(one.low!, 0.55);
  near(one.high!, 0.65);
  assert.equal(combine("sports", [arm("espn-moneyline", 0.6)]), null);
});

test("no independent reference is said plainly, never invented", () => {
  const pol = emptyReference("Politics", "Who wins the 2028 Democratic nomination?");
  assert.equal(pol.family, null);
  assert.equal(pol.p, null);
  assert.equal(pol.independent, false);
  assert.equal(pol.note, NO_REFERENCE);
  assert.equal(pol.testId, null);
  const wx = emptyReference("Climate and Weather", "Highest temperature in Chicago?");
  assert.equal(wx.family, "weather");
  assert.equal(wx.p, null);
  assert.equal(wx.testId, SPECS.weather.testId);
  assert.equal(familyOfQuestion("Crypto", "Dogecoin above $1?"), null);
  assert.equal(familyOfQuestion("Economics", "Fed decision in December?"), "fed");
  assert.equal(familyOfQuestion("Economics", "CPI in November?"), "econ");
});

test("a flag needs the gap to clear the fee, the reference's whole range and two cents", () => {
  const q = { bid: 0.4, ask: 0.42, feeRate: null };
  const fee = feePerShare("kalshi", 0.42, null);
  near(fee, 0.0171, 1e-9); // ceil(0.07 x 100 x 0.42 x 0.58) = 171 cents on 100 contracts
  // Centre 0.52, low 0.47: 0.47 - 0.42 - 0.0171 = 0.0329 >= 0.02: flagged Yes.
  const f = flagFor("kalshi", { p: 0.52, low: 0.47, high: 0.57 }, q)!;
  assert.equal(f.side, "yes");
  near(f.cost, 0.4371);
  near(f.edge, 0.52 - 0.4371);
  near(f.edgeNear, 0.47 - 0.4371);
  near(f.ev, (0.52 - 0.4371) / 0.4371);
  // The same centre with a wider range does not clear it: the range reaches the price.
  assert.equal(flagFor("kalshi", { p: 0.52, low: 0.44, high: 0.6 }, q), null);
  // Low end clears the fee by 1.9 cents only: no flag at the registered margin, a flag at a 1-cent margin.
  assert.equal(flagFor("kalshi", { p: 0.52, low: 0.4561, high: 0.57 }, q), null);
  assert.ok(flagFor("kalshi", { p: 0.52, low: 0.4561, high: 0.57 }, q, 0.01));
  // The No side: bid 0.40, high 0.33: paying 0.60 + fee for a 0.67 chance.
  const n = flagFor("kalshi", { p: 0.28, low: 0.23, high: 0.33 }, q)!;
  assert.equal(n.side, "no");
  near(n.price, 0.6);
  near(n.chance, 0.72);
  near(n.edgeNear, 0.67 - 0.6 - feePerShare("kalshi", 0.6, null));
  // Polymarket: the listing's own rate, and the 5% ceiling when none is stored.
  near(flagFor("polymarket", { p: 0.6, low: 0.55, high: 0.65 }, { bid: 0.4, ask: 0.42, feeRate: 0 })!.fee, 0);
  near(flagFor("polymarket", { p: 0.6, low: 0.55, high: 0.65 }, { bid: 0.4, ask: 0.42, feeRate: null })!.fee, 0.05 * 0.42 * 0.58);
  // No flag on a one-sided, crossed or wide quote, or a range that does not hold its centre.
  assert.equal(flagFor("kalshi", { p: 0.9, low: 0.85, high: 0.95 }, { bid: null, ask: 0.42, feeRate: null }), null);
  assert.equal(flagFor("kalshi", { p: 0.9, low: 0.85, high: 0.95 }, { bid: 0.3, ask: 0.42, feeRate: null }), null);
  assert.equal(flagFor("kalshi", { p: 0.9, low: 0.85, high: 0.95 }, { bid: 0.45, ask: 0.42, feeRate: null }), null);
  assert.equal(flagFor("kalshi", { p: 0.9, low: 0.95, high: 0.99 }, q), null);
  // The gap is shown either way, flagged or not.
  const g = gapOf("kalshi", { p: 0.52 }, q);
  assert.equal(g.lean, "yes");
  near(g.raw!, 0.11);
  near(g.yesAfterFees!, 0.52 - 0.4371);
  assert.ok(g.noAfterFees! < 0);
  assert.equal(gapOf("kalshi", { p: 0.5 }, { bid: null, ask: null, feeRate: null }).lean, null);
  // Grading and ranking.
  near(flagResult(f, true), 1 - 0.4371);
  near(flagResult(f, false), -0.4371);
  near(flagResult(n, false), 1 - n.cost);
  const ranked = rank([{ flag: n, k: "n" }, { flag: f, k: "f" }]);
  assert.equal(ranked[0].k, f.ev > n.ev ? "f" : "n");
});

test("a cross-exchange pair after both fees matches the math-audit figure", () => {
  // Kalshi ask 0.48, Polymarket bid 0.505, rate unknown: -0.75 cents a pair (bet-value.ts pairAfterFees).
  const g = crossAfterFees({ venue: "kalshi", bid: null, ask: 0.48, feeRate: null }, { venue: "polymarket", bid: 0.505, ask: null, feeRate: null })!;
  // Polymarket rounds its fee to 5 decimals of a dollar per order (100 shares: 1.249875 -> 1.24988), dataaudit9 O1.
  near(g, 1 - (0.48 + 0.0175 + 0.495 + 1.24988 / 100), 1e-9);
  assert.ok(g < 0);
  assert.equal(crossAfterFees({ venue: "kalshi", bid: null, ask: null, feeRate: null }, { venue: "polymarket", bid: null, ask: null, feeRate: null }), null);
});

test("the forward record: description until the judge date, the register's bar after it", () => {
  const flags: FlagRow[] = [];
  // 400 Yes flags at a cost of 40 cents over 160 close dates; 65% win.
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.parse("2026-12-10T00:00:00Z") + (i % 160) * 86400000).toISOString();
    flags.push({ family: "crypto", at: "2026-12-09T10:00:00Z", side: "yes", cost: 0.4, closesAt: d, yes: i % 20 < 13 });
  }
  flags.push({ family: "crypto", at: "2026-12-09T10:00:00Z", side: "yes", cost: 0.4, closesAt: "2027-01-01T00:00:00Z", yes: null });
  flags.push({ family: "crypto", at: "2026-12-08T10:00:00Z", side: "yes", cost: 0.4, closesAt: "2026-12-09T00:00:00Z", yes: true });
  const refs: RefRow[] = [
    { family: "crypto", day: "2026-12-09", p: 0.8, bid: 0.58, ask: 0.62, closesAt: "2026-12-12T00:00:00Z", yes: true },
    { family: "crypto", day: "2026-12-09", p: 0.2, bid: 0.38, ask: 0.42, closesAt: "2026-12-12T00:00:00Z", yes: false },
    { family: "crypto", day: "2026-12-09", p: 0.5, bid: 0.38, ask: 0.42, closesAt: "2026-12-12T00:00:00Z", yes: null },
    { family: "crypto", day: "2026-12-08", p: 0.5, bid: 0.38, ask: 0.42, closesAt: "2026-12-12T00:00:00Z", yes: true },
  ];
  const early = familyRecord("crypto", refs, flags, Date.parse("2027-01-01T00:00:00Z"));
  assert.equal(early.state, "collecting");
  assert.equal(early.flags, 401, "the flag written before the record's first day is left out");
  assert.equal(early.graded, 400);
  assert.equal(early.won, 260);
  near(early.result!, 0.65 - 0.4);
  near(early.perDollar!, 0.25 / 0.4);
  assert.ok(early.winLo! < 0.65 && early.winHi! > 0.65);
  assert.equal(early.refs, 3);
  assert.equal(early.refsGraded, 2);
  near(early.logLossRef!, -Math.log(0.8));
  near(early.logLossMid!, -Math.log(0.6));
  near(early.brierRef!, 0.04);
  assert.match(early.line, /Too early to judge/);
  const judged = familyRecord("crypto", refs, flags, Date.parse("2027-06-30T00:00:00Z"));
  assert.equal(judged.state, "passed");
  assert.ok(judged.judgedT! > 2);
  // Alone among five it must still survive the family step: p x 5 <= 0.10.
  const others = (["fed", "econ", "weather", "sports"] as const).map((f) => familyRecord(f, [], [], Date.parse("2027-06-30T00:00:00Z")));
  assert.deepEqual(others.map((o) => o.state), ["too few to tell", "too few to tell", "too few to tell", "too few to tell"]);
  assert.equal(applyFamilyRule([judged, ...others])[0].state, "passed");
  assert.equal(applyFamilyRule([{ ...judged, judgedT: 2.01 }, ...others])[0].state, "no edge", "t = 2.01 is p = 0.022, above 0.10 / 5");
  // A losing rule is no edge; a thin one is too few.
  const losing = familyRecord("crypto", [], flags.map((f) => ({ ...f, yes: f.yes == null ? null : !f.yes })), Date.parse("2027-06-30T00:00:00Z"));
  assert.equal(losing.state, "no edge");
  assert.equal(familyRecord("crypto", [], flags.slice(0, 100), Date.parse("2027-06-30T00:00:00Z")).state, "too few to tell");
  // Flags that closed after the cut-off are not judged.
  const late = flags.map((f) => ({ ...f, closesAt: "2027-06-20T00:00:00Z" }));
  assert.equal(familyRecord("crypto", [], late, Date.parse("2027-06-30T00:00:00Z")).state, "too few to tell");
  const [a, b] = halves([{ k: "a" }, { k: "b" }, { k: "b" }, { k: "c" }], (r) => r.k);
  assert.deepEqual([a.length, b.length], [3, 1], "the median key goes wholly to the earlier half");
});

test("what's driving it: moves, the reference's change, inputs and headlines, never a cause", () => {
  assert.deepEqual(keyWords("Will the Lakers beat the Celtics on December 12?"), ["lakers", "celtics"]);
  const news = [
    { title: "Bitcoin slides as ETF outflows grow", url: "https://a", source: "press", at: "2026-12-09T10:00:00Z", coins: ["BTC"] },
    { title: "Lakers lose star before Celtics game", url: "https://b", source: "press", at: null, coins: [] },
    { title: "Powell hints at a rate cut", url: "https://c", source: "press", at: null, coins: [] },
    { title: "Celtics sign a guard", url: "https://d", source: "press", at: null, coins: [] },
  ];
  assert.deepEqual(newsFor("Bitcoin price on Dec 12, 2026? $95,000 or above", "crypto", news).map((n) => n.url), ["https://a"]);
  assert.deepEqual(newsFor("Fed decision in December?", "fed", news).map((n) => n.url), ["https://c"]);
  assert.deepEqual(newsFor("Lakers vs Celtics", "sports", news).map((n) => n.url), ["https://b"], "two of the title's names, not one");
  const i = insightFor({ title: "Bitcoin price on Dec 12, 2026?", family: "crypto", changeDay: -0.06, changeHour: -0.02, p: 0.4, prevP: 0.33, prevDay: "2026-12-08", price: 0.3, inputs: [{ name: "a", value: "1" }, { name: "b", value: "2" }, { name: "c", value: "3" }, { name: "d", value: "4" }], news });
  assert.match(i.lines[0], /fell 6\.0 points in the last 24 hours, 2\.0 points of it down in the last hour/);
  assert.match(i.lines[1], /reference rose 7\.0 points since 2026-12-08/);
  assert.match(i.lines[2], /opposite directions/);
  assert.match(i.lines[4], /not a proven cause/);
  assert.equal(i.inputs.length, 3);
  assert.ok(!i.lines.join(" ").match(/because|buy|bet on|should/i));
  assert.equal(insightFor({ title: "x", family: null, changeDay: null, changeHour: null, p: null, prevP: null, prevDay: null, price: null, inputs: [], news: [] }).lines.length, 0);
});
