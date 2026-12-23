// sig2 (2026-12-23, signals audit round 2 of 20): tests of this round's fixes. No network: every fetch throws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { nextSession, previousSession } from "../nyse-calendar.ts";

globalThis.fetch = (async (u: unknown) => {
  throw new Error(`sig2 test: no real request (${String(u).slice(0, 80)})`);
}) as typeof fetch;
aliasImports();

const SP = await import("./pack-splits.ts");

function sessionsFrom(day: string, n: number): string[] {
  const out = [day];
  for (let i = 1; i < n; i++) out.push(nextSession(out[out.length - 1]));
  return out;
}

test("splits: a split after the session and on or before the horizon day leaves the name unlabelled; others are kept", () => {
  const sp = [{ day: "2026-12-29", factor: 0.1 }];
  assert.equal(SP.splitBetween(sp, "2026-12-22", "2026-12-29"), true);
  assert.equal(SP.splitBetween(sp, "2026-12-29", "2027-01-05"), false, "a split on the session itself is already in its close");
  assert.equal(SP.splitBetween(sp, "2026-12-22", "2026-12-28"), false);
  assert.equal(SP.splitBetween([{ day: "2026-12-29", factor: 1 }], "2026-12-22", "2027-01-05"), false);
  assert.equal(SP.splitBetween([{ day: "bad", factor: 2 }], "2026-12-22", "2027-01-05"), false);
  // Before: a 1-for-10 reverse split read as a +900% label; after: no label, named.
  const closes = new Map<string, [number | null, number | null]>([["REV", [2, 20]], ["OK", [10, 11]]]);
  const before = closes.get("REV")!;
  assert.equal(Math.round((before[1]! / before[0]! - 1) * 100), 900);
  const got = SP.dropSplitLabels(closes, new Map([["REV", sp]]), "2026-12-22", "2027-01-05");
  assert.deepEqual(got.closes.get("REV"), [2, null]);
  assert.deepEqual(got.closes.get("OK"), [10, 11]);
  assert.deepEqual(got.split, ["REV"]);
  assert.equal(SP.decidedShare(["REV", "OK"], got.closes, got.split), 1);
  assert.equal(SP.decidedShare(["REV", "OK"], got.closes, []), 0.5);
});

test("splits: both stores are read (Marketstack by its own spelling or the queue's, Yahoo's list), only inside the window", async () => {
  const sql = await migratedDb();
  const { storedSplits } = await import("./pack-splits.server.ts");
  await sql`insert into marketstack_splits (symbol, day, factor) values ('BRK.B', '2026-12-29', 0.1), ('OLD', '2026-01-05', 2)`;
  await sql`insert into dividend_profiles (symbol, splits) values ('YHO', ${JSON.stringify([{ day: "2026-12-30", ratio: 4 }, { day: "2025-06-01", ratio: 2 }])}::jsonb)`;
  const got = await storedSplits(sql, ["BRK-B", "YHO", "OLD", "NONE"], "2026-12-22", "2027-01-20");
  assert.deepEqual(got.get("BRK-B"), [{ day: "2026-12-29", factor: 0.1 }]);
  assert.deepEqual(got.get("YHO"), [{ day: "2026-12-30", factor: 4 }]);
  assert.equal(got.has("OLD"), false);
  assert.equal(got.has("NONE"), false);
});

test("unlabelled names: the excess to the last stored close after cost is read; a name with no close after the session is not", async () => {
  const { unlabelledLast, unlabelledWords } = await import("./unlabelled.ts");
  const { unlabelledOf } = await import("../screener-opps.ts");
  const spy = new Map([["2026-12-22", 100], ["2027-01-08", 101]]);
  const last = new Map<string, readonly [string, number]>([["GONE", ["2027-01-08", 5]]]);
  const rows = unlabelledLast([["GONE", 10], ["NOROW", 10]], last, spy, "2026-12-22", (c) => (c < 5 ? 0.01 : 0.005));
  assert.deepEqual(rows, [["GONE", "2027-01-08", -0.515]]);
  assert.equal(unlabelledWords(null), "");
  const u = unlabelledOf([{ unlabelled: 3, splitUnlabelled: ["REV"], unlabelledLast: rows }, { unlabelled: 0 }]);
  assert.deepEqual(u, { n: 3, split: 1, last: 1, mean: -0.515 });
  assert.equal(unlabelledWords(u), "Not in the hit rate: 2 names with no close on the horizon day (to their last stored close: −51.50% vs SPY after costs, 1 read); 1 left out at a split.");
});

test("FINRA short volume (sig-12 script): z uses the stock's own 60 sessions before t, deciles need 100 names, weeks are ISO weeks", async () => {
  // Imported by a computed URL so the typecheck does not follow it into the script and the squeeze loader it reads.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const S: any = await import(String(new URL("../../../scripts/backtest-sig12-shortvol.mjs", import.meta.url)));
  assert.equal(S.isoWeek("2024-12-30"), "2025-W01");
  assert.equal(S.isoWeek("2023-01-01"), "2022-W52");
  assert.equal(S.isoWeek("2021-01-04"), "2021-W01");
  // 61 sessions: shares alternate 0.4 / 0.6 for 60, then 0.9 on the 61st.
  const days = sessionsFrom("2026-01-02", 61);
  const sv = new Map(days.map((d, i) => [d, { AAA: i === 60 ? [90, 100] : [i % 2 ? 60 : 40, 100] }]));
  const z = S.zScores(["AAA"], days, sv).get("AAA");
  assert.equal(z.size, 1);
  assert.ok(Math.abs(z.get(days[60]) - (0.9 - 0.5) / Math.sqrt((60 * 0.01) / 59)) < 1e-9);
  // Too little own history: no z.
  const thin = new Map(days.map((d, i) => [d, i % 3 ? {} : { BBB: [50, 100] }]));
  assert.equal(S.zScores(["BBB"], days, thin).get("BBB").size, 0);
  // Deciles: 99 names is too few; 100 gives a bottom and top tenth of 10.
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ sym: `S${i}`, z: i, close: 10, y: [0, i < 10 ? 0.02 : i >= n - 10 ? -0.01 : 0, 0] }));
  assert.equal(S.decileSpread(mk(99)), null);
  const d = S.decileSpread(mk(100));
  assert.equal(d.bottom.length, 10);
  assert.ok(Math.abs(d.gross - 0.03) < 1e-12);
  assert.ok(Math.abs(d.net - (0.03 - 2 * S.COST_LEG)) < 1e-12);
  assert.ok(S.pTwo(1.96) > 0.049 && S.pTwo(1.96) < 0.051);
});

test("Best buys: a name left out by a split is counted and named, and does not hold the session's grade back", async () => {
  const sql = await migratedDb();
  const B = await import("../screener-best.ts");
  const S = await import("../screener-best.server.ts");
  const day = "2026-12-22";
  const names = Array.from({ length: 10 }, (_, i) => (i === 9 ? "REV" : `N${i}`));
  const detail = { registerId: B.BEST_ID, day, top: names.map((s) => [s, "b", 1, 10]), pool: names.map((s) => [s, 10]) };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${B.BEST_KIND}, 'stocks', ${day}, now(), 10, ${JSON.stringify(detail)}::jsonb)`;
  const closesFor = async (syms: readonly string[], a: string, b: string) => {
    const m = new Map<string, [number | null, number | null]>(syms.map((s) => [s, [10, s === "REV" ? 100 : 11]]));
    return SP.dropSplitLabels(m, new Map([["REV", [{ day: nextSession(a), factor: 0.1 }]]]), a, b);
  };
  let asked: string[] = [];
  const run = await S.gradeBestRecords(sql, {
    stored: "2027-06-30", until: Date.now() + 60_000, today: "2026-12-31",
    closesFor: async (syms, a, b) => { const g = await closesFor(syms, a, b); return SP.labelMap(g.closes, g.split); },
    spyFor: async (days) => new Map(days.map((d) => [d, 100])),
    lastFor: async (n) => { asked = n.map((x) => x[0]); return []; },
  });
  assert.equal(run.graded, 3, "5, 20 and 60 sessions graded at once (9 of 10 labelled, the tenth left out by a split)");
  const [o] = await sql<{ outcome: { top: { n: number; mean: number }; splitUnlabelled: string[]; names: Array<[string, number]> } }>`select outcome from estimates where kind = ${B.BEST_KIND_AT[5]}`;
  assert.deepEqual(o.outcome.splitUnlabelled, ["REV"]);
  assert.equal(o.outcome.top.n, 9);
  // Before: REV's +900% (a 1-for-10 reverse split on an old pack close) would have been a name's label.
  assert.ok(o.outcome.names.every(([s]) => s !== "REV"));
  assert.ok(Math.abs(o.outcome.top.mean - (0.1 - 0.005)) < 1e-9);
  assert.deepEqual(asked, [], "a split name is not read as an unlabelled survivor");
  const [card] = await sql<{ value: { cells: Record<string, { unlabelled: { n: number; split: number } }> } }>`select value from kv where key = ${S.BEST_CARD_KEY}`;
  assert.deepEqual(card.value.cells["20"].unlabelled, { n: 1, split: 1, last: 0, mean: null });
});

test("Opportunities: a tradable name with no horizon close is read to its last stored close, described only", async () => {
  const sql = await migratedDb();
  const O = await import("../screener-opps.ts");
  const S = await import("../screener-opps.server.ts");
  const day = "2026-12-22";
  const rows = Array.from({ length: 40 }, (_, i) => [`N${i}`, i < 20 ? 2 : 1, i < 20 ? "rv" : "r", 10, "liquid"]);
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${O.OPPS_KIND}, 'stocks', ${day}, now(), 40, ${JSON.stringify({ registerId: O.OPPS_ID, day, rows })}::jsonb)`;
  const run = await S.gradeOppsRecords(sql, {
    stored: "2027-06-30", until: Date.now() + 60_000, today: "2026-12-31",
    // N0 delisted: no close after the session; every other name rose 10%.
    closesFor: async (syms) => new Map(syms.map((s) => [s, [10, s === "N0" ? null : 11]])),
    spyFor: async (days) => new Map(days.map((d) => [d, 100])),
    lastFor: async (n, a) => n.map(([s]) => [s, nextSession(a), 4] as [string, string, number]),
  });
  assert.equal(run.graded, 1);
  const [o] = await sql<{ outcome: { unlabelled: number; unlabelledLast: Array<[string, string, number]>; agree: { n: number } } }>`select outcome from estimates where kind = ${O.OPPS_KIND}`;
  assert.equal(o.outcome.unlabelled, 1);
  assert.equal(o.outcome.agree.n, 19, "the hit rate's groups are unchanged: N0 is not in them");
  assert.deepEqual(o.outcome.unlabelledLast.map((r) => r[0]), ["N0"]);
  const [rec] = await sql<{ value: { summary: { unlabelled: { n: number; last: number } } } }>`select value from kv where key = ${S.OPPS_RECORD_KEY}`;
  assert.equal(rec.value.summary.unlabelled.n, 1);
  assert.equal(rec.value.summary.unlabelled.last, 1);
});

test("liquid needs a usual figure: one heavy session does not make a name tradable; thin stands from any figure", async () => {
  const { dollarVolume, liquidityFor, liquidityOf } = await import("../screener-every.ts");
  const days = sessionsFrom("2026-12-17", 4);
  // A thin name ($50k a day) with one $2M session on the BUY's own day, 4 volumes stored.
  const pack = { d: days, c: days.map(() => 10), v: [5000, 5000, 5000, 200000] };
  const dv = dollarVolume(pack as never);
  assert.deepEqual(dv, { value: 2_000_000, basis: "session" });
  assert.equal(liquidityOf(dv.value), "liquid", "before: liquid from the one session");
  assert.equal(liquidityFor(dv.value, dv.basis), null, "after: unknown, so not tradable");
  assert.equal(liquidityFor(50_000, "session"), "very-thin");
  assert.equal(liquidityFor(2_000_000, "marketstack"), null);
  assert.equal(liquidityFor(2_000_000, "usual"), "liquid");
});

test("Best buys tier A: a passing rule's firing counts only for a BUY of the session it was read for", async () => {
  const { firingSession, passingFor } = await import("../screener-best.ts");
  const { lastClosedSession } = await import("../nyse-calendar.ts");
  const lc = (ms: number) => lastClosedSession(ms, 15);
  assert.equal(firingSession("2026-12-22", lc), "2026-12-22");
  assert.equal(firingSession("2026-12-23T02:00:00Z", lc), "2026-12-22", "read the evening after the close: that close's session");
  assert.equal(firingSession(null, lc), null);
  assert.equal(firingSession("garbage", lc), null);
  const firings = [{ id: "rule-a", day: "2026-12-18" }, { id: "rule-b", day: "2026-12-22" }, { id: "rule-b", day: "2026-12-22" }, { id: "rule-c", day: null }];
  // Before: every firing counted (rule-a from a stale board, rule-c with no session); after: rule-b only.
  assert.deepEqual(passingFor(firings, "2026-12-22"), ["rule-b"]);
  assert.deepEqual(passingFor(firings, "2026-12-23"), []);
});

test("a $0.0001 placeholder close is no price, no move and no reading on the every-stock list", async () => {
  const { isPlaceholderClose, PLACEHOLDER_NOTE } = await import("../universe-wide.ts");
  const src = (await import("node:fs")).readFileSync(new URL("../screener-every.server.ts", import.meta.url), "utf8");
  assert.equal(isPlaceholderClose(0.0001), true);
  assert.equal(isPlaceholderClose(0.0015), false);
  assert.match(src, /isPlaceholderClose\(close\) \|\| isPlaceholderClose\(m\.close\)/);
  assert.match(src, /why: PLACEHOLDER_NOTE/);
  assert.ok(PLACEHOLDER_NOTE.length > 20);
});

test("display lines: no 'passed' without the correction, no figures from under 10 sessions, the insider point named", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
  const { passWord } = await import("../sig1/correction.ts");
  const { breakoutResults } = await import("../breakout-results.ts");
  // The breakout test's pass does not survive the whole-register correction, so the board's pill cannot say "passed".
  assert.equal(passWord(breakoutResults.registerId, true), "passed in part, not after correction");
  const board = src("explosive-board.tsx");
  assert.doesNotMatch(board, /calls-heavy · tested|high tight flag · tested/);
  assert.match(board, /calls-heavy · \{OPTIONS_WORD\}/);
  assert.doesNotMatch(board, /"Rows with a signal that passed on history first/);
  assert.doesNotMatch(src("insider-filings-body.tsx"), /not used in any pick or ranking/);
  const opps = src("screener-opps.tsx");
  assert.match(opps, /r\.graded < RECORD_SHOW_MIN/);
  assert.ok(opps.indexOf("r.graded < RECORD_SHOW_MIN") < opps.indexOf("agreeing BUYs ${pct(r.agree)}"), "the gate comes before the figures");
  assert.match(src("rule-sweep.tsx"), /not yet proven forward\.\{correctionSentence\(R\.registerId\)\}/);
  assert.match(src("screener-best.tsx"), /unlabelledWords\(c\.cells\[20\]\.unlabelled\)/);
});

test("dv coverage: counts stocks by stored dollar volumes on the newest SPY session, and the eligible ones; writes nothing", async () => {
  const sql = await migratedDb();
  const { dvCoverage } = await import("./dv-coverage.server.ts");
  const { writePacks } = await import("../screener-every.server.ts");
  const days = sessionsFrom("2026-11-24", 20);
  const last = days[days.length - 1];
  for (const d of days) await sql`insert into closes_daily (symbol, day, close) values ('SPY', ${d}::date, 600)`;
  for (const s of ["AAA", "BBB", "CCC"]) await sql`insert into closes_daily (symbol, day, close) values (${s}, ${last}::date, 10)`;
  // AAA: 12 sessions of 200,000 shares at $10 ($2M a day); BBB: 4 sessions only; CCC: no pack.
  await writePacks(sql, [
    { symbol: "AAA", pack: { d: days, c: days.map(() => 10), v: days.map((_, i) => (i >= 8 ? 200_000 : null)) }, longRead: null, reseed: false },
    { symbol: "BBB", pack: { d: days, c: days.map(() => 10), v: days.map((_, i) => (i >= 16 ? 200_000 : null)) }, longRead: null, reseed: false },
  ] as never);
  const before = (await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n;
  const c = await dvCoverage(sql);
  assert.equal(c.day, last);
  assert.equal(c.stocks, 3);
  assert.deepEqual(c.stored, { "0": 1, "1-4": 1, "5-9": 0, "10-19": 1, "20": 0 });
  assert.equal(c.eligible, 1);
  assert.match(c.note, /^1 of 3 stocks with a close on /);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n, before);
});
