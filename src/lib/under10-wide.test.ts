// "All stocks under $10" (under10all stage B): who joins and leaves the wide list each session, the "new" and "now
// above $10" marks, the order the SEC step reads the list in, the step's backlog pace, the table's row, filters and
// counts, and the guard that this list is never fed to a registered record.
//
//   node --experimental-strip-types --test src/lib/under10-wide.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ABOVE_SESSIONS, GONE_SESSIONS, NO_FILTERS, advanceWide, daysToCover, isNew, passesWide, wideCounts, wideNote, wideOrder, wideRow, type WideQuote, type WideRow, type WideState } from "./under10-wide.ts";
import { SEC_FIGS_BACKLOG_GAP_MS, SEC_FIGS_BACKLOG_MS, SEC_FIGS_BACKLOG_PER_PASS, SEC_FIGS_GAP_MS, SEC_FIGS_PASS_MS, SEC_FIGS_PER_PASS, passPlan, secFigsOrder } from "./sec-figures.ts";
import { cardRow } from "./growth-card.ts";
import { computeFacts, type QuarterFig } from "./cheap-growth.ts";
import { revgrowthResults } from "./revgrowth-results.ts";
import { nextSession } from "./nyse-calendar.ts";

const q = (s: string, price: number, vol: number | null = 1e6, chg: number | null = 0.01): WideQuote => ({ s, price, chg, vol, name: `${s} Corp`, sec: s < "M" ? "Technology" : "Health Care" });
const D0 = "2026-12-14";
const days = (n: number): string[] => { const out = [D0]; while (out.length < n) out.push(nextSession(out[out.length - 1])); return out; };
const run = (sessions: Array<[string, WideQuote[]]>): WideState => { let st: WideState | null = null; for (const [d, qs] of sessions) st = advanceWide(st, qs, d, `${d}T22:00:00Z`).state; return st as WideState; };

test("the first session seeds the list with every stock under $10, none of them marked new", () => {
  const r = advanceWide(null, [q("AAA", 4), q("BBB", 9.99), q("CCC", 10), q("DDD", 55), q("BAD", 0), q("NAN", NaN)], D0, "t");
  assert.deepEqual(Object.keys(r.state.members).sort(), ["AAA", "BBB"]);
  assert.equal(r.state.started, D0);
  assert.equal(r.state.members.AAA.since, null);
  assert.equal(isNew(r.state.members.AAA, r.state), false);
  assert.equal(r.state.members.AAA.dv, 4e6);
  assert.deepEqual(r.added.sort(), ["AAA", "BBB"]);
});

test("a stock that falls under $10 joins that session with a 'new since' day, for a trading week", () => {
  const d = days(8);
  const st = run([[d[0], [q("AAA", 4), q("FALL", 12)]], [d[1], [q("AAA", 4), q("FALL", 9.5)]]]);
  assert.equal(st.members.FALL.since, d[1]);
  assert.equal(isNew(st.members.FALL, st), true);
  // Five sessions on it is still inside the window; the sixth it is not.
  const later = run([[d[0], [q("AAA", 4), q("FALL", 12)]], ...d.slice(1, 6).map((x): [string, WideQuote[]] => [x, [q("AAA", 4), q("FALL", 9.5)]])]);
  assert.equal(isNew(later.members.FALL, later), true);
  const after = run([[d[0], [q("AAA", 4), q("FALL", 12)]], ...d.slice(1, 7).map((x): [string, WideQuote[]] => [x, [q("AAA", 4), q("FALL", 9.5)]])]);
  assert.equal(isNew(after.members.FALL, after), false);
  assert.equal(after.members.FALL.since, d[1], "the day it joined is kept");
});

test("a stock that rises to $10 or more stays 20 sessions marked 'now above $10', then leaves; back under is new again", () => {
  const d = days(ABOVE_SESSIONS + 4);
  const up = (n: number) => run([[d[0], [q("RISE", 9)]], ...d.slice(1, 1 + n).map((x): [string, WideQuote[]] => [x, [q("RISE", 10)]])]);
  assert.deepEqual(up(1).members.RISE.above, { since: d[1], sessions: 1 });
  assert.equal(isNew(up(1).members.RISE, up(1)), false);
  assert.equal(up(ABOVE_SESSIONS).members.RISE.above?.sessions, ABOVE_SESSIONS, "still listed on its 20th session above");
  assert.equal(up(ABOVE_SESSIONS + 1).members.RISE, undefined, "gone on the 21st");
  const back = run([[d[0], [q("RISE", 9)]], [d[1], [q("RISE", 11)]], [d[2], [q("RISE", 11)]], [d[3], [q("RISE", 8)]]]);
  assert.equal(back.members.RISE.above, undefined);
  assert.equal(back.members.RISE.since, d[3]);
  assert.equal(isNew(back.members.RISE, back), true);
  // A stock above $10 that was never on the list is never added.
  assert.equal(up(3).members.DDD, undefined);
});

test("a second read of the same session refreshes prices and counts nothing twice; an older session changes nothing", () => {
  const d = days(3);
  let st = run([[d[0], [q("AAA", 4), q("RISE", 9)]], [d[1], [q("AAA", 4.1, null), q("RISE", 10.5)]]]);
  assert.equal(st.members.AAA.dv, null, "no volume yet on the first read of the session");
  const again = advanceWide(st, [q("AAA", 4.2, 2e6), q("RISE", 10.6), q("LATE", 3)], d[1], "t2");
  st = again.state;
  assert.equal(st.members.RISE.above?.sessions, 1, "not counted twice");
  assert.equal(st.sessions.length, 2);
  assert.equal(st.members.AAA.p, 4.2);
  assert.equal(st.members.AAA.dv, 8.4e6);
  assert.equal(st.members.LATE.since, d[1]);
  const kept = advanceWide(st, [q("AAA", 4.2, null)], d[1], "t3").state;
  assert.equal(kept.members.AAA.dv, 8.4e6, "a kept volume is not erased by a read without one");
  const old = advanceWide(st, [q("AAA", 1)], d[0], "t4");
  assert.equal(old.changed, false);
  assert.equal(old.state, st);
});

test("a member with no close for 20 sessions is dropped; one that only misses a day is kept as it was", () => {
  const d = days(GONE_SESSIONS + 3);
  const st = run([[d[0], [q("AAA", 4), q("GONE", 2)]], ...d.slice(1, GONE_SESSIONS).map((x): [string, WideQuote[]] => [x, [q("AAA", 4)]])]);
  assert.ok(st.members.GONE, "19 sessions without a close: still kept, as it was");
  assert.equal(st.members.GONE.p, 2);
  const next = advanceWide(st, [q("AAA", 4)], d[GONE_SESSIONS], "t");
  assert.equal(next.state.members.GONE, undefined, "the 20th session without one: dropped");
  assert.deepEqual(next.left, ["GONE"]);
});

test("the SEC step reads the wide list most traded first, after the asks, the cards and the lists, before the rest", () => {
  const st = run([[D0, [q("SMALL", 2, 1e5), q("BUSY", 5, 9e6), q("MID", 3, 1e6), q("NOVOL", 1, null)]]]);
  assert.deepEqual(wideOrder(st), ["BUSY", "MID", "SMALL", "NOVOL"]);
  assert.deepEqual(wideOrder(null), []);
  const now = Date.parse("2026-12-15T12:00:00Z");
  const day = 86_400_000;
  const readAt = new Map([["MID", { at: now - 2 * day, ok: true }], ["OLDUNI", { at: now - 30 * day, ok: true }], ["CARD", { at: now - 2 * day, ok: true }]]);
  const order = secFigsOrder(["ASK", "CARD", "LISTED"], ["OLDUNI", "NEWUNI"], readAt, now, { cheap: new Set(["CARD", "ASK"]), settled: new Set<string>() }, new Set(["ASK"]), wideOrder(st));
  // MID was read two days ago; its evidence is not kept yet, so it is read again in its place in the wide list's order.
  assert.deepEqual(order, ["ASK", "CARD", "LISTED", "BUSY", "MID", "SMALL", "NOVOL", "NEWUNI", "OLDUNI"]);
  // Once MID's evidence is settled (kept, or read and found to hold none) it waits for the weekly re-read like any other.
  assert.deepEqual(secFigsOrder([], [], readAt, now, { cheap: new Set<string>(), settled: new Set(["MID"]) }, null, ["MID"]), []);
  // A copy under a day old is answered from the store (no file, no evidence), so it is not asked for yet.
  assert.deepEqual(secFigsOrder([], [], new Map([["MID", { at: now - day / 2, ok: true }]]), now, { cheap: new Set<string>(), settled: new Set<string>() }, null, ["MID"]), []);
  // Without a wide list the order is as it was.
  assert.deepEqual(secFigsOrder(["CARD", "LISTED"], ["OLDUNI", "NEWUNI"], readAt, now, { cheap: new Set(["CARD"]), settled: new Set<string>() }), ["CARD", "LISTED", "NEWUNI", "OLDUNI"]);
});

test("the SEC step's pace: 40 companies, 30 s and 300 ms only while a backlog waits; inside the SEC's limit", () => {
  assert.deepEqual(passPlan(0), { backlog: false, perPass: SEC_FIGS_PER_PASS, maxMs: SEC_FIGS_PASS_MS, gapMs: SEC_FIGS_GAP_MS });
  assert.equal(passPlan(SEC_FIGS_PER_PASS).backlog, false, "what one ordinary pass reads is not a backlog");
  assert.deepEqual(passPlan(SEC_FIGS_PER_PASS + 1), { backlog: true, perPass: 40, maxMs: 30_000, gapMs: 300 });
  assert.deepEqual([SEC_FIGS_BACKLOG_PER_PASS, SEC_FIGS_BACKLOG_MS, SEC_FIGS_BACKLOG_GAP_MS], [40, 30_000, 300]);
  // One request a company, never faster than one every 300 ms: under 3.4 a second, against the SEC's 10 a second.
  assert.ok(1000 / SEC_FIGS_BACKLOG_GAP_MS < 3.4);
  // The ledger hands the step at most 30 s.
  const ledger = readFileSync(fileURLToPath(new URL("./ledger.server.ts", import.meta.url)), "utf8");
  assert.match(ledger, /collectSecFigures\(sql, \{ budgetMs: Math\.max\(0, Math\.min\(30_000, until - Date\.now\(\) - 3_000\)\) \}\)/);
  assert.equal(daysToCover(0, 40), 0);
  assert.equal(daysToCover(1920, 40), 1);
  assert.equal(Math.round(daysToCover(2500, 40) * 10) / 10, 1.3);
  assert.equal(Math.round(daysToCover(2500, 25) * 10) / 10, 2.1);
});

const ENDS = ["2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const quarters = (vals: number[]): QuarterFig[] => vals.map((v, i) => ({ end: ENDS[ENDS.length - vals.length + i], revenue: { lo: v, hi: v }, exact: true }));
function card(vals: number[]) {
  const qs = quarters(vals);
  const facts = computeFacts({ quarters: qs, balance: { end: qs[qs.length - 1].end, cash: 30e6, shortTerm: null, ocf: -5e6 }, unitsChecked: null, problem: null }, "2026-12-12");
  return { status: "ok" as const, why: null, row: cardRow({ symbol: "MADE", name: "Made Up Corp", close: 4.2, counted: true, facts, lean: null, quarters: qs, flows: [], shares: { growth: 0.3, now: 1.3e8, nowAsOf: "2026-09-30", yearAgoAsOf: "2025-09-30" }, news: null, evidence: null, doubts: [], results: revgrowthResults, small: true }) };
}

test("a table row carries the card's own figures and badges; an unread or quarterless company says so", () => {
  const st = run([[D0, [q("MADE", 4.2, 2e6, -0.03), q("UNRD", 1.5), q("FUND", 7)]]]);
  const r = wideRow("MADE", st.members.MADE, st, card([40e6, 42e6, 44e6, 46e6, 48e6, 50e6, 53e6, 56e6]), true);
  assert.deepEqual([r.s, r.p, r.chg, r.dv, r.st, r.hasRev, r.end], ["MADE", 4.2, -0.03, 8.4e6, "ok", true, "2026-09-30"]);
  assert.equal(Math.round((r.yoy as number) * 100), 22);
  assert.equal(r.badge, "did not pass", "the chance keeps its label");
  assert.equal(r.rangeBadge, "passed", "the range keeps its own");
  assert.match(r.verdict ?? "", /^model leans: /);
  assert.equal(r.firm, false);
  assert.ok(r.pGrow != null && r.pGrow > 0 && r.pGrow < 1);
  assert.ok(r.lo != null && r.hi != null && r.lo < r.hi);
  assert.deepEqual([Math.round(r.runway as number), r.noBurn, r.shares, r.complete], [6, false, 0.3, true]);
  assert.equal(wideRow("MADE", st.members.MADE, st, card([40e6, 42e6, 44e6, 46e6, 48e6, 50e6, 53e6, 56e6]), false).complete, false, "not complete until its evidence has been read");
  const few = wideRow("MADE", st.members.MADE, st, card([5e6, 6e6, 7e6]), true);
  assert.deepEqual([few.st, few.complete, few.pGrow, few.lo, few.rangeBadge], ["ok", false, null, null, null]);
  const unread = wideRow("UNRD", st.members.UNRD, st, null, false);
  assert.deepEqual([unread.st, unread.verdict, unread.complete, unread.hasRev], ["unread", null, false, false]);
  const none = wideRow("FUND", st.members.FUND, st, { status: "no-quarters", why: "This company files yearly figures only.", row: null }, true);
  assert.deepEqual([none.st, none.why, none.complete], ["no-quarters", "This company files yearly figures only.", false]);
});

test("counts, the run-log line and the filters", () => {
  const base: WideRow = { s: "AAA", n: "Alpha Tech", sec: "Technology", p: 4, chg: 0, dv: 1e6, since: null, isNew: false, above: null, st: "ok", why: null, hasRev: true, yoy: 0.3, end: "2026-09-30", verdict: "x", tone: "neutral", firm: false, badge: "did not pass", pGrow: 0.8, lo: 0.1, hi: 0.4, rangeBadge: "passed", runway: 6, noBurn: false, shares: 0.1, complete: true };
  const rows: WideRow[] = [
    base,
    { ...base, s: "BBB", n: "Beta Health", sec: "Health Care", yoy: -0.2, runway: 2, complete: false, isNew: true, since: "2026-12-15" },
    { ...base, s: "CCC", n: "Gamma", yoy: 0.9, noBurn: true, runway: null, above: "2026-12-15" },
    { ...base, s: "DDD", n: "Delta", st: "unread", hasRev: false, yoy: null, runway: null, complete: false },
    { ...base, s: "EEE", n: "Epsilon", st: "no-quarters", hasRev: false, yoy: null, runway: null, complete: false },
  ];
  const c = wideCounts(rows);
  assert.deepEqual(c, { members: 5, under: 4, above: 1, newThisWeek: 1, withQuarters: 3, complete: 2, unread: 1, noQuarters: 1 });
  assert.equal(wideNote(c), "wide list 4 under $10 (3 with SEC quarters, 2 cards complete, 1 not read yet), 1 new this week, 1 now above $10");
  const pick = (f: Partial<typeof NO_FILTERS>) => rows.filter((r) => passesWide(r, { ...NO_FILTERS, ...f })).map((r) => r.s).join("");
  assert.equal(pick({}), "AAABBBCCCDDDEEE");
  assert.equal(pick({ sector: "Health Care" }), "BBB");
  assert.equal(pick({ hasRevenue: true }), "AAABBBCCC");
  assert.equal(pick({ newOnly: true }), "BBB");
  assert.equal(pick({ growth: "shrinking" }), "BBB");
  assert.equal(pick({ growth: "25-60" }), "AAA");
  assert.equal(pick({ growth: "60+" }), "CCC");
  assert.equal(pick({ runway: "noBurn" }), "CCC");
  assert.equal(pick({ runway: "under4" }), "BBB");
  assert.equal(pick({ runway: "4plus" }), "AAACCC");
  assert.equal(pick({ search: "gam" }), "CCC");
  assert.equal(pick({ search: "ddd" }), "DDD");
});

test("the wide list is never fed to a registered record: the forward writers do not read it", () => {
  const src = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), "utf8");
  for (const f of ["./revgrowth-forward.server.ts", "./cheap-growth.server.ts", "./cheap-accel.server.ts", "./cheap-forward.server.ts"]) {
    assert.doesNotMatch(src(f), /under10-wide/, `${f} must not read the wide list`);
  }
  // And the wide list's own files write no estimate rows.
  for (const f of ["./under10-wide.ts", "./under10-wide.server.ts"]) assert.doesNotMatch(src(f), /insert into estimates|update estimates/i, f);
  // The revenue-continuation record still writes from the registered lists' own store only.
  assert.match(src("./revgrowth-forward.server.ts"), /const FIGS = "cheap-growth-figs:";/);
});

test("a row built from a stale-quarter card carries no figure for a sort or a filter to use", () => {
  const m = { name: "Yearly Filer Ltd", sec: "Technology", p: 8.4, chg: 0.01, dv: 5e6, since: null, above: null, last: "2026-12-11" } as unknown as Parameters<typeof wideRow>[1];
  const r = wideRow("YRLY", m, { sessions: ["2026-12-11"] }, { status: "no-quarters", why: "No recent quarterly figures: the last quarter on file ended 2014-06-30; this company files yearly.", row: null }, true);
  assert.deepEqual([r.st, r.hasRev, r.yoy, r.end, r.pGrow, r.lo, r.hi, r.runway, r.noBurn, r.shares, r.complete, r.clash], ["no-quarters", false, null, null, null, null, null, null, false, null, false, false]);
  assert.match(r.why ?? "", /^No recent quarterly figures/);
  assert.equal(passesWide(r, { ...NO_FILTERS, hasRevenue: true }), false);
  assert.equal(passesWide(r, { ...NO_FILTERS, runway: "noBurn" }), false);
});

// dataaudit W1, W2 (2026-12-12): "+1995.2%" day and "Shares in a year +4999989600%".
import { comparableShares } from "./under10-wide.ts";
test("a split-like day change and an impossible share-count change are not printed as figures", () => {
  assert.equal(comparableShares(49_999_896), null);
  assert.equal(comparableShares(0.3), 0.3);
  assert.equal(comparableShares(9.5), 9.5);
  assert.equal(comparableShares(-1), null);
  assert.equal(comparableShares(null), null);
  const st = run([[D0, [q("MADE", 4.2, 2e6, 19.952)]]]);
  const c = card([40e6, 42e6, 44e6, 46e6, 48e6, 50e6, 53e6, 56e6]);
  const odd = wideRow("MADE", st.members.MADE, st, c, true);
  assert.equal(odd.chg, null);
  assert.equal(odd.chgOdd, true);
  assert.equal(odd.shares, 0.3);
  assert.equal(odd.sharesOdd, undefined);
  const dilution = (c.row as unknown as { trend: { dilution: { growth: number } } }).trend.dilution;
  dilution.growth = 49_999_896;
  const bad = wideRow("MADE", st.members.MADE, st, c, true);
  assert.equal(bad.shares, null);
  assert.equal(bad.sharesOdd, true);
});

// dataaudit M23 (2026-12-12): warrants and rights kept as stocks, a reason cut mid-word, "~2025-06-29" for a report
// long overdue, and no sector choice for the half of the list with none.
import { NO_SECTOR, nasdaqSuffixKind, reportCell, whyShort } from "./under10-wide.ts";
test("the wide list: warrants and rights by Nasdaq's fifth letter, short reasons, overdue reports, rows with no sector", () => {
  const stocks = new Set(["SQFT", "GENV", "AAPL"]);
  const has = (r: string) => stocks.has(r);
  assert.equal(nasdaqSuffixKind("SQFTW", has), "warrant");
  assert.equal(nasdaqSuffixKind("GENVR", has), "right");
  assert.equal(nasdaqSuffixKind("ABCDU", has), null, "no listed root: kept");
  assert.equal(nasdaqSuffixKind("AAPL", has), null);
  assert.equal(nasdaqSuffixKind("SQFTX", has), null);
  const nok = "The SEC holds no quarterly figures in US dollars for this company: a new listing that has not filed a quarterly report yet, or a foreign company on forms 20-F and 6-K.";
  assert.equal(whyShort(nok), "The SEC holds no quarterly figures in US dollars for this company");
  assert.equal(whyShort(null), null);
  assert.equal(reportCell({ date: "2025-06-29", late: true, basis: "usual filing time" }), "overdue (due 2025-06-29)");
  assert.equal(reportCell({ date: "2027-02-14", late: false, basis: "usual filing time" }), "~2027-02-14");
  assert.equal(reportCell({ date: "2027-02-14", late: false, basis: "earnings date (confirmed)" }), "2027-02-14");
  assert.equal(reportCell(null), "–");
  const row = { s: "N", n: "No Sector Co", sec: "", p: 2, chg: 0, dv: 1, since: null, isNew: false, above: null, st: "ok", why: null, hasRev: false, yoy: null, end: null, verdict: null, tone: null, firm: false, badge: null, pGrow: null, lo: null, hi: null, rangeBadge: null, runway: null, noBurn: false, shares: null, complete: false } as WideRow;
  assert.equal(passesWide(row, { ...NO_FILTERS, sector: NO_SECTOR }), true);
  assert.equal(passesWide({ ...row, sec: "Technology" }, { ...NO_FILTERS, sector: NO_SECTOR }), false);
  assert.equal(passesWide({ ...row, sec: "Technology" }, { ...NO_FILTERS, sector: "Technology" }), true);
});

test("u10explode2: warrants, rights and units are marked by Nasdaq's fifth letter and hidden only by choice", async () => {
  const { securityKindOf, passesWide, NO_FILTERS } = await import("./under10-wide.ts");
  assert.equal(securityKindOf("SQFTW"), "warrant");
  assert.equal(securityKindOf("GENVR"), "right");
  assert.equal(securityKindOf("ABCDU"), "unit");
  assert.equal(securityKindOf("SNOW"), null, "a four-letter stock ending in W is not a warrant");
  assert.equal(securityKindOf("RGTI"), null);
  const row = { s: "SQFTW", n: "Presidio", sec: "", p: 0.0052, chg: 0, dv: 1, since: null, isNew: false, above: null, st: "ok", why: null, hasRev: false, yoy: null, end: null, verdict: null, tone: null, firm: false, badge: null, pGrow: null, lo: null, hi: null, rangeBadge: null, runway: null, noBurn: false, shares: null, complete: false } as never;
  assert.equal(passesWide(row, NO_FILTERS), true);
  assert.equal(passesWide(row, { ...NO_FILTERS, hideDerivatives: true }), false);
});
