import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  GROWTH_RULE,
  NEGATIVE_WORDS,
  POSITIVE_WORDS,
  ageNote,
  armE,
  armG,
  armN,
  armNFlipped,
  computeFacts,
  gradeBase60,
  gradeFlag60,
  growthDecisionEnd,
  growthDueAt,
  growthGivenUp,
  growthSummary,
  growthTally,
  headlineScore,
  judgeArm,
  judgeN,
  mergeFigures,
  newsLean,
  outcome60,
  parseMoney,
  parseRevenuePage,
  parseStatements,
  parseYahooRss,
  usable,
  type Figures,
  type GrowthBaseAggregate,
  type Judgement,
  type NewsItem,
} from "./cheap-growth.ts";
import type { Obs } from "./cheap-screen.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./cheap-growth-fixtures/${name}`, import.meta.url), "utf8"));
const figsOf = (symbol: string): Figures => mergeFigures(parseStatements(fixture(`nasdaq-statements-${symbol}.json`)), parseRevenuePage(fixture(`nasdaq-revenue-${symbol}.json`)))!;
const close = (a: number | null | undefined, b: number, eps = 1e-6) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} != ${b}`);

test("money strings: commas, minus signs, brackets, cut units, blanks", () => {
  assert.deepEqual(parseMoney("$62,425"), { value: 62425, step: 0 });
  assert.deepEqual(parseMoney("-$45,950"), { value: -45950, step: 0 });
  assert.deepEqual(parseMoney("($1,234)"), { value: -1234, step: 0 });
  assert.deepEqual(parseMoney("(1,234)"), { value: -1234, step: 0 });
  close(parseMoney("($0.11)")!.value, -0.11);
  assert.deepEqual(parseMoney("$44(m)"), { value: 44e6, step: 1e6 });
  const b = parseMoney("$1.5(b)")!;
  close(b.value, 1.5e9, 1);
  close(b.step, 1e8, 1);
  assert.deepEqual(parseMoney("$856,000"), { value: 856000, step: 0 });
  assert.deepEqual(parseMoney("$0"), { value: 0, step: 0 });
  for (const blank of ["--", "", "N/A", "NA", "n/a", null, undefined, 12, "abc", "$1,2x"]) assert.equal(parseMoney(blank), null, String(blank));
});

test("statements: four quarters, oldest first, in dollars", () => {
  const s = parseStatements(fixture("nasdaq-statements-SOUN.json"))!;
  assert.deepEqual(s.map((q) => q.end), ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"]);
  assert.deepEqual(s.map((q) => q.revenue), [55_059_000, 44_195_000, 61_897_000, 62_425_000]);
  assert.equal(s[3].cash, 207_579_000);
  assert.equal(s[3].shortTerm, null, "'--' is missing, not zero");
  assert.equal(s[3].ocf, -36_017_000);
  assert.equal(parseStatements(fixture("nasdaq-statements-none.json")), null);
  assert.equal(parseStatements(null), null);
  assert.equal(parseStatements({ data: {} }), null);
});

test("revenue page: quarters dated by the EPS row, values cut to whole millions", () => {
  const p = parseRevenuePage(fixture("nasdaq-revenue-SOUN.json"));
  const q = Object.fromEntries(p.map((x) => [x.end, x.revenue]));
  assert.deepEqual(q["2025-09-30"], { value: 42e6, step: 1e6 });
  assert.deepEqual(q["2026-06-30"], { value: 61e6, step: 1e6 }, "61,897 thousand is shown as 61: cut, not rounded");
  assert.equal(q["2026-12-31"], undefined, "an empty cell is not a quarter");
  assert.equal(p.length, 11);
  // Under $1 million the page is exact.
  const g = Object.fromEntries(parseRevenuePage(fixture("nasdaq-revenue-PGEN.json")).map((x) => [x.end, x.revenue]));
  assert.deepEqual(g["2025-06-30"], { value: 856000, step: 0 });
  // A fiscal year ending in February: the month labels are wrong; the EPS dates are used.
  const bb = parseRevenuePage(fixture("nasdaq-revenue-BB.json"));
  assert.ok(bb.some((x) => x.end === "2025-08-31" && x.revenue.value === 129e6));
  assert.ok(bb.some((x) => x.end === "2024-02-29"));
  assert.ok(bb.every((x, k) => k === 0 || bb[k - 1].end < x.end), "fiscal quarters in date order");
  assert.deepEqual(parseRevenuePage(fixture("nasdaq-revenue-none.json")), []);
});

test("merge: statements win, the page fills older quarters, units are cross-checked", () => {
  const f = figsOf("SOUN");
  assert.equal(f.unitsChecked, true);
  assert.equal(f.problem, null);
  const q = Object.fromEntries(f.quarters.map((x) => [x.end, x]));
  assert.deepEqual(q["2026-09-30"].revenue, { lo: 62_425_000, hi: 62_425_000 });
  assert.equal(q["2026-09-30"].exact, true);
  assert.deepEqual(q["2025-09-30"].revenue, { lo: 42e6, hi: 43e6 });
  assert.equal(q["2025-09-30"].exact, false);
  assert.equal(mergeFigures(parseStatements(fixture("nasdaq-statements-none.json")), parseRevenuePage(fixture("nasdaq-revenue-none.json"))), null);
  // Statements a thousand times off the page are caught.
  const bad = mergeFigures([{ end: "2026-09-30", revenue: 62_425, cash: 1, shortTerm: null, ocf: 1 }], [{ end: "2026-09-30", revenue: { value: 62e6, step: 1e6 } }])!;
  assert.equal(bad.unitsChecked, false);
  assert.ok(bad.problem);
  assert.equal(usable(computeFacts(bad, "2026-12-02"), bad), false);
  // Exact (under $1 million) page figures are cross-checked too.
  const badSmall = mergeFigures([{ end: "2026-09-30", revenue: 856, cash: 1, shortTerm: null, ocf: 1 }], [{ end: "2026-09-30", revenue: { value: 856000, step: 0 } }])!;
  assert.equal(badSmall.unitsChecked, false);
  const goodSmall = mergeFigures([{ end: "2026-09-30", revenue: 856_000, cash: 1, shortTerm: null, ocf: 1 }], [{ end: "2026-09-30", revenue: { value: 856000, step: 0 } }])!;
  assert.equal(goodSmall.unitsChecked, true);
});

test("facts and arm G from real fixtures", () => {
  const f = computeFacts(figsOf("SOUN"), "2026-12-02")!;
  assert.equal(f.latestEnd, "2026-09-30");
  assert.equal(f.ageDays, 63);
  close(f.yoyLo, 62.425 / 43 - 1);
  close(f.yoyHi, 62.425 / 42 - 1);
  assert.equal(f.rises, 3);
  assert.equal(f.risesLo, 3);
  assert.equal(f.steps, 4);
  assert.equal(f.ttm, 223_576_000);
  assert.equal(f.cash, 207_579_000);
  assert.equal(f.burn, 36_017_000);
  close(f.runway, 207_579 / 36_017);
  assert.equal(f.firstRevenue, false);
  assert.equal(armG(f), "yes");
  assert.equal(armE(f), "no");
  assert.equal(
    growthSummary(f, { count: 5, net: 2, positive: 3, negative: 1, lean: "positive" }),
    "Revenue up 45% to 49% on a year ago, rising in 3 of the last 4 quarters; cash covers about 6 quarters at the current burn; 5 recent headlines, leaning positive.",
  );
  assert.equal(ageNote(f), "Figures for the quarter to 2026-09-30, 63 days old.");

  const p = computeFacts(figsOf("PGEN"), "2026-12-02")!;
  assert.equal(p.rises, 4);
  assert.equal(p.noBurn, true, "operating cash flow was positive");
  assert.equal(p.cash, 14_959_000 + 31_112_000, "cash includes short-term investments");
  assert.equal(armG(p), "yes");
  assert.match(growthSummary(p, null), /no cash burn in the latest quarter; headlines not read\.$/);

  // February year-end: the year-ago quarter is found by date, not by the page's month label.
  const b = computeFacts(figsOf("BB"), "2026-12-02")!;
  assert.equal(b.latestEnd, "2026-08-31");
  assert.equal(b.yearAgo, 129e6);
  assert.ok(b.yoyLo! >= 0.25);
  assert.equal(b.rises, 3);
  assert.equal(armG(b), "yes");
});

test("figures older than 200 days are not used; facts are as of the flag day", () => {
  const figs = figsOf("SOUN");
  assert.equal(usable(computeFacts(figs, "2027-04-18"), figs), true);
  assert.equal(usable(computeFacts(figs, "2027-04-19"), figs), false);
  // On an earlier day the later quarters do not exist yet.
  assert.equal(computeFacts(figs, "2026-07-15")!.latestEnd, "2026-06-30");
});

const handMade = (statements: Array<[string, string, string?, string?]>, page: Array<[string, string]>) =>
  mergeFigures(
    statements.map(([end, rev, cash, ocf]) => ({ end, revenue: parseMoney(rev) ? parseMoney(rev)!.value * 1000 : null, cash: cash ? parseMoney(cash)!.value * 1000 : null, shortTerm: null, ocf: ocf ? parseMoney(ocf)!.value * 1000 : null })),
    page.map(([end, rev]) => ({ end, revenue: parseMoney(rev)! })),
  )!;

test("arm E: first revenue with cash for four quarters; doubling; runway too short", () => {
  const figs = handMade(
    [["2025-12-31", "--"], ["2026-03-31", "$150"], ["2026-06-30", "$400"], ["2026-09-30", "$900", "$20,000", "-$3,000"]],
    [["2025-06-30", "$0"], ["2025-09-30", "$0"], ["2025-12-31", "$0"]],
  );
  const f = computeFacts(figs, "2026-11-20")!;
  assert.equal(f.firstRevenue, true);
  assert.equal(f.ttm, 1_450_000);
  assert.equal(f.rises, 3);
  close(f.runway, 20 / 3);
  assert.equal(armE(f), "yes");
  assert.equal(armG(f), "no");
  assert.match(growthSummary(f, { count: 0, net: 0, positive: 0, negative: 0, lean: "none" }), /^First revenue reported in the last four quarters, rising in 3 of the last 4 quarters; cash covers about 7 quarters at the current burn; no headlines in the last 14 days\.$/);

  // Doubling on a year ago, but only two quarters of cash.
  const thin = handMade(
    [["2025-12-31", "$500"], ["2026-03-31", "$600"], ["2026-06-30", "$700"], ["2026-09-30", "$1,000", "$5,000", "-$2,500"]],
    [["2025-09-30", "$400,000"]],
  );
  const t = computeFacts(thin, "2026-11-20")!;
  close(t.yoy, 1.5);
  assert.equal(armE(t), "no", "runway 2 quarters");
  const rich = handMade(
    [["2025-12-31", "$500"], ["2026-03-31", "$600"], ["2026-06-30", "$700"], ["2026-09-30", "$1,000", "$50,000", "-$2,500"]],
    [["2025-09-30", "$400,000"]],
  );
  assert.equal(armE(computeFacts(rich, "2026-11-20")!), "yes");

  // First revenue where a quarter in the four is not reported at all: read as nil, so E can still be judged.
  const gappy = handMade(
    [["2025-12-31", "--"], ["2026-03-31", "--"], ["2026-06-30", "$400"], ["2026-09-30", "$900", "$20,000", "-$3,000"]],
    [["2025-06-30", "$0"], ["2025-09-30", "$0"]],
  );
  const gf = computeFacts(gappy, "2026-11-20")!;
  assert.equal(gf.firstRevenue, true);
  assert.equal(gf.ttm, 1_300_000);
  assert.equal(armE(gf), "yes");
  assert.equal(armG(gf), "no");
});

test("a cut year-ago figure that straddles the bar leaves the stock unclear, not flagged", () => {
  const figs = handMade(
    [["2025-12-31", "$9,000"], ["2026-03-31", "$9,500"], ["2026-06-30", "$9,800"], ["2026-09-30", "$10,200"]],
    [["2025-09-30", "$8(m)"]],
  );
  const f = computeFacts(figs, "2026-11-20")!;
  assert.ok(f.yoyLo! < 0.25 && f.yoyHi! >= 0.25);
  assert.equal(armG(f), "unclear");
  assert.equal(f.exact, false);
});

test("missing and non-consecutive quarters", () => {
  // A gap of half a year breaks the run: no rises, no trailing four quarters.
  const gap = handMade([["2026-03-31", "$9,000"], ["2026-09-30", "$12,000"]], []);
  const f = computeFacts(gap, "2026-11-20")!;
  assert.equal(f.rises, null);
  assert.equal(f.ttm, null);
  assert.equal(armG(f), "no");
  assert.equal(armE(f), "no");
  assert.match(growthSummary(f, null), /^No year-ago quarter to compare; cash figures missing; headlines not read\.$/);
  assert.equal(computeFacts(handMade([["2026-09-30", "--"]], []), "2026-11-20"), null);
});

const rss = (items: Array<[string, string]>) =>
  `<?xml version="1.0"?><rss><channel>${items.map(([t, d], k) => `<item><title>${t}</title><link>https://finance.yahoo.com/a/${k}</link><pubDate>${d}</pubDate></item>`).join("")}</channel></rss>`;

test("headlines: parsing, the frozen word list, the 14-day window and arm N", () => {
  assert.ok(Object.isFrozen(POSITIVE_WORDS) && Object.isFrozen(NEGATIVE_WORDS));
  assert.equal(POSITIVE_WORDS.length, 53);
  assert.equal(NEGATIVE_WORDS.length, 55);
  // Phrases are matched first and use up their words: no word flips a phrase's meaning or counts twice.
  assert.equal(headlineScore("Acme shares hit record low"), -1);
  assert.equal(headlineScore("Acme posts record loss"), -1);
  assert.equal(headlineScore("Acme narrows loss in third quarter"), 1);
  assert.equal(headlineScore("Acme raises guidance"), 1);
  assert.equal(headlineScore("Acme lowers guidance"), -1);
  assert.equal(headlineScore("Acme hit with court order"), -1);
  assert.equal(headlineScore("Acme stock beaten down"), 0, "beaten is not beat");
  assert.equal(headlineScore("Acme wins Army contract, beats estimates"), 3);
  assert.equal(headlineScore("Acme announces $50 million offering; shares tumble"), -1);
  assert.equal(headlineScore("Acme faces class action over going concern doubt"), -2);
  assert.equal(headlineScore("Acme to present at a conference"), 0);
  const items = parseYahooRss(
    rss([
      ["Acme wins Army contract", "Tue, 01 Dec 2026 17:11:43 +0000"],
      ["Acme wins Army contract", "Tue, 01 Dec 2026 18:00:00 +0000"],
      ["Acme record revenue &amp; strong orders", "Mon, 30 Nov 2026 12:58:00 +0000"],
      ["Acme shares fall after offering", "Fri, 20 Nov 2026 13:00:00 +0000"],
      ["Acme old news, profit", "Mon, 02 Nov 2026 13:00:00 +0000"],
      ["no date", "never"],
    ]),
  );
  assert.equal(items.length, 4, "the repeat and the undated item are dropped");
  assert.equal(items[1].title, "Acme record revenue & strong orders");
  const lean = newsLean(items, "2026-12-02T21:30:00.000Z");
  assert.deepEqual(lean, { count: 3, net: 4, positive: 2, negative: 1, lean: "positive" });
  assert.equal(armN(true, lean), true);
  assert.equal(armN(false, lean), false);
  assert.equal(armNFlipped(true, lean), false);
  assert.equal(armNFlipped(true, newsLean(items, "2026-12-02T21:30:00.000Z", -1)), true);
  assert.equal(armN(true, newsLean(items.slice(0, 2), "2026-12-02T21:30:00.000Z")), false, "two headlines are too few");
  assert.equal(armN(true, null), false);
});

const days = (from: string, n: number, every = 1) => Array.from({ length: n }, (_, k) => new Date(Date.parse(`${from}T00:00:00Z`) + k * every * 86400000).toISOString().slice(0, 10));

test("60-session outcome, due dates and grading", () => {
  assert.equal(growthDueAt("2026-12-02"), "2027-03-07T21:30:00.000Z");
  assert.equal(growthGivenUp("2026-12-02", new Date("2027-07-01T00:00:00Z")), false);
  assert.equal(growthGivenUp("2026-12-02", new Date("2027-07-11T00:00:00Z")), true);
  const flat = Array(60).fill(10);
  assert.equal(outcome60(10, flat.slice(0, 59)), null, "59 closes are not enough");
  assert.deepEqual(outcome60(10, flat), { jump: false, drop: false, ret: 0 });
  const up = [...flat];
  up[59] = 13;
  assert.equal(outcome60(10, up)!.jump, true);
  const late = [...flat, 20];
  assert.equal(outcome60(10, late)!.jump, false, "the 61st close does not count");
  const d = days("2026-12-01", 62);
  const series = new Map([
    ["UP", { days: d, closes: d.map((_, k) => (k === 30 ? 7 : 5)) }],
    ["DN", { days: d, closes: d.map((_, k) => (k === 60 ? 3 : 5)) }],
  ]);
  assert.equal(gradeFlag60(d[0], series.get("UP"))!.jump, true);
  assert.equal(gradeFlag60(d[5], series.get("UP")), null);
  const agg = gradeBase60(d[0], [["UP", 5], ["DN", 5], ["GONE", 5]], series)!;
  assert.equal(agg.n, 2);
  assert.equal(agg.jumps, 1);
  assert.equal(agg.drops, 1);
  assert.equal(agg.missing, 1);
  assert.deepEqual(agg.o.map((o) => o[0]), ["UP", "DN"]);
  assert.equal(gradeBase60(d[5], [["UP", 5]], series), null);
});

test("decision point: 200 graded flags over 120 sessions, or the deadline; once", () => {
  const base = days("2027-01-04", 150);
  const flags = base.flatMap((d) => [d, d]);
  assert.equal(growthDecisionEnd(flags, base, "2027-06-01"), base[119], "200 flags by day 100, but 120 sessions are needed");
  assert.equal(growthDecisionEnd(flags.slice(0, 100), base, "2027-06-01"), null);
  assert.equal(growthDecisionEnd(flags.slice(0, 100), base, "2027-12-31"), "2027-09-27", "deadline less 95 days");
});

function synthetic(edge: boolean): { obs: Obs[]; base: Array<{ day: string; agg: GrowthBaseAggregate }> } {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const base: Array<{ day: string; agg: GrowthBaseAggregate }> = [];
  const obs: Obs[] = [];
  for (const day of days("2027-01-04", 130, 3)) {
    const o: GrowthBaseAggregate["o"] = [];
    for (let k = 0; k < 60; k++) {
      const jump = rnd() < 0.1;
      o.push([`S${k}`, jump ? 1 : 0, rnd() < 0.1 ? 1 : 0, jump ? 0.4 : -0.02]);
    }
    const agg: GrowthBaseAggregate = { n: o.length, jumps: o.filter((x) => x[1]).length, drops: o.filter((x) => x[2]).length, sum: o.reduce((s, x) => s + x[3], 0), rets: o.map((x) => x[3]), missing: 0, o };
    base.push({ day, agg });
    const pick = edge ? o.filter((x) => x[1]).slice(0, 2) : o.slice(0, 2);
    for (const [symbol, j, d, ret] of pick) obs.push({ symbol, day, jump: j === 1, drop: d === 1, ret });
  }
  return { obs, base };
}

test("judging: a real edge passes, no edge does not, too few is VOID, N needs the flipped test to fail", () => {
  const strong = synthetic(true);
  const end = strong.base[strong.base.length - 1].day;
  const j = judgeArm(strong.obs, strong.base, end, 1, 40, 100);
  assert.equal(j.verdict, "PASS", j.note);
  assert.ok(j.placebo!.beaten! >= 0.95);
  assert.equal(j.placebo!.broken, false);
  const none = synthetic(false);
  assert.equal(judgeArm(none.obs, none.base, end, 1, 40, 100).verdict, "NO EDGE");
  assert.equal(judgeArm(strong.obs.slice(0, 79), strong.base, end, 1, 40, 100).verdict, "VOID");
  const nPass: Judgement = { ...j };
  assert.equal(judgeN(nPass, { ...j, verdict: "NO EDGE" }).verdict, "PASS");
  assert.equal(judgeN(nPass, j).verdict, "NO EDGE");
});

test("tally: counts, ages and NOT YET until judged", () => {
  const t = growthTally(
    "G",
    [
      { arm: "G", symbol: "A", day: "2027-01-04", outcome: { jump: true, drop: false, ret: 0.5 }, ageDays: 40 },
      { arm: "G", symbol: "B", day: "2027-01-04", outcome: { jump: false, drop: true, ret: -0.4 }, ageDays: 90 },
      { arm: "G", symbol: "C", day: "2027-01-05", outcome: null, ageDays: 120 },
      { arm: "E", symbol: "D", day: "2027-01-05", outcome: null },
    ],
    ["2027-01-04", "2027-01-05"],
    "2027-02-01",
    null,
  );
  assert.equal(t.written, 3);
  assert.equal(t.graded, 2);
  assert.equal(t.pending, 1);
  assert.equal(t.jumpRate, 0.5);
  assert.equal(t.dropRate, 0.5);
  close(t.avg, 0.05);
  assert.equal(t.ageMedian, 90);
  assert.equal(t.ageMax, 120);
  assert.equal(t.verdict, "NOT YET");
  assert.match(t.statusNote, /2 of 200 graded flags; 2 of 120 sessions/);
  assert.equal(GROWTH_RULE.seBar, 2.4);
});

test("a summary never invents a number it does not have", () => {
  const items: NewsItem[] = [];
  assert.equal(growthSummary(null, newsLean(items, "2026-12-02T21:30:00.000Z")), "No usable revenue figures; no headlines in the last 14 days.");
});
