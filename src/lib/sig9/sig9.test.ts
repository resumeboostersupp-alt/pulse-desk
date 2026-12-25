// sig9 (buy signals and indicators round 9 of 40, 2026-12-25; focus G2 then G4): the buy records' grade paths read in
// one place, the monthly records' words from their first graded month, and the options explorer's unusual-strike rule.
// Pure code, the repository's own files and an in-memory Postgres; no request leaves the machine.
//
//   node --experimental-strip-types --test src/lib/sig9/sig9.test.ts
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gapStats } from "../model-portfolio.ts";
import { marginClause, noCountedHead, portfolioGapText } from "./record-words.ts";
import { isUnusualStrike, UNUSUAL_STRIKE, buildCard } from "../options-card.ts";
import { parseNasdaqChain } from "../options-flow.ts";
import { monthGate, monthAfter, sessionGate } from "./grade-paths.server.ts";
import { sessionAfter } from "../signals/forward.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const pc = (v: number) => `${v >= 0 ? "+" : "-"}${Math.abs(v * 100).toFixed(2)}%`;

// ------------------------------------------------------------------ G2/G4: one scored month has no margin of error

test("one scored month: no 'margin of error of 0.00%' and no '0.0 times', from two months the same words as before", () => {
  const one = gapStats([0.012]);
  assert.equal(one.se, 0, "gapStats' own figure at one month (unchanged: the judged scorer)");
  const t1 = portfolioGapText(one, pc);
  assert.doesNotMatch(t1, /0\.00%|0\.0 times/);
  assert.match(t1, /over 1 month; no margin of error until a second month is scored/);
  assert.equal(marginClause(one), "no margin of error until a second month is scored");
  const three = gapStats([0.01, 0.02, -0.005]);
  assert.equal(portfolioGapText(three, pc), `Average gap ${pc(three.mean)} a month over 3 months, with a margin of error of ${pc(three.se)}; the gap is ${three.t.toFixed(1)} times that margin. `);
  assert.equal(marginClause(three), `${three.t.toFixed(1)} times its margin of error`);
});

test("the Picks record's sentence uses the clause (it printed '0.0 times its margin of error' over '1 months')", () => {
  const src = read("src/components/picks.tsx");
  assert.doesNotMatch(src, /gap\.t\.toFixed\(1\)\} times its margin of error/);
  assert.match(src, /marginClause\(t\.buy\.gap\)/);
  assert.match(src, /marginClause\(t\.avoid\.gap\)/);
  assert.match(src, /over \$\{monthsWord\(t\.buy\.gap\.months\)\}/);
});

test("the model portfolio's head names a scored month written late instead of 'none has been scored yet'", () => {
  assert.match(noCountedHead(0), /none has been scored yet/);
  assert.equal(noCountedHead(1), "1 month scored but written down late (after the next month's first session), so not counted; no counted month has been scored yet.");
  assert.doesNotMatch(noCountedHead(2), /none has been scored/);
});

// ------------------------------------------------------------------ G4: the explorer marks strikes by the card's rule

test("the explorer's unusual strike is the card's: more than 500 and more than 3x open interest", () => {
  assert.deepEqual(UNUSUAL_STRIKE, { volOi: 3, minVolume: 500 });
  assert.equal(isUnusualStrike(500, 100), false, "exactly 500 is not more than 500");
  assert.equal(isUnusualStrike(501, 166), true);
  assert.equal(isUnusualStrike(600, 200), false, "exactly 3x is not more than 3x");
  assert.equal(isUnusualStrike(600, 0), true, "no open interest yet: any volume above 500");
  assert.equal(isUnusualStrike(9000, null), false, "open interest not read");
  const ex = read("src/lib/options-explorer.ts");
  assert.match(ex, /const rule = isUnusualStrike\(c\.volume, c\.openInterest\);/);
  assert.doesNotMatch(ex, /Math\.max\(c\.openInterest, 1\)/);
  assert.doesNotMatch(read("src/components/options-explorer.tsx"), /volume at least \{UNUSUAL_STRIKE/i);
});

test("the card's put/call by open interest still reads Nasdaq's '--' as none open (kept; the 80% rule would blank SOFI)", () => {
  const all = JSON.parse(read("src/lib/__fixtures__/nasdaq-option-chain-SOFI-all-2026-12-06.json"));
  const chain = parseNasdaqChain(all, "SOFI")!;
  const live = chain.contracts.filter((c) => !(c.expiry < "2026-12-04"));
  const share = live.filter((c) => c.openInterest != null).length / live.length;
  assert.ok(share > 0.79 && share < 0.8, `share with a figure ${share}`);
  const card = buildCard({ chain, today: "2026-12-04", ivHistory: [], prevOi: null, prevOiDay: null, prevSkew: null, earnings: null });
  assert.ok(card.ratios.pcOi != null && card.ratios.pcOi > 0);
  assert.equal(card.ratios.pcOi, Math.round((card.ratios.putOi / card.ratios.callOi) * 1000) / 1000);
});

test("sig10: the explorer's put/call by open interest reads Nasdaq's '--' as the card does, so their totals agree on SOFI", async () => {
  const { expiryStats } = await import("../options-explorer.ts");
  const all = JSON.parse(read("src/lib/__fixtures__/nasdaq-option-chain-SOFI-all-2026-12-06.json"));
  const chain = parseNasdaqChain(all, "SOFI")!;
  const card = buildCard({ chain, today: "2026-12-04", ivHistory: [], prevOi: null, prevOiDay: null, prevSkew: null, earnings: null });
  const stats = expiryStats(chain.contracts, chain.spot ?? 30, "2026-12-04", 0.04);
  // Before: every expiry under 80% with a figure read "not enough open-interest data" (callOi null).
  assert.ok(stats.every((x) => x.callOi != null && x.putOi != null), "no expiry blanked");
  assert.ok(stats.some((x) => x.oiCoverage < 0.8), "the fixture holds an expiry the 80% rule blanked");
  assert.equal(stats.reduce((a, x) => a + x.callOi!, 0), card.ratios.callOi);
  assert.equal(stats.reduce((a, x) => a + x.putOi!, 0), card.ratios.putOi);
});

// ------------------------------------------------------------------ G2: the grade gates, pure

test("session gates in the graders' order; month gates from the next month-end", () => {
  const g = (o: Partial<Parameters<typeof sessionGate>[0]>) => sessionGate({ graded: false, horizonDay: "2026-12-30", stored: "2026-12-30", decided: 1, names: 10, spy: [600, 610], ...o });
  assert.equal(g({ graded: true }), "already graded");
  assert.equal(g({ stored: "2026-12-29" }), "horizon close not stored");
  assert.equal(g({ stored: null }), "horizon close not stored");
  assert.equal(g({ decided: 0.9 }), "waits for 95% of the names");
  assert.equal(g({ decided: 0.9, stored: "2027-01-05" }), "would grade", "3 sessions' wait passed");
  assert.equal(g({ spy: [600, null] }), "no SPY close");
  assert.equal(g({}), "would grade");
  assert.equal(sessionAfter("2026-12-22", 5), "2026-12-30");
  assert.equal(sessionAfter("2026-12-24", 20), "2027-01-26");
  assert.equal(monthAfter("2026-12"), "2027-01");
  const dec = monthGate({ month: "2026-12", graded: false, returnsStored: false });
  assert.deepEqual(dec, { state: "waits for the next month-end", stepFrom: "2027-02-01T00:00:00.000Z", stepBy: "2027-02-01T13:30:00.000Z" });
  assert.equal(monthGate({ month: "2026-11", graded: false, returnsStored: true }).state, "would grade at the next step");
});

// ------------------------------------------------------------------ G2: the five paths on an in-memory store

test("gradePaths on PGlite: each record's next grade and state, written nowhere; Opportunities prints the grade it would write", async () => {
  const { migratedDb } = await import("../test-pglite.ts");
  const sql = await migratedDb();
  const put = (kind: string, subject: string, slot: string, detail: unknown, made = "2026-12-23T05:00:00Z") =>
    sql`insert into estimates (kind, subject, slot, made_at, due_at, detail) values (${kind}, ${subject}, ${slot}, ${made}::timestamptz, now(), ${JSON.stringify(detail)}::jsonb)`;
  await put("screener4-best-day", "stocks", "2026-12-22", { day: "2026-12-22", top: [["AAA", "b", 2, 10], ["BBB", "b", 2, 20]], pool: [["AAA", 10], ["BBB", 20]] });
  await put("screener3-opps-day", "stocks", "2026-12-21", { rows: [["AAA", 2, "ri", 10, "liquid"], ["BBB", 1, "r", 20, "liquid"], ["CCC", 1, "r", 30, "liquid"]] });
  await put("value1-month", "stocks", "2026-12", { day: "2026-12-18", horizonDay: "2027-03-23" });
  await put("model-portfolio", "holdings", "2026-11", { weights: [] }, "2026-12-02T19:33:21Z");
  await put("picks-list", "buy", "2026-12", { side: "buy" }, "2027-01-02T00:10:00Z");
  await sql`insert into kv (key, value, at) values ('day-quotes', ${JSON.stringify({ day: "2026-12-24" })}::jsonb, now()), ('model-portfolio-month', ${JSON.stringify({ from: "2026-10", to: "2026-11" })}::jsonb, now())`;
  await sql`insert into closes_daily (symbol, day, close) values ('SPY', '2026-12-24', 600)`;
  const { gradePaths } = await import("./grade-paths.server.ts");
  const deps = {
    closesFor: async (syms: readonly string[]) => new Map(syms.map((s) => [s, [10, s === "CCC" ? null : 11] as [number, number | null]])),
    spyFor: async (days: readonly string[]) => new Map(days.map((d, i) => [d, i ? 606 : 600])),
  };
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const a = await gradePaths(sql, deps);
  assert.equal(a.spyStored, "2026-12-24");
  assert.deepEqual(a.bestBuys.map((r) => [r.day, r.horizonDay, r.state]), [["2026-12-22", "2026-12-30", "horizon close not stored"]]);
  assert.deepEqual(a.opportunities.map((r) => [r.day, r.horizonDay, r.state]), [["2026-12-21", "2027-01-21", "horizon close not stored"]]);
  assert.deepEqual(a.undervalued.map((r) => [r.month, r.horizonDay, r.state]), [["2026-12", "2027-03-23", "horizon session not reached"]]);
  assert.deepEqual(a.portfolio.map((r) => [r.month, r.counted, r.state]), [["2026-11", false, "waits for the next month-end"]]);
  assert.deepEqual(a.picks.map((r) => [r.month, r.state, r.stepFrom, r.stepBy]), [["2026-12", "waits for the next month-end", "2027-02-01T00:00:00.000Z", "2027-02-01T13:30:00.000Z"]]);
  assert.match(a.note, /Best buys: next 5-session grade 2026-12-30 \(horizon close not stored\)/);
  // Later: SPY stored through the Opportunities horizon, two of three names labelled (67%), then the 3-session wait.
  await sql`insert into closes_daily (symbol, day, close) values ('SPY', '2027-01-21', 606), ('SPY', '2027-01-26', 607)`;
  const b = await gradePaths(sql, deps);
  assert.equal(b.opportunities[0].state, "would grade", "3 sessions past 01-21: graded as it stands");
  assert.equal(b.opportunities[0].decided, 0.667);
  const w = b.opportunities[0].wouldGrade as { read: number; unlabelled: number; spy: number };
  assert.equal(w.unlabelled, 1);
  assert.ok(Math.abs(w.spy - 0.01) < 1e-9);
  assert.equal(b.bestBuys[0].state, "would grade");
  const after = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  assert.equal(after[0].n, before[0].n, "nothing written");
  assert.doesNotMatch(read("src/lib/sig9/grade-paths.server.ts").split("export async function gradePaths")[1], /insert into|update estimates|delete from|update kv/i);
  assert.match(read("src/lib/sig4/best-first-grade.server.ts"), /sig9\/grade-paths\.server\.ts"\)\)\.gradePaths\(sql\)/);
});
