// e2e4 (data and formulas end to end, round 4 of 40): the squeeze chart parts counted by NYSE session (register
// 2026-12-25-e2e4-squeeze-chart-by-session), the SEC twelve months from the same fiscal year (amendment
// 2026-12-25-e2e4-sec-ttm-same-twelve-months), the exchanges' request counts written at each route's end, and the
// read-only checks' arithmetic. Hand-made rows only; no network.
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { above20At, above20BySession, heldSessions, up5At, up5BySession, setupScore, NO_INPUTS } from "../squeeze.ts";
import { digestSessions } from "../squeeze.server.ts";
import { previousSession } from "../nyse-calendar.ts";
import { sessionsDayOf } from "./squeeze-sessions.ts";
import { parseFundamentals } from "../outside/sec-facts.ts";
import { ttmOperatingIncome } from "../value/score.ts";
import { sameTwelveYear, ttmWithYear } from "./ttm-year.ts";
import { oppsArithmetic, ttmCase } from "./checks.server.ts";

/** The n NYSE sessions ending at `last`, oldest first. */
function sessionsTo(last: string, n: number): string[] {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
}

test("squeeze: a 5-session rise counted across a missing session is not read by session (position count reads 6 sessions)", () => {
  const all = sessionsTo("2026-12-24", 25);
  // The 5th session before 12-24 is left out of the stored closes (a halfway close the answer dropped).
  const gone = all[all.length - 6];
  const days = all.filter((d) => d !== gone);
  // 100 six sessions back, 112 on the day: +12% over 6 sessions, which the position count reads as 5.
  const closes = days.map((_, i) => (i === days.length - 1 ? 112 : i === days.length - 6 ? 100 : 101));
  const t = days.length - 1;
  assert.equal(up5At(closes, t), true, "before: the position count compares 112 with the close 6 sessions back");
  assert.equal(up5BySession(days, closes, t), null, "after: the 5th session back is not held, so the part is not read");
  assert.equal(above20BySession(days, closes, t), null, "the 20 sessions are not all held either");
  assert.equal(above20At(closes, t), true);
  // With every session held the two counts agree.
  const full = all.map((_, i) => (i === all.length - 1 ? 112 : i === all.length - 6 ? 100 : 101));
  assert.equal(up5BySession(all, full, all.length - 1), up5At(full, all.length - 1));
  assert.equal(above20BySession(all, full, all.length - 1), above20At(full, all.length - 1));
  assert.equal(up5BySession(all, full, all.length - 1), true);
});

test("squeeze: held sessions are exact NYSE sessions in order (a holiday or weekend bar, or a day that is not the last session, breaks the run)", () => {
  const all = sessionsTo("2026-12-24", 21);
  assert.equal(heldSessions(all, all.length - 1, 20), true);
  assert.ok(!all.includes("2026-11-26"), "Thanksgiving is not a session");
  const withHoliday = [...all.slice(0, 10), "2026-11-26", ...all.slice(10)].sort();
  assert.equal(heldSessions(withHoliday, withHoliday.length - 1, 20), false, "a non-session day between breaks the run");
  assert.equal(heldSessions(["2026-12-26", ...all].sort(), all.length, 5), false, "a Saturday as the newest day is not a session");
  assert.equal(heldSessions(all, 3, 5), false, "too few days");
  assert.equal(up5BySession(all, [1, 2], all.length - 1), null, "days and closes of different lengths are not read");
});

test("squeeze: the Under $10 digest's session parts read its [day, close] pairs", () => {
  const all = sessionsTo("2026-12-24", 30);
  const daily = all.map((d, i) => [d, 10 + i * 0.1, null] as [string, number, number | null]);
  assert.deepEqual(digestSessions({ daily } as never), [true, false]);
  const gap = daily.filter((_, i) => i !== 27);
  assert.deepEqual(digestSessions({ daily: gap } as never), [null, null]);
  assert.equal(digestSessions(null), null);
});

test("squeeze: the session record counts agree, differ and not-read per part and per list, and the watch calls that change", () => {
  const inputs = { ...NO_INPUTS, siFloatRank: 0.4, dtcRank: 0.4, siRising: true, rvol2: false, catalyst: false };
  const row = (s: string, list: "explosive" | "under10", a20: boolean | null, a20s: boolean | null, u5: boolean | null, u5s: boolean | null) => ({ s, day: "2026-12-24", price: 5, lists: [list], inputs: { ...inputs, above20: a20, up5: u5 }, ss: [a20s, u5s] });
  const rows = [row("AAA", "explosive", true, true, false, false), row("BBB", "under10", true, null, true, null), row("CCC", "under10", true, false, false, true)];
  const view = { day: "2026-12-24", rows } as never;
  const scoreOf = (a20: boolean) => setupScore({ ...inputs, above20: a20 });
  assert.ok(scoreOf(true) >= 2.5 && scoreOf(false) < 2.5, "the fixture straddles the watch line");
  const v1 = { day: "2026-12-24", version: "v1", writtenAt: "x", scored: [["AAA", scoreOf(true), 1, 5], ["BBB", scoreOf(true), 1, 5], ["CCC", scoreOf(true), 1, 5]] as Array<[string, number, 0 | 1, number]>, notScored: {} };
  const rec = sessionsDayOf(view, v1, new Date("2026-12-24T21:00:00Z"))!;
  assert.equal(rec.counts.rows, 3);
  assert.deepEqual(rec.counts.above20, { agree: 1, differ: 1, notBySession: 1 });
  assert.deepEqual(rec.counts.up5, { agree: 1, differ: 1, notBySession: 1 });
  assert.deepEqual(rec.counts.byList, { explosive: { rows: 1, above20Off: 0, up5Off: 0 }, under10: { rows: 2, above20Off: 2, up5Off: 2 } });
  assert.deepEqual(rec.counts.watchChanged, ["CCC"]);
  assert.equal(rec.rows.find((r) => r[0] === "BBB")?.[7], null, "no session score without the session part");
  assert.equal(sessionsDayOf(view, { ...v1, day: "2026-12-23" }, new Date()), null, "only the same session's v1 stocks");
});

// ---------------------------------------------------------------- SEC twelve months

type F = { start?: string; end: string; val: number; form: string; filed: string };
const M = 1e6;
const QE = ["03-31", "06-30", "09-30", "12-31"];
const FILED = (y: number, q: number) => (q < 3 ? `${y}-${["05", "08", "11"][q]}-01` : `${y + 1}-02-15`);
function income(y: number, qs: number[], skipQ?: number): F[] {
  const out: F[] = [];
  let ytd = 0;
  qs.forEach((v, q) => {
    ytd += v;
    if (q === skipQ) return;
    const end = `${y}-${QE[q]}`;
    const form = q === 3 ? "10-K" : "10-Q";
    if (q < 3) out.push({ start: `${y}-${["01-01", "04-01", "07-01"][q]}`, end, val: v, form, filed: FILED(y, q) });
    if (q > 0) out.push({ start: `${y}-01-01`, end, val: ytd, form, filed: FILED(y, q) });
  });
  return out;
}
/** Revenue and net income for 2024 and 2025 (+ optional 2026 quarters); the second quarter of 2025's net income is not filed. */
function facts(extra2026: number[] = []) {
  const rev: Record<number, number[]> = { 2024: [100, 110, 120, 130], 2025: [140, 150, 160, 170] };
  if (extra2026.length) rev[2026] = extra2026;
  const revenue = Object.entries(rev).flatMap(([y, qs]) => income(Number(y), qs.map((v) => v * M)));
  const net = Object.entries(rev).flatMap(([y, qs]) => income(Number(y), qs.map((v) => v * 0.1 * M), Number(y) === 2025 ? 1 : undefined));
  const opinc = Object.entries(rev).flatMap(([y, qs]) => income(Number(y), qs.map((v) => v * 0.2 * M), Number(y) === 2025 ? 1 : undefined));
  return { cik: 1, entityName: "Twelve Months Co", facts: { "us-gaap": { Revenues: { units: { USD: revenue } }, NetIncomeLoss: { units: { USD: net } }, OperatingIncomeLoss: { units: { USD: opinc } } } } };
}

test("SEC: a figure one quarter lacks is the fiscal year's own when the four quarters are that year (was not known)", () => {
  const f = parseFundamentals(facts());
  assert.deepEqual([f.ttm.basis, f.ttm.end], ["four quarters", "2025-12-31"]);
  assert.equal(f.quarters.find((q) => q.end === "2025-06-30")?.netIncome, null, "the quarter's figure is not filed");
  assert.equal(f.ttm.revenue, 620 * M, "a figure the four quarters hold is their sum");
  assert.ok(Math.abs((f.ttm.netIncome ?? 0) - 62 * M) < 1, `before: not known; after: the 2025 10-K's 62M (${f.ttm.netIncome})`);
  assert.deepEqual(f.ttm.fromYear, ["netIncome"]);
  assert.ok(Math.abs((ttmOperatingIncome(f) ?? 0) - 124 * M) < 1, "operating income the same way");
});

test("SEC: when the four quarters are not the fiscal year, a lacking figure stays not known (no twelve months from two spans)", () => {
  const f = parseFundamentals(facts([180]));
  assert.deepEqual([f.ttm.basis, f.ttm.end], ["four quarters", "2026-03-31"]);
  assert.equal(f.ttm.netIncome, null);
  assert.equal(f.ttm.fromYear, undefined);
  assert.equal(ttmOperatingIncome(f), null);
  assert.equal(sameTwelveYear(f.quarters, f.years), null);
});

test("SEC: a figure all four quarters hold is never replaced by the year's; a fiscal-year basis is left as it is", () => {
  const q = (end: string, revenue: number | null) => ({ end, revenue, netIncome: 1, epsDiluted: null, operatingCashFlow: null, freeCashFlow: null, operatingIncome: null }) as never;
  const quarters = [q("2025-03-31", 10), q("2025-06-30", 10), q("2025-09-30", 10), q("2025-12-31", 10)];
  const years = [{ end: "2025-12-31", revenue: 45, netIncome: 9, epsDiluted: 2, operatingCashFlow: null, freeCashFlow: null } as never];
  const ttm = { end: "2025-12-31", basis: "four quarters" as const, revenue: 40, netIncome: 4, eps: null, operatingCashFlow: null, freeCashFlow: null };
  const t = ttmWithYear({ quarters, years, ttm });
  assert.equal(t.revenue, 40, "the quarters' sum stands");
  assert.equal(t.netIncome, 4);
  assert.equal(t.eps, 2, "a lacking figure comes from the year");
  assert.deepEqual(t.fromYear, ["eps"]);
  const fy = { ...ttm, basis: "fiscal year" as const, eps: null };
  assert.equal(ttmWithYear({ quarters, years, ttm: fy }), fy);
  // The corpus route's case reader agrees with the rule.
  assert.deepEqual(ttmCase({ quarters, years, ttm }), { four: true, sameYear: true, fields: ["eps"] });
  assert.deepEqual(ttmCase({ quarters, years, ttm: t }), { four: true, sameYear: true, fields: ["eps"] }, "a copy parsed after the deploy counts the same");
  assert.deepEqual(ttmCase(null), { four: false, sameYear: false, fields: [] });
});

// ---------------------------------------------------------------- the exchanges' request counts

test("pacer counts: a route's end writes the exchanges' counts even within a minute of the last write (was skipped and lost)", async () => {
  const { count, flushCounts, COUNTS_KEY_PREFIX } = await import("../exchange-pacer.ts");
  const { NetMeter, flushNetMeter } = await import("../net-meter.ts");
  const writes: string[] = [];
  const sql = { query: async (text: string, params?: unknown[]) => {
    if (text.includes("insert into kv") && String(params?.[0] ?? "").startsWith(COUNTS_KEY_PREFIX)) writes.push(String(params?.[1]));
    return [];
  } };
  // The counts are kept by ten minutes: a start inside one, never at its end, or the second request falls into the next (a red run at 12:50:00).
  const now = Math.floor(Date.now() / 600_000) * 600_000 + 1000;
  count("api.elections.kalshi.com", "other", "sent", now, "/markets/*/orderbook");
  await flushCounts(sql, now);
  assert.equal(writes.length, 1, "the pacer's own first flush");
  count("api.elections.kalshi.com", "other", "sent", now + 1000, "/markets/*/orderbook");
  await flushCounts(sql, now + 1000);
  assert.equal(writes.length, 1, "within the minute the pacer's own flush is skipped");
  await flushNetMeter(sql as never, new NetMeter(() => now));
  assert.equal(writes.length, 2, "the route's end writes the counts");
  assert.ok(writes[1].includes('"other":2'), `both requests are in the written row: ${writes[1].slice(0, 200)}`);
});

// ---------------------------------------------------------------- the Opportunities count

test("opportunities count: BUYs of another session and those read outside the registered data leave the record, in writeOpps's order", () => {
  const note = "Read on a longer history: outside.";
  const inputs = [
    { symbol: "A", day: "2026-12-24", reason: null },
    { symbol: "B", day: "2026-12-24", reason: `x ${note}` },
    { symbol: "C", day: "2026-12-23", reason: null },
    { symbol: "D", day: "2026-12-24", reason: "why" },
    { symbol: "E", day: "2026-12-24", reason: note },
  ];
  assert.deepEqual(oppsArithmetic("2026-12-24", inputs, note), { otherSession: 1, outside: ["B", "E"], onDay: ["A", "D"] });
});
