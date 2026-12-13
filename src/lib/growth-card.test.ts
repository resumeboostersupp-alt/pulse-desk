// The growth card for any stock (under10all, 2026-12-12): the one row builder, the range's own test badge, which test
// group a card is read against, the one-line reason when a company has no card, the two-line summary, and the queue of
// asked-for companies with its place at the front of the SEC step's order.
//
//   node --experimental-strip-types --test src/lib/growth-card.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CARD_QUEUE_DAYS, CARD_QUEUE_MAX, STALE_QUARTER_DAYS, isStaleQuarter, quarterAgeDays, whyStale, businessLine, cardRow, cardSymbol, cleanQueue, queueAdd, queueOrder, smallFor, whyNoCard, type CardRow } from "./growth-card.ts";
import { computeFacts, type Facts, type QuarterFig } from "./cheap-growth.ts";
import { conflictNote, outlook, readingsDisagree } from "./revgrowth-card.ts";
import { revgrowthResults, revgrowthA, revgrowthC } from "./revgrowth-results.ts";
import { revgrowthNotRun } from "./revgrowth-not-run.fixture.ts";
import { secFigsOrder } from "./sec-figures.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ENDS = ["2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const quarters = (vals: number[]): QuarterFig[] => vals.map((v, i) => ({ end: ENDS[ENDS.length - vals.length + i], revenue: { lo: v, hi: v }, exact: true }));
const STEADY = quarters([40e6, 42e6, 44e6, 46e6, 48e6, 50e6, 53e6, 56e6]);
const flows = STEADY.map((q, i) => ({ end: q.end, cash: 30e6, shortTerm: null, ocf: i === 7 ? -5e6 : -4e6, grossProfit: (q.revenue as { lo: number }).lo * 0.4 }));
const factsOf = (qs: QuarterFig[]): Facts => computeFacts({ quarters: qs, balance: { end: qs[qs.length - 1].end, cash: 30e6, shortTerm: null, ocf: -5e6 }, unitsChecked: null, problem: null }, "2026-12-12") as Facts;
const row = (qs: QuarterFig[] = STEADY, small = true): CardRow =>
  cardRow({ symbol: "MADE", name: "Made Up Corp", close: 4.2, counted: true, facts: factsOf(qs), lean: null, quarters: qs, flows, shares: { growth: 0.12, now: 1.12e8, nowAsOf: "2026-09-30", yearAgoAsOf: "2025-09-30" }, news: null, evidence: null, doubts: [], results: revgrowthResults, small });

test("the results file is as the brief says: the next-quarter range passed, the keeps-growing chance did not", () => {
  assert.equal(revgrowthResults.status, "scored");
  assert.equal(revgrowthC.verdict, "passed");
  assert.equal(revgrowthC.smallVerdict, "passed");
  assert.equal(revgrowthA.verdict, "did not pass");
  assert.equal(revgrowthA.smallVerdict, "did not pass");
});

test("one builder: a card's row carries the summary, the trend parts and the outlook line", () => {
  const r = row();
  assert.equal(r.symbol, "MADE");
  assert.match(r.summary, /^Revenue up 22% on a year ago, rising in 4 of the last 4 quarters; cash covers about 6 quarters at the current burn; headlines not read\.$/);
  assert.equal(r.trend?.bars.length, 8);
  assert.equal(r.trend?.margins.length, 8);
  assert.equal(r.trend?.dilution?.note, "shares +12% in a year");
  assert.equal(r.outlook?.cls, "ok");
  assert.equal(r.facts?.latestEnd, "2026-09-30");
  assert.equal(r.ageNote, "Figures for the quarter to 2026-09-30, 73 days old.");
  const doubted = cardRow({ symbol: "MADE", name: "Made Up Corp", close: 4.2, counted: true, facts: factsOf(STEADY), lean: null, quarters: STEADY, flows, shares: null, news: null, evidence: null, doubts: ["a quarter is missing"], results: revgrowthResults, small: true });
  assert.match(doubted.summary, /^Caution, the source's figures look unreliable: a quarter is missing\. As the source shows them: Revenue up 22%/);
});

test("the card builder gives the Under $10 lists the row their own loader built before (a saved list row, rebuilt)", () => {
  // A row from the saved Under $10 copy: rebuilding it from its own stored parts gives the same sentence and bars.
  type Saved = { symbol: string; name: string; close: number; summary: string; counted: boolean; facts: Facts; quarters: QuarterFig[]; lean: CardRow["lean"]; trend: NonNullable<CardRow["trend"]> };
  let saved: Saved | null = null;
  const walk = (o: unknown) => {
    if (saved || !o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    const r = o as Record<string, unknown>;
    if (typeof r.symbol === "string" && Array.isArray(r.quarters) && r.facts && r.trend && typeof r.summary === "string" && !/Caution/.test(r.summary)) { saved = r as unknown as Saved; return; }
    Object.values(r).forEach(walk);
  };
  walk(JSON.parse(readFileSync(`${root}public/snapshots/under-10.json`, "utf8")));
  assert.ok(saved, "the saved copy holds a growth row");
  const s = saved as Saved;
  const again = cardRow({ symbol: s.symbol, name: s.name, close: s.close, counted: s.counted, facts: s.facts, lean: s.lean ?? null, quarters: s.quarters, flows: [], shares: null, news: null, evidence: null, doubts: [], results: revgrowthNotRun, small: true });
  assert.deepEqual(again.trend?.bars, s.trend.bars);
  assert.deepEqual(again.trend?.accel, s.trend.accel);
  assert.equal(again.facts, s.facts);
  assert.equal(again.quarters, s.quarters);
});

test("the range has its own badge: passed, while the chance keeps did not pass", () => {
  const o = row().outlook!;
  assert.equal(o.badge, "did not pass", "the keeps-growing chance did not pass on small filers");
  assert.match(o.verdict, /^model leans: /, "no firm words without a pass");
  assert.equal(o.firm, false);
  assert.ok(o.chance && /in 100 that next quarter beats a year ago/.test(o.chance));
  assert.ok(o.range && /^next quarter's revenue against the same quarter a year ago: [+−]?\d+% to [+−]?\d+%$/.test(o.range), o.range ?? "");
  assert.equal(o.conflict ?? null, null, "a steady grower's chance and range agree");
  assert.equal(o.rangeBadge, "passed");
  assert.match(o.rangeBadgeTitle ?? "", /passed its own registered test on small companies/);
  // Read against all filers the labels are the all-filer verdicts, the same two.
  const all = row(STEADY, false).outlook!;
  assert.equal(all.badge, "did not pass");
  assert.equal(all.rangeBadge, "passed");
  assert.match(all.rangeBadgeTitle ?? "", /on all companies/);
});

test("no range badge where no range is shown: before the history is scored, and for lumpy or too-few rows", () => {
  const notRun = outlook({ quarters: STEADY, results: revgrowthNotRun });
  assert.equal(notRun.range, null);
  assert.equal(notRun.rangeBadge ?? null, null);
  const few = row(quarters([5e6, 6e6, 7e6])).outlook!;
  assert.equal(few.cls, "too-few");
  assert.equal(few.rangeBadge ?? null, null);
  const lumpy = row(quarters([2e6, 2e6, 2e6, 0.2e6, 2e6, 2e6, 2e6, 60e6])).outlook!;
  assert.notEqual(lumpy.cls, "ok");
  assert.equal(lumpy.range, null);
  assert.equal(lumpy.rangeBadge ?? null, null);
});

test("which results a card is read against: under $10, or under $100 million of revenue, is small", () => {
  assert.equal(smallFor(4.2, 900e6), true);
  assert.equal(smallFor(42, 60e6), true);
  assert.equal(smallFor(42, 900e6), false);
  assert.equal(smallFor(null, 900e6), false);
  assert.equal(smallFor(42, null), true, "no four quarters to add up: read as small");
  assert.equal(smallFor(0, 900e6), false, "a price of zero is not a price");
});

test("a stock without usable quarters says why in one line", () => {
  const kept = (over: Partial<{ read: boolean; onSecList: boolean; ok: boolean; quarters: number; years: number }> = {}) => ({ read: true, onSecList: true, ok: true, quarters: 0, years: 0, ...over });
  const fund = whyNoCard({ symbol: "SPY", listed: { kind: "s", etf: true }, kept: kept({ read: false }) });
  assert.deepEqual([fund.status, /is a fund/.test(fund.why)], ["no-quarters", true]);
  assert.match(whyNoCard({ symbol: "ABCW", listed: { kind: "w", etf: false }, kept: kept() }).why, /is a warrant/);
  const unread = whyNoCard({ symbol: "NEWCO", listed: { kind: "s", etf: false }, kept: kept({ read: false }) });
  assert.equal(unread.status, "unread");
  assert.match(unread.why, /^Figures being fetched/);
  assert.match(unread.why, /nothing is fetched from your browser/);
  assert.match(whyNoCard({ symbol: "XYZ", listed: null, kept: kept({ onSecList: false }) }).why, /Not on the SEC's list/);
  const foreign = whyNoCard({ symbol: "ADRX", listed: { kind: "a", etf: false }, kept: kept({ years: 3 }) });
  assert.equal(foreign.status, "no-quarters");
  assert.match(foreign.why, /20-F or 40-F/);
  assert.equal(whyNoCard({ symbol: "ERR", listed: null, kept: kept({ ok: false }) }).status, "unread");
  assert.match(whyNoCard({ symbol: "IPO", listed: { kind: "s", etf: false }, kept: kept() }).why, /new listing .* or a foreign company on forms 20-F and 6-K/);
});

test("the summary's second line: the latest quarter, the runway and the share count", () => {
  assert.equal(businessLine(row()), "Latest quarter (to 2026-09-30) revenue $56M, up 22% on a year ago · cash covers about 6 quarters at the latest quarter's burn · shares +12% in a year.");
  const jump = row(quarters([1.2e6, 1.2e6, 1.2e6, 1.2e6, 1.2e6, 1.2e6, 1.2e6, 40e6]));
  assert.match(businessLine(jump), /more than 10 times a year ago/);
  assert.equal(businessLine({ facts: null, trend: undefined }), "No revenue figure on file.");
});

test("the queue of asked-for companies: oldest ask first, no duplicates, bounded, stale asks dropped", () => {
  const now = Date.parse("2026-12-12T15:00:00Z");
  assert.equal(cardSymbol(" brk.b "), "BRK-B");
  assert.equal(cardSymbol("ECVT"), "ECVT");
  assert.equal(cardSymbol("BTC-USD"), null);
  assert.equal(cardSymbol("../x"), null);
  let q = cleanQueue({ OLD: now - (CARD_QUEUE_DAYS + 1) * 86_400_000, AAA: now - 5000, "bad sym": now, BBB: "x", FUT: now + 86_400_000 }, now);
  assert.deepEqual(q, { AAA: now - 5000 });
  const a = queueAdd(q, "ZZZ", now);
  assert.deepEqual([a.added, a.waiting], [true, true]);
  q = a.queue;
  const again = queueAdd(q, "AAA", now + 1);
  assert.deepEqual([again.added, again.waiting, again.queue.AAA], [false, true, now - 5000], "an ask keeps its place");
  assert.deepEqual(queueOrder({ ...q, MMM: now - 5000 }), ["AAA", "MMM", "ZZZ"]);
  const full = Object.fromEntries(Array.from({ length: CARD_QUEUE_MAX }, (_, i) => [`S${i}`, now]));
  assert.deepEqual([queueAdd(full, "LATE", now).added, queueAdd(full, "LATE", now).waiting], [false, false]);
  assert.deepEqual(cleanQueue(null, now), {});
  assert.deepEqual(cleanQueue([1, 2], now), {});
});

test("asked-for companies are read before the cards, the lists and the rest, in the order asked", () => {
  const now = Date.parse("2026-12-12T15:00:00Z");
  const day = 86_400_000;
  const readAt = new Map([["FRESH", { at: now - day / 2, ok: true }], ["OLDASK", { at: now - 3 * day, ok: true }], ["CHEAP", { at: now - 2 * day, ok: true }], ["BIG", { at: now - 30 * day, ok: true }]]);
  const asked = ["NEVER", "OLDASK", "FRESH"];
  const cards = { cheap: new Set(["CHEAP", ...asked]), settled: new Set<string>() };
  // FRESH's copy is under a day old, so a read would fetch nothing: it waits (and stays asked).
  assert.deepEqual(secFigsOrder([...asked, "CHEAP", "LISTED"], ["BIG"], readAt, now, cards, new Set(asked)), ["NEVER", "OLDASK", "CHEAP", "LISTED", "BIG"]);
  // Without asks the order is as it was.
  assert.deepEqual(secFigsOrder(["CHEAP", "LISTED"], ["BIG"], readAt, now, { cheap: new Set(["CHEAP"]), settled: new Set<string>() }), ["CHEAP", "LISTED", "BIG"]);
});

test("a seasonal company whose chance and range point opposite ways is told so, with the basis and which one passed", () => {
  // Apple's shape (owner 2026-12-12): a holiday quarter far above the others, about 8% up on a year ago.
  const seasonal = quarters([119.6e9, 90.8e9, 85.8e9, 94.9e9, 124.3e9, 95.4e9, 94.0e9, 102.5e9]);
  const o = outlook({ quarters: seasonal, results: revgrowthResults, small: false });
  assert.equal(o.cls, "ok");
  const e = o.estimate;
  assert.ok(e.pGrow != null && e.pGrow >= 0.6 && e.next && e.next[1] < 0, "the two models disagree on this shape: that is the case being labelled");
  assert.equal(readingsDisagree(e), true);
  // Both are on one basis, and each says so.
  assert.match(o.chance ?? "", /in 100 that next quarter beats a year ago/);
  assert.match(o.range ?? "", /^next quarter's revenue against the same quarter a year ago: −\d+% to \+\d+%$/);
  assert.match(o.conflict ?? "", /^These two readings disagree: the chance says next quarter is more likely than not above the same quarter a year ago, while the middle of the range \(−\d+%\) is below it\. They are two separate estimates of the same thing, each with its own test\. The range passed its test and the chance did not, so the range is the better-tested of the two\./);
  assert.match(o.conflict ?? "", /pulled down by the latest quarter being \d+% below the quarter next quarter is compared with/);
  // No figure moved: the note is words only.
  assert.deepEqual(outlook({ quarters: seasonal, results: revgrowthResults, small: false }).estimate.next, e.next);
  // Agreement, a missing part, or a hair's difference gets no note.
  assert.equal(conflictNote({ pGrow: 0.84, next: [0.02, 0.08, 0.15], x: null }, "did not pass", "passed"), null);
  assert.equal(conflictNote({ pGrow: 0.55, next: [-0.1, -0.01, 0.1], x: null }, "did not pass", "passed"), null);
  assert.equal(conflictNote({ pGrow: null, next: [-0.1, -0.05, 0.1], x: null }, "untested", "passed"), null);
  assert.match(conflictNote({ pGrow: 0.3, next: [-0.02, 0.06, 0.2], x: null }, "passed", "did not pass") ?? "", /more likely than not below .* is above it\. .* The chance passed its test and the range did not/);
  assert.match(conflictNote({ pGrow: 0.3, next: [-0.02, 0.06, 0.2], x: null }, "untested", "untested") ?? "", /Neither has passed its test\.$/);
});

test("a quarter older than about 200 days is never the latest quarter", () => {
  assert.equal(STALE_QUARTER_DAYS, 200);
  assert.equal(quarterAgeDays("2026-09-30", "2026-12-12"), 73);
  assert.equal(isStaleQuarter("2026-09-30", "2026-12-12"), false);
  // A September quarter is still a quarterly filer's newest in late March, before its yearly report.
  assert.equal(isStaleQuarter("2026-09-30", "2027-03-31"), false);
  assert.equal(isStaleQuarter("2026-03-31", "2026-12-12"), true);
  assert.equal(isStaleQuarter("2014-06-30", "2026-12-12"), true);
  assert.equal(isStaleQuarter(null, "2026-12-12"), false);
  assert.equal(whyStale("2014-06-30", true), "No recent quarterly figures: the last quarter on file ended 2014-06-30; this company files yearly (a foreign company on form 20-F or 40-F reports no quarters to the SEC). Its yearly figures are under Company figures. No revenue growth, cash burn or runway is read from a quarter that old.");
  assert.match(whyStale("2025-06-30", false), /ended 2025-06-30; nothing newer has been filed with the SEC in a form the site reads\. No revenue growth, cash burn or runway/);
});
