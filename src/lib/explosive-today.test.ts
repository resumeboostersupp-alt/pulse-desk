// "Today's 10" (u10explode stage A): the rules around the frozen explosive4 list. Pure functions, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MIN_NAMES_10, NO_TODAY_FILTERS, RULES_ID, SPARK_FIRST_DAY, SPARK_ID, THIN_DOLLARS, TOP_FIRST_DAY, TOP_ID,
  gradeSpark, sparkLine, sparkRecord, sparkTally,
  dollarsFromLn, gradeTop, hashOf, largestMove, listMoves, neweyWestT, passesToday, placesBy, riskFacts, sdFromLn, shareWords, shortlistLine,
  plainTally, tallyLine, tickShare, todayIntroLine, topRecord, topTally, twoChancesLine, volShare,
} from "./explosive-today.ts";
import { longestSentence, readingGrade } from "./plain/readability.ts";
import { explosive4Stocks } from "./explosive4-results.ts";
import type { ContextRow } from "./cheap-context.ts";

const register = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")).entries as Array<Record<string, unknown>>;

test("both register entries exist, and the record's entry was written before the first session it counts", () => {
  const rules = register.find((e) => e.id === RULES_ID);
  const top = register.find((e) => e.id === TOP_ID);
  assert.ok(rules && top);
  assert.ok(String(top!.registered) < TOP_FIRST_DAY, "registered before the first counted session");
  assert.match(String(top!.data), new RegExp(TOP_FIRST_DAY));
  assert.match(String(rules!.test), /at most 3 model tries/);
  assert.match(String(rules!.test), /t > 3\.0/);
});

test("the volatility share comes from the stored history arms: about two thirds", () => {
  const arms = explosive4Stocks.groups.find((g) => g.group === "stocks")!.primary.arms;
  const v = volShare(arms as Parameters<typeof volShare>[0])!;
  assert.ok(Math.abs(v.share - (v.base - v.vol) / (v.base - v.model)) < 1e-12);
  assert.ok(v.share > 0.6 && v.share < 0.71, String(v.share));
  assert.equal(shareWords(v.share), "about two thirds");
  assert.ok(v.p20Model! > v.p20Vol!);
  assert.equal(volShare(null), null);
  assert.equal(volShare({ base: { brier: 0.04 }, vol: { brier: 0.039 }, model: { brier: 0.041 } }), null, "a model no better than the base rate has no share to split");
});

test("one tick as a share of the price; the model's stored inputs read back", () => {
  assert.equal(tickShare(1.18)!.toFixed(4), "0.0085");
  assert.equal(tickShare(100), 0.0001);
  assert.equal(tickShare(0.5), 0.0002, "under $1 a stock quotes in hundredths of a cent");
  assert.equal(tickShare(0), null);
  assert.ok(Math.abs(dollarsFromLn(Math.log(2_000_001))! - 2_000_000) < 1e-3);
  assert.equal(dollarsFromLn(0), null, "the clip floor is 'not known', not zero dollars");
  assert.ok(Math.abs(sdFromLn(Math.log(0.08))! - 0.08) < 1e-12);
  assert.equal(sdFromLn(-7), null);
});

const ctx = (over: Partial<ContextRow>): ContextRow => ({
  symbol: "X", sector: null, industry: null, marketCap: null, marketCapBasis: null, exchange: null, shortShare: null, shortDay: null, dollarVolume20: null, volumeTrend: null,
  fromHigh: null, fromLow: null, reverseSplit: null, chartRead: false, shares: null, filings: null, concern: null, insider: null, lean: null, dilution: null, readAt: { chart: null, sec: null }, ...over,
});

test("risk facts: only what is on file; an unread stock says so instead of reading clean", () => {
  assert.deepEqual(riskFacts(null, null), { read: false, risks: [], helps: [] });
  const thin = riskFacts(null, THIN_DOLLARS - 1);
  assert.equal(thin.read, false);
  assert.match(thin.risks[0], /^Thin trading/);
  assert.equal(riskFacts(ctx({}), 5e6).read, false, "a context row with nothing read is not a clean bill");
  const clean = riskFacts(ctx({ chartRead: true }), 5e6);
  assert.deepEqual(clean, { read: true, risks: [], helps: [] });
  const bad = riskFacts(ctx({
    chartRead: true,
    reverseSplit: { day: "2026-10-01", numerator: 1, denominator: 20, reverse: true, daysAgo: 70 },
    filings: { exchange: "Nasdaq", eightK90: 1, lastEightK: null, listingNotice: { form: "8-K", date: "2026-11-02", url: "u" }, offerings: [{ form: "424B5", date: "2026-11-20", url: "u" }], offerings365: 3, form4s91: 0 },
    concern: { hits: 2, newest: { date: "2026-11-10", url: null }, from: "2025-09-01", to: "2026-12-12" },
    shares: { now: 136, nowAsOf: "2026-09-30", yearAgo: 100, yearAgoAsOf: "2025-09-30", growth: 0.36, shrankByHalf: false, runwayQuarters: 2.4 } as unknown as ContextRow["shares"],
    insider: { buys: 2, buyDollars: 1e5, buyShares: 1e4, sells: 0, sellDollars: 0, read: 3, listed: 3 },
  }), 5e6);
  assert.equal(bad.risks.length, 6);
  assert.ok(bad.risks.some((r) => /Reverse split 1-for-20/.test(r)));
  assert.ok(bad.risks.some((r) => /3 share-offering papers/.test(r)));
  assert.ok(bad.risks.some((r) => /Share count up 36%/.test(r)));
  assert.ok(bad.risks.some((r) => /2\.4 quarters/.test(r)));
  assert.equal(bad.helps.length, 1);
  const mild = riskFacts(ctx({ chartRead: true, shares: { growth: 0.19, runwayQuarters: 4 } as unknown as ContextRow["shares"] }), null);
  assert.deepEqual(mild.risks, [], "under 20% share growth and 4 quarters or more of cash are not listed");
});

test("places, joins and leavers", () => {
  const p = placesBy([{ id: "B", x: 2 }, { id: "A", x: 2 }, { id: "C", x: 5 }, { id: "D", x: null as number | null }], (r) => r.x);
  assert.deepEqual([...p], [["C", 1], ["A", 2], ["B", 3]]);
  assert.deepEqual(listMoves(["A", "B", "C"], ["B", "C", "D"]), { joined: ["D"], left: ["A"] });
  assert.deepEqual(listMoves(null, ["A"]), { joined: [], left: [] }, "with no earlier list nothing is called new");
});

test("filters: a floor hides a row it cannot vouch for", () => {
  const r = { dollarVol: 2e6, price: 3, filingsRead: false };
  assert.equal(passesToday(r, NO_TODAY_FILTERS), true);
  assert.equal(passesToday(r, { ...NO_TODAY_FILTERS, minDollars: 5e6 }), false);
  assert.equal(passesToday({ ...r, dollarVol: null }, { ...NO_TODAY_FILTERS, minDollars: 1e6 }), false);
  assert.equal(passesToday(r, { ...NO_TODAY_FILTERS, minPrice: 5 }), false);
  assert.equal(passesToday(r, { ...NO_TODAY_FILTERS, hideUnread: true }), false);
});

const scored = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `S${String(i).padStart(3, "0")}`, p: (n - i) / (n + 1), sd20: 0.02 + ((i * 37) % n) / (n * 10), price: 1 + (i % 15) }));

test("a session's record: four lists from the same names, the placebo fixed by its seed", () => {
  const rec = topRecord("2026-12-14", scored(120))!;
  assert.equal(rec.n, 120);
  assert.deepEqual(rec.model10, ["S000", "S001", "S002", "S003", "S004", "S005", "S006", "S007", "S008", "S009"]);
  assert.equal(rec.model50.length, 50);
  assert.equal(rec.swings10.length, 10);
  assert.notDeepEqual(rec.swings10, rec.model10);
  assert.equal(rec.shared10, rec.model10.filter((s) => rec.swings10.includes(s)).length);
  assert.deepEqual(topRecord("2026-12-14", scored(120))!.random10, rec.random10, "the same day gives the same placebo list");
  assert.notDeepEqual(topRecord("2026-12-15", scored(120))!.random10, rec.random10);
  assert.equal(hashOf("2026-12-14", "S000"), hashOf("2026-12-14", "S000"));
  const some = topRecord("2026-12-14", [...scored(12), { id: "ZZZ", p: 0.99, sd20: null, price: 2 }])!;
  assert.ok(!some.model10.includes("ZZZ"), "a name with no swing reading is in neither list, so the lists share one set");
  assert.equal(topRecord("2026-12-14", [{ id: "A", p: 0.5, sd20: null, price: 1 }]), null);
  // Ties break by symbol.
  const tied = topRecord("d", [{ id: "B", p: 0.5, sd20: 0.1, price: 1 }, { id: "A", p: 0.5, sd20: 0.1, price: 1 }])!;
  assert.deepEqual(tied.model10, ["A", "B"]);
  assert.deepEqual(tied.swings10, ["A", "B"]);
});

test("the largest move in a window needs all ten later closes", () => {
  const days = Array.from({ length: 12 }, (_, i) => `d${String(i).padStart(2, "0")}`);
  const closes = [10, 10.5, 9, 10, 10, 10, 13.1, 10, 10, 10, 10, 20];
  assert.ok(Math.abs(largestMove(days, closes, "d00")! - 0.31) < 1e-9, "the 11th close is outside the window");
  assert.equal(largestMove(days, closes, "d02"), null, "only nine later closes");
  assert.equal(largestMove(days, closes, "zz"), null);
});

test("grading uses explosive4's labels; an unlabelled name is left out and counted", () => {
  const rec = topRecord("2026-12-14", scored(120))!;
  const ids = scored(120).map((r) => r.id);
  const big: Record<string, 0 | 1> = {};
  for (const s of ids) big[s] = rec.model10.slice(0, 4).includes(s) ? 1 : 0;
  delete big[rec.model10[9]];
  const g = gradeTop(rec, ids, big, { [rec.model10[0]]: 0.4, [rec.model10[1]]: 0.3 }, "t");
  assert.equal(g.model10.n, 9);
  assert.equal(g.model10.big, 4);
  assert.equal(g.model10.withCloses, 2);
  assert.ok(Math.abs(g.model10.meanMax! - 0.35) < 1e-12);
  assert.ok(g.unlabelled >= 1);
  assert.equal(g.all.n, 119);
});

test("the tally and its sentence: counts first, no rate under 30 rows, and the registered difference", () => {
  assert.match(tallyLine(null), /starts with the 2026-12-14 session/);
  const mk = (day: string, hits: number, base: number) => {
    const rec = topRecord(day, scored(120))!;
    const ids = scored(120).map((r) => r.id);
    const big: Record<string, 0 | 1> = {};
    for (const s of ids) big[s] = 0;
    rec.model10.slice(0, hits).forEach((s) => (big[s] = 1));
    rec.swings10.filter((s) => !rec.model10.includes(s)).slice(0, base).forEach((s) => (big[s] = 1));
    return { rec, grade: gradeTop(rec, ids, big, {}, "t") };
  };
  const open = topTally([{ rec: topRecord("2026-12-14", scored(120))!, grade: null }], "t");
  assert.match(tallyLine(open), /1 session written since 2026-12-14; none graded yet/);
  const two = topTally([mk("2026-12-14", 3, 1), mk("2026-12-15", 4, 1)], "t");
  assert.equal(two.model10.rows, 20);
  assert.match(tallyLine(two), /Too few to tell: 7 of the model's 20 top-10 rows/);
  const many = topTally([mk("a", 3, 1), mk("b", 4, 1), mk("c", 2, 1), mk("d", 5, 2)], "t");
  assert.equal(many.model10.rows, 40);
  assert.equal(many.model10.big, 14);
  assert.match(tallyLine(many), /35 in 100 moved 25% within 10 sessions \(14 of 40\)/);
  assert.equal(many.d10.sessions, 4);
  assert.ok(many.d10.mean! > 0);
  const small = topTally([{ rec: topRecord("a", scored(MIN_NAMES_10 - 1))!, grade: gradeTop(topRecord("a", scored(MIN_NAMES_10 - 1))!, [], {}, {}, "t") }], "t");
  assert.equal(small.model10.sessions, 0, "a session with too few scored names does not count");
  assert.equal(neweyWestT([1, 1, 1], 9), null);
  assert.ok(neweyWestT([0.1, 0.2, 0.05, 0.15, 0.1, 0.3], 2)! > 2);
});

test("two chances from two tests are never to be subtracted; the shortlist is named as one", () => {
  const line = twoChancesLine(0.61, 0.04)!;
  assert.match(line, /61 in 100 for a 25% move either way/);
  assert.match(line, /4 in 100 for a 25% rise/);
  assert.match(line, /different samples/);
  assert.match(line, /cannot be subtracted: 61 minus 4 is not the chance of a fall/);
  assert.equal(twoChancesLine(0.61, null), null);
  const s = shortlistLine({ universe: { eligible: 3722, shortlist: 150, charted: 111 }, rows: new Array(110) });
  assert.match(s, /top of a shortlist, not of the market/);
  assert.match(s, /scored 110 stocks/);
  assert.match(s, /150 picked from 3,722 eligible/);
  assert.match(shortlistLine({ universe: null, rows: new Array(5) }), /not every stock in the market/);
});

test("fuel and spark: registered before its first session; the top tenth with and without a report, graded on explosive4's labels", () => {
  const e = register.find((x) => x.id === SPARK_ID);
  assert.ok(e);
  assert.ok(String(e!.registered) < SPARK_FIRST_DAY);
  assert.match(String(e!.data), new RegExp(SPARK_FIRST_DAY));
  assert.equal(sparkRecord("d", Array.from({ length: 90 }, (_, i) => ({ id: `A${i}`, p: i / 100, report: false }))), null, "under 10 top names: nothing written");
  const scored = Array.from({ length: 120 }, (_, i) => ({ id: `S${String(i).padStart(3, "0")}`, p: (120 - i) / 200, report: i % 3 === 0 }));
  const rec = sparkRecord("2026-12-15", scored)!;
  assert.equal(rec.n, 120);
  assert.equal(rec.top.length, 12);
  assert.deepEqual(rec.top[0], ["S000", 0.6, 1]);
  assert.equal(rec.top.filter((t) => t[2] === 1).length, 4);
  assert.equal(rec.restWithReport, 40 - 4);
  // Reporting names (i = 0, 3, 6, 9) all move; of the 8 others, one moves; S011 is unlabelled.
  const big: Record<string, 0 | 1> = {};
  for (const [id] of rec.top) big[id] = [0, 3, 6, 9].includes(Number(id.slice(1))) ? 1 : id === "S001" ? 1 : 0;
  delete big.S011;
  const g = gradeSpark(rec, big, "t");
  assert.equal(g.unlabelled, 1);
  assert.equal(g.with.n, 4);
  assert.equal(g.with.big, 4);
  assert.equal(g.without.n, 7);
  assert.equal(g.without.big, 1);
  const eWith = (4 - (0.6 + 0.585 + 0.57 + 0.555)) / 4;
  const pWo = [1, 2, 4, 5, 7, 8, 10].reduce((a, i) => a + (120 - i) / 200, 0);
  assert.ok(Math.abs(g.d! - (eWith - (1 - pWo) / 7)) < 1e-9);
  assert.equal(gradeSpark({ ...rec, top: rec.top.slice(0, 2) }, big, "t").d, null, "under 3 names in a group: the session does not count");
  const t = sparkTally([{ rec, grade: g }, { rec: { ...rec, day: "2026-12-16" }, grade: null }], "now");
  assert.equal(t.written, 2);
  assert.equal(t.graded, 1);
  assert.equal(t.counting, 1);
  assert.equal(t.with.big, 4);
  assert.match(sparkLine(t), /Too few to tell \(1 of 30 sessions count so far\)/);
  assert.match(sparkLine(t), /reporting within 10 sessions: 4 of 4 moved 25% against 2 expected/);
  assert.match(sparkLine(null), new RegExp(`starts with the ${SPARK_FIRST_DAY} session`));
});

test("the plain lines: what the ten are, which way is not known, trust names what passed", () => {
  const l = todayIntroLine({ day: "2026-12-14", shown: true, volWords: "about two thirds", tally: null, testId: "reg" });
  assert.match(l.says, /10 stocks .* 25% or more in the next 10 trading days, from the 2026-12-14 close\./);
  assert.match(l.means, /Which way is not known\. About two thirds of the model's edge/);
  assert.equal(l.trust.kind, "passed-past");
  assert.match(l.trust.phrase, /for the size of the move, not the direction/);
  assert.match(l.trust.line, new RegExp(`starts with the ${TOP_FIRST_DAY} close`));
  assert.equal(todayIntroLine({ day: null, shown: false, volWords: null, tally: null, testId: "reg" }).trust.kind, "failed");
  for (const t of [l.says, l.means]) assert.ok(longestSentence(t).words <= 25, t);
  assert.ok(readingGrade(`${l.says} ${l.means}`) <= 8.5, String(readingGrade(`${l.says} ${l.means}`)));
  assert.match(plainTally(null), /starts with/);
});

// u10explode2 stage a: the risk line is never blank, the counts row, the history ranges.
test("riskState: risks, not read (never blank), or what was looked for", async () => {
  const { riskState, todayCounts, countsLine, historyRangeLine } = await import("./explosive-today.ts");
  const { wilsonRange } = await import("./trade-cost.ts");
  assert.equal(riskState({ risks: ["A", "B"], filingsRead: true }).tone, "risk");
  const u = riskState({ risks: [], filingsRead: false });
  assert.equal(u.tone, "unread");
  assert.match(u.text, /Filings not read yet/);
  assert.match(riskState({ risks: ["Thin trading: about $400K changes hands a day"], filingsRead: false }).text, /^Thin trading.*Filings not read yet/);
  assert.match(riskState({ risks: [], filingsRead: true }).text, /None of the risks the site reads is on file/);
  const c = todayCounts([
    { price: 3, risks: ["x"], filingsRead: true, dollarVol: 5e6 },
    { price: 15, risks: [], filingsRead: false, dollarVol: 4e5 },
  ]);
  assert.deepEqual(c, { n: 2, under10: 1, withRisk: 1, unread: 1, thin: 1 });
  assert.equal(countsLine(c), "2 names · 1 under $10 · 1 with a risk on file · 1 not yet read for risks · 1 trading under $1M a day");
  const line = historyRangeLine({ topTenth: { meanP: 0.232562, rate: 0.230049, n: 11315 }, top10: { rate: 0.5657, dates: 35 }, range: wilsonRange })!;
  assert.match(line, /top tenth of chances averaged 23 in 100 and 23 in 100 of them moved 25% \(11,315 stock-days\)/);
  assert.match(line, /about 57 in 100 times \(95% range 51 to 62, from 350 picks on 35 days; picks on one day move together, so the true range is wider\)/);
  assert.equal(historyRangeLine({ topTenth: null, top10: null, range: wilsonRange }), null);
});
