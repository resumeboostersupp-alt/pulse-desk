// Buying windows, "Why it's here" (src/lib/buying-windows-why.ts) and the 2026-12-07 card fixes: the zone's three
// bands, one status per evidence line, the base-rate sentence, and the trigger checked against real closes.
// Fixtures are the PCT (PureCycle) and SND (Smart Sand) windows of 2026-12-07, closes from Yahoo's daily feed.
//
//   node --experimental-strip-types --test src/lib/buying-windows-why.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { BASE_CLOSES, baseRate, baseUpRate, closeReasons, typicalMove, zoneOf, zoneWords, type Evidence, type Leg } from "./buying-windows.ts";
import { evidenceFor } from "./buying-windows-evidence.ts";
import { armForwardOf, baseWords, below50, contextOf, growthOf, openIndex, squeezeOf, statusLabel, triggerOf, whyLines, type WhyFacts, type WhyInput } from "./buying-windows-why.ts";

// The 60 Yahoo daily closes to 2026-12-07 (rounded to the cent), read 2026-12-07.
const PCT_60 = [5.85, 5.58, 5.52, 5.69, 5.72, 5.67, 5.59, 5.15, 4.86, 5.02, 4.66, 4.43, 4.41, 4.29, 4.39, 4.09, 4.0, 3.8, 3.93, 3.92, 3.6, 3.44, 3.22, 3.19, 3.07, 2.92, 2.93, 2.77, 2.78, 2.77, 2.67, 2.98, 3.17, 3.33, 3.36, 3.25, 3.12, 2.79, 1.88, 1.67, 2.06, 2.13, 2.0, 1.8, 1.71, 1.68, 1.78, 1.82, 1.75, 1.57, 1.62, 1.57, 1.57, 1.62, 1.7, 1.72, 1.77, 1.87, 2.03, 2.06];
const SND_60 = [5.09, 5.17, 5.18, 5.28, 5.38, 5.34, 5.08, 5.07, 5.08, 5.23, 5.25, 5.06, 5.12, 5.16, 5.34, 5.35, 5.32, 5.22, 5.3, 5.28, 5.28, 5.36, 5.26, 5.06, 5.07, 5.12, 5.25, 5.27, 4.75, 4.76, 4.84, 4.97, 4.95, 4.89, 4.84, 4.62, 4.68, 4.37, 3.91, 3.58, 3.95, 4.07, 4.49, 4.58, 4.77, 4.77, 4.72, 4.74, 4.81, 4.65, 4.82, 4.53, 4.51, 4.52, 4.54, 4.61, 4.5, 4.53, 4.62, 4.49];

const evidence = evidenceFor({ "2026-12-02-cheap-stock-jump": { verdict: "passed in part", parts: { passed: ["A on history", "B on history"] } } });
const armB = evidence["cheap-arm-b"] as Evidence;

function legOf(symbol: string, spark: number[]): Leg {
  const move = typicalMove(spark)!;
  const zone = zoneOf(spark[spark.length - 1], move)!;
  return { key: `${symbol}|cheap-arm-b|2026-12-07`, symbol, name: null, kind: "stock", sector: "Industrials", signalId: "cheap-arm-b", opened: "2026-12-07", endsOn: "2027-01-06", zone, lastSeen: "2026-12-07", last: spark[spark.length - 1], lastDay: "2026-12-07", spark, closedOn: null, closedWhy: null, baseR: -0.2437, baseUp: 0.15 };
}

const PCT_FACTS: WhyFacts = {
  triggers: { "cheap-arm-b": { day: "2026-12-07", close: 2.06, ret20: 0.23723723121705453, volumeMultiple: 0.97, rank: 4, group: 797, picked: 79, listed: 12 } },
  growth: { day: "2026-12-03", latestEnd: "2026-09-30", revenue: 2.3e6, yoyLo: -0.22, yoyHi: 0.17, rises: 2, risesLo: 2, risesHi: 3, steps: 4, cash: 184e6, burn: 32e6, runway: 5.75, noBurn: false, news: { count: 0, positive: 0, negative: 0, lean: "none" } },
  context: { fromHigh: -0.78, fromLow: 0.31, dollarVolume20: 4.1e6, volumeTrend: 1.1, shortShare: 0.41, shortDay: "2026-12-07", shareGrowth: 0.04, splitNoCompare: false, offerings365: 1, concernHits: 0, listingNotice: null, chartAt: "2026-12-07T22:00:00Z" },
  squeeze: { day: "2026-12-07", siPctOut: 0.33, daysToCover: 6.2, settlement: "2026-11-14", score: 2.1 },
};
const input = (leg: Leg, facts: WhyFacts | null | undefined, extra: Partial<WhyInput> = {}): WhyInput => ({ leg, evidence: armB, facts, earnings: null, today: "2026-12-07", ...extra });

// ------------------------------------------------------------------ bug 1: the trigger, checked against Yahoo closes

test("PCT: 'strongest 20-session run' is +23.7% from $1.67 on Nov 6, a rebound inside a 65% fall", () => {
  const i = PCT_60.length - 1;
  assert.equal(+(PCT_60[i] / PCT_60[i - 20] - 1).toFixed(3), 0.234); // rounded closes; the stored flag says 0.2372 from unrounded ones
  const lines = whyLines(input(legOf("PCT", PCT_60), PCT_FACTS));
  const t = lines[0];
  assert.equal(t.key, "trigger");
  // The stored rank (4) is among the day's 12 NEW names only (repeats within 19 sessions are dropped before ranking),
  // so it must never be read as "4th of 797": the card says the top tenth it is in, and its place among the new names.
  assert.match(t.text, /^Up 23\.7% over 20 sessions to the Dec 7 close of \$2\.06, in the top tenth \(79\) of the 797 stocks from \$1 to under \$10 that day; 4th strongest of the 12 new names on the list\.$/);
  assert.doesNotMatch(t.text, /of 797 stocks/);
  assert.ok(t.details.some((d) => /exact place among the whole group is not stored/.test(d)));
  assert.ok(t.details.some((d) => /measured from \$1\.67/.test(d)), t.details.join(" | "));
  assert.ok(t.details.some((d) => /60 closes .* −65%: this 20-session run is a rebound inside a longer fall/.test(d)), t.details.join(" | "));
});

test("SND: +25.4% over 20 sessions, 2nd of the new names (top tenth of 797); −12% over the 60 closes, also a rebound", () => {
  const facts: WhyFacts = { triggers: { "cheap-arm-b": { day: "2026-12-07", close: 4.49, ret20: 0.2541899069288436, volumeMultiple: 0.65, rank: 2, group: 797 } } };
  const t = whyLines(input(legOf("SND", SND_60), facts))[0];
  assert.match(t.text, /Up 25\.4% over 20 sessions .* in the top tenth of the 797 stocks .*; 2nd strongest of the new names on the list/);
  assert.ok(t.details.some((d) => /−12%: this 20-session run is a rebound/.test(d)));
});

test("trigger without the stored flag row: worked out from the chart, place on the list 'not read'", () => {
  const t = whyLines(input(legOf("PCT", PCT_60), {}))[0];
  assert.match(t.text, /Up 23\.4% over 20 sessions/);
  assert.match(t.text, /its place on the list: not read/);
  assert.ok(t.details.some((d) => /worked out from the chart's closes/.test(d)));
});

test("openIndex finds the opening close in the chart; null once it has scrolled off", () => {
  const leg = legOf("PCT", PCT_60);
  assert.equal(openIndex(leg), 59);
  assert.equal(openIndex({ ...leg, opened: "2026-12-04" }), 58);
  assert.equal(openIndex({ ...leg, opened: "2026-06-01" }), null);
});

// ------------------------------------------------------------------ bug 2: one honest status

test("one status per evidence line: a part pass never reads 'Passed a registered test' beside '(passed in part)'", () => {
  assert.equal(armB.part, "B on history");
  const s = statusLabel(armB);
  assert.equal(s, "Its part passed (B on history); the test as a whole passed in part");
  assert.doesNotMatch(s, /^Passed a registered test/);
  assert.equal(statusLabel({ verdict: "passed", partPassed: true }), "Passed a registered test");
  assert.equal(statusLabel({ verdict: "passed in part", partPassed: false }), "Its part did not pass (the test passed in part)");
  assert.equal(statusLabel({ verdict: "passed", partPassed: true, afterCost: "failed" }), "Tested: no edge after costs");
  // Rows stored before the part label existed still read honestly.
  assert.equal(statusLabel({ verdict: "passed in part", partPassed: true }), "Its part passed; the test as a whole passed in part");
});

// ------------------------------------------------------------------ bug 3: the base-rate sentence

test("PCT's −24.4% 'usual' is right arithmetic over the 140 kept closes, wrong words ('the year before')", () => {
  // A closes series shaped like PCT's: 140 closes falling about 83%. The mean of the overlapping 20-session simple
  // returns of a stock in a long slide is deeply negative; the old sentence called this "over the year before".
  const closes = Array.from({ length: BASE_CLOSES }, (_, k) => 12 * Math.pow(0.1717, k / (BASE_CLOSES - 1)));
  const r = baseRate(closes, 20)!;
  assert.ok(r < -0.2 && r > -0.3, String(r));
  assert.equal(baseUpRate(closes, 20), 0);
  const w = baseWords({ baseUp: 0.15, baseR: -0.2437, signalId: "cheap-arm-b" }, "stock")!;
  assert.doesNotMatch(w, /year/);
  assert.match(w, /up to 140 daily closes \(about 7 months\)/);
  assert.match(w, /15% of its 20-session stretches rose by more than 0\.5%, and the average stretch was −24\.4% \(the stretches overlap\)/);
  assert.match(w, /recent slide, not a long-run usual/);
  assert.equal(baseWords({ baseUp: null, baseR: null, signalId: "cheap-arm-b" }, "stock"), null);
});

// ------------------------------------------------------------------ bug 5: the zone's three bands

test("PCT zone: $1.84 to $2.17 inside, $2.17 to $2.28 getting stretched, above $2.28 run past", () => {
  const leg = legOf("PCT", PCT_60);
  assert.equal(leg.zone.low.toFixed(2), "1.84");
  assert.equal(leg.zone.top.toFixed(2), "2.17");
  assert.equal(leg.zone.past.toFixed(2), "2.28");
  const w = zoneWords(leg.zone, false);
  assert.equal(w, "$1.84 to $2.17 is inside the window; $2.17 to $2.28 is getting stretched; above $2.28 it has run past and the window closes; below $1.84 it is under the zone (the window stays open).");
  assert.match(zoneWords(leg.zone, true), /below \$1\.84 the breakout has failed and the window closes/);
  assert.deepEqual(closeReasons(leg), ["Jan 6, when the test's horizon ends", "a close above $2.28 (it has run past)", "its test stops passing on the ledger"]);
});

// ------------------------------------------------------------------ the five lines

test("PCT: five labelled lines, from data, no 'buy'", () => {
  const lines = whyLines(input(legOf("PCT", PCT_60), PCT_FACTS, { armForward: { written: 4, graded: 0, jumpRate: null, dropRate: null, status: "collecting", statusNote: "0 of 300 graded flags" } }));
  assert.deepEqual(lines.map((l) => l.label), ["What opened it", "What this signal has done before", "This company, now", "What argues against it", "What would close it"]);
  const all = lines.flatMap((l) => [l.text, ...l.details]).join(" ");
  assert.doesNotMatch(all, /\bbuy\b/i);
  assert.match(lines[1].text, /In 7,763 past flags .*20% jumped 30% within 20 sessions against 12% for any cheap stock; 11% fell 30% against 6%; the typical \(median\) flag returned −0\.6%/);
  assert.ok(lines[1].details.some((d) => /Its own forward record, the final word: 4 flags written, 0 graded \(0 of 300 graded flags\)/.test(d)));
  assert.match(lines[2].text, /^Revenue \$2\.3M in the quarter to Sep 30, between −22% and \+17% on a year earlier \(rose in 2 to 3 of the last 4 quarters\)/);
  assert.match(lines[2].text, /\$184M cash, about 5\.8 quarters at the latest quarter's burn of \$32\.0M/);
  assert.match(lines[2].text, /no earnings date in the next 45 days/);
  assert.ok(lines[2].details.some((d) => /short interest 33% of shares, 6\.2 days to cover \(settled Nov 14\)/.test(d)));
  assert.ok(lines[2].details.some((d) => /−78% from its 52-week high close/.test(d)));
  assert.ok(lines[2].details.some((d) => /Sector or peer move that day: not read/.test(d)));
  // Against: the fall rate first, then the chart below its 50-day average (PCT's 50-close average is about $2.73).
  assert.match(lines[3].text, /11% of flags fell 30% within 20 sessions, against 6% for any cheap stock/);
  const allAgainst = [lines[3].text, ...lines[3].details].join(" ");
  assert.match(allAgainst, /below its 50-day average/);
  assert.match(allAgainst, /1 share-offering paper filed in a year/);
  assert.match(lines[4].text, /^Ends Jan 6 .*\$1\.84 to \$2\.17 is inside the window/);
});

test("SND-like: cash-generating, growing revenue: no runway or falling-revenue risk invented", () => {
  const facts: WhyFacts = {
    triggers: { "cheap-arm-b": { day: "2026-12-07", close: 4.49, ret20: 0.254, volumeMultiple: 0.65, rank: 2, group: 797 } },
    growth: { day: "2026-12-03", latestEnd: "2026-09-30", revenue: 112e6, yoyLo: 0.21, yoyHi: 0.22, rises: 2, steps: 4, cash: 22e6, burn: 0, runway: null, noBurn: true, news: { count: 3, positive: 2, negative: 1, lean: "positive" } },
  };
  const lines = whyLines(input(legOf("SND", SND_60), facts, { earnings: { date: "2027-03-10", confirmed: false } }));
  assert.match(lines[2].text, /Revenue \$112M in the quarter to Sep 30, between \+21% and \+22% on a year earlier \(rose in 2 of the last 4 quarters\); operating cash flow positive \(no burn\), \$22\.0M cash; next earnings Mar 10 \(estimated\)\./);
  assert.ok(lines[2].details.some((d) => /3 headlines naming it in 14 days: 2 lean positive, 1 negative/.test(d)));
  const against = [lines[3].text, ...lines[3].details].join(" ");
  assert.doesNotMatch(against, /Cash covers/);
  assert.doesNotMatch(against, /Revenue fell/);
});

test("missing data says 'not read', never a figure", () => {
  const lines = whyLines(input(legOf("PCT", PCT_60), undefined, { earnings: undefined, evidence: undefined }));
  assert.match(lines[1].text, /not read/);
  assert.match(lines[2].text, /^Revenue: not read; cash runway: not read; next earnings: not read\.$/);
  assert.ok(lines[2].details[0].includes("could not be read"));
  for (const d of lines[2].details.slice(1)) assert.match(d, /not read|–/);
  const none = whyLines(input(legOf("PCT", PCT_60), null));
  assert.doesNotMatch(none[2].details.join(" "), /could not be read/);
});

test("an earnings date inside the window is said to be inside it", () => {
  const lines = whyLines(input(legOf("PCT", PCT_60), {}, { earnings: { date: "2026-12-15", confirmed: true } }));
  assert.match(lines[2].text, /next earnings Dec 15 \(confirmed\), inside the window/);
});

test("a fund or future gets no company figures", () => {
  const lines = whyLines(input(legOf("PCT", PCT_60), {}), "future");
  assert.equal(lines[2].text, "Not a company: no business figures apply.");
});

test("below50: the plain 50-close average", () => {
  const b = below50(PCT_60)!;
  assert.ok(b.below);
  assert.equal(b.avg.toFixed(2), "2.73");
  assert.equal(below50(PCT_60.slice(-49)), null);
});

// ------------------------------------------------------------------ stored rows -> facts

test("row mappers keep only what the lines read, and tolerate strings and missing parts", () => {
  assert.deepEqual(triggerOf("2026-12-07", { close: 2.06, ret20: "0.237", volumeMultiple: 0.97, rank: 4, name: "x" }, 797), { day: "2026-12-07", close: 2.06, ret20: 0.237, volumeMultiple: 0.97, rank: 4, group: 797 });
  assert.equal(triggerOf("2026-12-07", null, 797), null);
  assert.equal(triggerOf("2026-12-07", { rank: 1 }, 0)?.group, null);
  const g = growthOf("2026-12-03", { latestEnd: "2026-09-30", revenue: 1, yoy: 0.1, runway: 2, noBurn: false }, null)!;
  assert.equal(g.yoyLo, 0.1);
  assert.equal(g.news, null);
  assert.equal(growthOf("2026-12-03", null, null), null);
  const c = contextOf({ fromHigh: -0.5, shares: { growth: 0.3, split: { day: null, ratio: "1:10", suspected: true } }, filings: { offerings365: 2, listingNotice: { date: "2026-10-01" } }, concern: { hits: 1 }, readAt: { chart: "2026-12-07T00:00:00Z" } })!;
  assert.equal(c.splitNoCompare, true);
  assert.equal(c.listingNotice, "2026-10-01");
  assert.equal(c.concernHits, 1);
  assert.equal(contextOf(undefined), null);
  assert.deepEqual(squeezeOf({ s: "PCT", siPctOut: 0.3, si: { daysToCover: 6, settlement: "2026-11-14" }, score: 2 }, "2026-12-07"), { day: "2026-12-07", siPctOut: 0.3, daysToCover: 6, settlement: "2026-11-14", score: 2 });
  assert.equal(armForwardOf({ written: 4, graded: 0, status: "collecting", statusNote: "n" })?.written, 4);
});

// ------------------------------------------------------------------ the server's read, against PGLite

test("loadWindowFacts: reads each stored part for the open stocks only; a stock with nothing stored gets empty parts", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const { loadWindowFacts } = await import("./buying-windows.server.ts");
  const sql = await migratedDb();
  const due = "2027-01-06T21:30:00Z";
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('cheap-b', 'PCT', '2026-12-07', ${due}::timestamptz, ${JSON.stringify({ name: "PureCycle", close: 2.06, ret20: 0.2372, volumeMultiple: 0.97, rank: 4 })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('cheap-b', 'PCT', '2026-12-04', ${due}::timestamptz, ${JSON.stringify({ close: 1.87, ret20: 0.1, rank: 30 })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('cheap-base', 'group', '2026-12-07', ${due}::timestamptz, ${JSON.stringify({ members: Array.from({ length: 797 }, (_, k) => [`S${k}`, 2]), raw: { A: 4, B: 79 }, counted: { A: ["W", "X", "Y", "Z"], B: Array.from({ length: 12 }, (_, k) => `B${k}`) } })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('cheap-growth-base', 'group', '2026-12-03', ${due}::timestamptz, ${JSON.stringify({ facts: { PCT: { latestEnd: "2026-09-30", revenue: 2.3e6, yoyLo: -0.22, yoyHi: 0.17, runway: 5.75, cash: 184e6, burn: 32e6, noBurn: false }, ZZZ: { revenue: 1 } }, news: { PCT: { count: 0, net: 0, positive: 0, negative: 0, lean: "none" } } })}::jsonb)`;
  await sql`insert into kv (key, value, at) values ('squeeze-watch', ${JSON.stringify({ day: "2026-12-07", rows: [{ s: "PCT", siPctOut: 0.33, si: { daysToCover: 6.2, settlement: "2026-11-14" }, score: 2.1 }, { s: "ZZZ" }] })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('cheap-tally', ${JSON.stringify({ key: "k", arms: { A: { written: 4, graded: 0 }, B: { written: 9, graded: 0, status: "collecting", statusNote: "0 of 300 graded flags" } } })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('cheap-context-view', ${JSON.stringify({ key: "k", view: { rows: { PCT: { fromHigh: -0.78, fromLow: 0.31, dollarVolume20: 4.1e6, shares: { growth: 0.04 }, filings: { offerings365: 1 } } } } })}::jsonb, now())`;
  const leg = { ...legOf("PCT", PCT_60), kind: "stock" as const };
  const other = { ...legOf("NOPE", SND_60), symbol: "NOPE", signalId: "breakout-htf-stocks" };
  const closed = { ...legOf("OLD", SND_60), symbol: "OLD", closedOn: "2026-12-04", closedWhy: "time" as const };
  const got = await loadWindowFacts(sql, { legs: [leg, other, closed] });
  assert.deepEqual(Object.keys(got.facts).sort(), ["NOPE", "PCT"]);
  assert.deepEqual(got.facts.PCT.triggers, { "cheap-arm-b": { day: "2026-12-07", close: 2.06, ret20: 0.2372, volumeMultiple: 0.97, rank: 4, group: 797, picked: 79, listed: 12 } });
  assert.equal(got.facts.PCT.growth?.runway, 5.75);
  assert.equal(got.facts.PCT.growth?.day, "2026-12-03");
  assert.equal(got.facts.PCT.context?.fromHigh, -0.78);
  assert.equal(got.facts.PCT.squeeze?.daysToCover, 6.2);
  assert.equal(got.facts.NOPE.triggers, undefined);
  assert.equal(got.facts.NOPE.growth, null);
  assert.equal(got.facts.NOPE.context, null);
  assert.equal(got.facts.NOPE.squeeze, null);
  assert.equal(got.armForward["cheap-arm-b"].written, 9);
  assert.deepEqual(got.notes, []);
  // Nothing stored at all: no throw, empty parts, and the lines say "not read".
  const empty = await loadWindowFacts(await migratedDb(), { legs: [leg] });
  assert.deepEqual(empty.facts.PCT, {});
  const lines = whyLines(input(leg, empty.facts.PCT));
  assert.match(lines[2].text, /^Revenue: not read/);
});
