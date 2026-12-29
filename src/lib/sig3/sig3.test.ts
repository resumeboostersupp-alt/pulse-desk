// sig3 (2026-12-23, signals audit round 3 of 20): tests of this round's fixes. No network: every fetch throws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { nextSession, previousSession, sessionCloseMs } from "../nyse-calendar.ts";

globalThis.fetch = (async (u: unknown) => {
  throw new Error(`sig3 test: no real request (${String(u).slice(0, 80)})`);
}) as typeof fetch;
aliasImports();

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

// A session relative to the clock, so the clock-ahead run reads the same shapes.
const today = new Date().toISOString().slice(0, 10);
const D = previousSession(previousSession(today));

test("tier A sessions: the options list for OCC day D counts for the next session; other lists keep sig2's rule", async () => {
  const { boardFiringSession } = await import("./asof.ts");
  const last = () => "1999-01-01";
  assert.equal(boardFiringSession("options-calls-top-fifth", D, last), nextSession(D), "OCC's file for D is public only after D's close");
  assert.equal(boardFiringSession("breakout-htf-stocks", D, last), D);
  assert.equal(boardFiringSession("cheap-arm-b", D, last), D);
  assert.equal(boardFiringSession("options-calls-top-fifth", null, last), null);
  assert.equal(boardFiringSession("earnings-record", "not a day", last), null);
});

test("tier A sessions: the earnings list is read for the last closed New York session, its window from the New York day", async () => {
  const { earningsWindow } = await import("./asof.ts");
  const close = sessionCloseMs(D)!;
  // 02:00Z the evening after D's close: the UTC day is already the next calendar day; the session is D.
  // Set from the day, not from the close: after an early close (18:00Z) five hours later is still the same UTC day.
  const evening = Date.parse(`${D}T00:00:00Z`) + 26 * 3600_000;
  const w = earningsWindow(evening);
  assert.equal(w.asOf, D);
  assert.notEqual(w.asOf, new Date(evening).toISOString().slice(0, 10), "the old asOf (the UTC day) named another day");
  assert.equal(w.today, D, "a company reporting on D's New York day is still in the window");
  assert.equal(Date.parse(`${w.end}T00:00:00Z`) - Date.parse(`${w.today}T00:00:00Z`), 14 * 86_400_000);
  // An hour before the close: the last closed session is the one before.
  assert.equal(earningsWindow(close - 3600_000).asOf, previousSession(D));
  // The board's list is stamped with it (source wiring).
  const src = read("src/lib/board.server.ts");
  assert.match(src, /const \{ today, end, asOf \} = earningsWindow\(now\.getTime\(\)\);/);
  assert.doesNotMatch(src, /const today = now\.toISOString\(\)\.slice\(0, 10\);/);
  assert.match(read("src/lib/screener-best.server.ts"), /boardFiringSession\(sig\.id, sig\.asOf,/);
});

test("laggard list in force: a session reads the newest list dated on or before it, never a later month's", async () => {
  const sql = await migratedDb();
  const { readOppInputs } = await import("../screener-opps.server.ts");
  const jan = "2027-01-04";
  const feb = "2027-02-01";
  for (const [slot, sym] of [[jan, "JAN"], [feb, "FEB"]] as const) {
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('learn2-laggard-list', 'stocks', ${slot}, now(), 1, ${JSON.stringify({ rows: [[sym, 0.9]] })}::jsonb)`;
  }
  assert.equal((await readOppInputs(sql, "2027-01-29")).laggardAsOf, jan, "before: the February list (built on a later close) was read");
  assert.equal((await readOppInputs(sql, feb)).laggardAsOf, feb);
  assert.equal((await readOppInputs(sql, "2026-12-31")).laggardAsOf, null, "no list in force before the first");
});

test("liquidity basis: Opportunities, Best buys and the formula record the dollar volume and its basis after their old columns", async () => {
  const { evidenceOf, recordRowOf, liquidityBasisOf } = await import("../screener-opps.ts");
  const { bestRecordOf, rankBest } = await import("../screener-best.ts");
  const { formulaRecordOf, F } = await import("../learn/learn5.ts");
  const base = { name: "N", close: 20, day: D, verdict: 1, value: false, insiders: null, laggard: false, inScan: true, sector: null, reason: null };
  const opp = evidenceOf({ ...base, symbol: "AAA", liquidity: "liquid", dollarVol: 2_345_678.4, dvBasis: "usual" });
  const row = recordRowOf(opp);
  assert.deepEqual(row.slice(0, 5), ["AAA", 1, "r", 20, "liquid"], "the graded columns are unchanged");
  assert.deepEqual(row.slice(5), [2_345_678, "usual"]);
  assert.deepEqual(liquidityBasisOf({ dollarVol: null }), [null, null]);
  const best = bestRecordOf(D, rankBest([{ ...base, symbol: "AAA", liquidity: "liquid", dollarVol: 3e6, dvBasis: "usual", passing: [] }]));
  assert.deepEqual(best.top[0].slice(0, 4), ["AAA", "b", 1, 20]);
  assert.deepEqual(best.top[0].slice(4), [3_000_000, "usual"]);
  const pool = Array.from({ length: F.minPool }, (_, i) => ({ sym: `S${i}`, chance: 0.3 + i / 1000, strong: 0, insiders: 0, close: 20, liq: [1e6 + i, "usual"] as [number, string] }));
  const f = formulaRecordOf(D, pool, { wS: 0, wI: 0 }, 0)!;
  assert.equal(f.top[0].length, 7);
  assert.deepEqual(f.top[0].slice(5), [1e6 + pool.length - 1, "usual"]);
  // The writer selects the basis and names the new columns.
  const src = read("src/lib/screener-opps.server.ts");
  assert.match(src, /dollar_vol, dv_basis, insider_buys/);
  assert.match(src, /columns: \["symbol", "evidence", "parts", "close", "liquidity", "dollarVol", "dvBasis"\]/);
  assert.match(read("src/lib/learn/learn5-formula.server.ts"), /liq: liquidityBasisOf\(b\)/);
});

test("squeeze: a session's record reads only a FINRA report first seen by its close; the page keeps the newest", async () => {
  const { siDatesKnownBy } = await import("./si-known.ts");
  const close = sessionCloseMs(D)!;
  const after = new Date(close + 2 * 3600_000).toISOString();
  const before = new Date(close - 9 * 86_400_000).toISOString();
  const older = new Date(close - 20 * 86_400_000).toISOString();
  const dates = [
    { date: "S3", complete: true, firstSeen: after },
    { date: "S2", complete: true, firstSeen: before },
    { date: "S1", complete: true, firstSeen: older },
    { date: "S4", complete: false, firstSeen: older },
  ];
  assert.deepEqual([siDatesKnownBy(dates).shown?.date, siDatesKnownBy(dates).prior?.date], ["S3", "S2"]);
  assert.deepEqual([siDatesKnownBy(dates, close).shown?.date, siDatesKnownBy(dates, close).prior?.date], ["S2", "S1"]);
  assert.equal(siDatesKnownBy([{ date: "X", complete: true, firstSeen: "bad" }], close).shown, null);

  const sql = await migratedDb();
  const { SI_INDEX_KEY, siDateKey } = await import("../short-interest.ts");
  const meta = (date: string, firstSeen: string) => ({ date, firstSeen, lastRead: firstSeen, total: 1, nextOffset: 1, complete: true, kept: 1, backfilled: false });
  const sDays = { new: previousSession(D), old: previousSession(previousSession(previousSession(D))), oldest: previousSession(previousSession(previousSession(previousSession(previousSession(D))))) };
  await sql`insert into kv (key, value, at) values (${SI_INDEX_KEY}, ${JSON.stringify({ dates: [meta(sDays.new, after), meta(sDays.old, before), meta(sDays.oldest, older)], probes: {} })}::jsonb, now())`;
  for (const d of Object.values(sDays)) await sql`insert into kv (key, value, at) values (${siDateKey(d)}, ${JSON.stringify({ AAPL: [100, 90, 10, 1, 0, 0] })}::jsonb, now())`;
  const { newestStoredRows } = await import("../short-interest.server.ts");
  assert.equal((await newestStoredRows(sql))?.meta.date, sDays.new, "the page's read is unchanged");
  const known = await newestStoredRows(sql, { prior: true, seenBy: close });
  assert.equal(known?.meta.date, sDays.old);
  assert.equal(known?.prior?.date, sDays.oldest);

  const S = await import("../squeeze.server.ts");
  const now = new Date(close + 3 * 3600_000);
  const view = await S.buildSqueezeView(sql, now);
  assert.equal(view.siDate, sDays.new, "the page shows the newest report");
  const forced = { ...view, day: D };
  const rv = await S.recordViewOf(sql, forced, now);
  assert.equal(rv.siDate, sDays.old, "before: the record of D read the report first seen after D's close");
  const same = { ...forced, siFirstSeen: before };
  assert.equal(await S.recordViewOf(sql, same, now), same, "a report seen before the close: the page's own view");
  const src = read("src/lib/squeeze.server.ts");
  for (const k of ["day", "d2", "d3"]) assert.match(src, new RegExp(`JSON\\.stringify\\(\\{ \\.\\.\\.${k}, \\.\\.\\.si \\}\\)`), `${k}'s record names the report it read`);
});

test("display: no history pass in this round's lines reads as a clean pass", async () => {
  const { SENTIMENT_LABEL } = await import("../../components/cheap-context.tsx").catch(() => ({ SENTIMENT_LABEL: null as string | null }));
  const ctx = SENTIMENT_LABEL ?? read("src/components/cheap-context.tsx");
  assert.doesNotMatch(ctx, /Options top fifth passed on history/);
  assert.match(ctx, /before costs only; it failed after costs and does not survive the site-wide check/);
  const cb = read("src/components/cheap-breakout.tsx");
  assert.doesNotMatch(cb, /"passed on history"/);
  assert.match(cb, /const BREAKOUT_PASS = `\$\{passWord\(BREAKOUT_HISTORY_ID\)\} \(on history\)`;/);
  const { passWord } = await import("../sig1/correction.ts");
  assert.equal(`${passWord("2026-12-05-breakout-rules-history")} (on history)`, "passed, not after correction (on history)");
  const { setupsLine } = await import("../cheap-breakout.ts");
  const line = setupsLine([{ id: "highTightFlag", label: "High tight flag breakout", state: "pass", beatAverage: false }]);
  assert.match(line, /does not survive the whole-register correction/);
  assert.match(read("src/components/explosive-assets.tsx"), /\? `\$\{passWord\("2026-12-05-breakout-rules-history"\)\} \(a registered history test\)` : "tested"/);
});

test("display: the explosive board's two tables right-align their figures and keep text left", () => {
  const t = read("src/components/explosive-board.tsx");
  for (const h of ["Price", "Day"]) assert.match(t, new RegExp(`<th className=\\{\`\\$\\{th\\} text-right\`\\}>${h}</th>`));
  for (const h of ["Gap", "Volume vs usual"]) assert.match(t, new RegExp(`<th className=\\{\`\\$\\{th\\} text-right\`\\} title="[^"]+">${h}</th>`));
  for (const h of ["Setup", "Short · Reg SHO · earnings", "Business health", "Sentiment"]) assert.doesNotMatch(t, new RegExp(`text-right\`\\}( title="[^"]+")?>${h}</th>`), `${h} stays left`);
  assert.equal((t.match(/<td className="py-1 pr-3 text-right">\{rate\(/g) ?? []).length, 8, "the band table's eight rate cells");
  assert.equal((t.match(/<th className="py-1 pr-3 text-right font-medium">(Arm|Band sample) EXPLODE_/g) ?? []).length, 4);
  assert.match(t, /<th className="py-1 pr-3 font-medium">Band<\/th>/);
});

test("the as-of check route: a record names its report, or the newest seen by its write time, and says if it was seen after the close", async () => {
  const { checkRecord, sig3AsofCheck } = await import("./asof-check.server.ts");
  const close = sessionCloseMs(D)!;
  const iso = (ms: number) => new Date(ms).toISOString();
  const dates = [{ date: "S2", firstSeen: iso(close + 3600_000), complete: true }, { date: "S1", firstSeen: iso(close - 9 * 86_400_000), complete: true }];
  assert.deepEqual(checkRecord("squeeze-watch-day", D, { writtenAt: iso(close + 2 * 3600_000) }, dates), { kind: "squeeze-watch-day", day: D, writtenAt: iso(close + 2 * 3600_000), siDate: "S2", siFirstSeen: dates[0].firstSeen, named: false, afterClose: true });
  assert.equal(checkRecord("squeeze-watch-day", D, { writtenAt: iso(close + 1800_000) }, dates).siDate, "S1", "written before the report was seen");
  assert.equal(checkRecord("squeeze-v2-day", D, { writtenAt: iso(close + 2 * 3600_000), siDate: "S1", siFirstSeen: dates[1].firstSeen }, dates).afterClose, false, "a record from this deploy names the report it read");
  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values ('short-interest-index', ${JSON.stringify({ dates, probes: {} })}::jsonb, now())`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('squeeze-watch-day', 'day', ${D}, now(), 1, ${JSON.stringify({ day: D, writtenAt: iso(close + 2 * 3600_000), scored: [] })}::jsonb)`;
  const before = await sql<{ n: number }>`select count(*)::int as n from estimates`;
  const got = await sig3AsofCheck(sql);
  assert.equal(got.squeeze.afterClose, 1);
  assert.deepEqual(got.squeeze.afterCloseDays, [D]);
  assert.deepEqual(got.laggard, []);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n, before[0].n, "read-only");
});

test("own-cost re-read: names under $10 are charged the site's line; the registered figures are untouched", async () => {
  const { reread, rereadMean, siteCost, recordCost, extraCost } = await import("./own-cost.ts");
  assert.deepEqual([siteCost(4.99), siteCost(5), siteCost(9.99), siteCost(10)], [0.02, 0.01, 0.01, 0.005]);
  assert.deepEqual([recordCost(4.99), recordCost(5), recordCost(10)], [0.01, 0.005, 0.005]);
  assert.equal(extraCost(25), 0);
  const closes = new Map([["LOW", 3], ["MID", 7], ["BIG", 40]]);
  const r = reread([["LOW", 0.05], ["MID", 0.02], ["BIG", -0.01], ["NOCLOSE", 0.3]], closes);
  assert.equal(r.n, 3);
  assert.equal(r.under10, 2);
  assert.equal(r.recorded, Math.round(((0.05 + 0.02 - 0.01) / 3) * 1e6) / 1e6);
  assert.equal(r.ownCost, Math.round(((0.05 - 0.01 + 0.02 - 0.005 - 0.01) / 3) * 1e6) / 1e6, "lower by the extra cost of the names under $10");
  const m = rereadMean(0.01, 2, [3, 40]);
  assert.deepEqual(m, { recorded: 0.01, ownCost: 0.005, n: 2, under10: 1, exact: true });
  assert.equal(rereadMean(0.01, 3, [3, 40]).exact, false);
});

test("own-cost re-read route: reads graded Best, every-listing and Opportunities sessions and writes nothing", async () => {
  const sql = await migratedDb();
  const { sig3OwnCost } = await import("./own-cost.server.ts");
  const empty = await sig3OwnCost(sql);
  assert.deepEqual([empty.best.length, empty.wide.length, empty.opps.length], [0, 0, 0], "no graded session: nothing to re-read");
  const ins = (kind: string, detail: unknown, outcome: unknown) => sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, outcome, graded_at) values (${kind}, 'stocks', ${D}, now(), 1, ${JSON.stringify(detail)}::jsonb, ${outcome == null ? null : JSON.stringify(outcome)}::jsonb, ${outcome == null ? null : new Date().toISOString()}::timestamptz)`;
  await ins("screener4-best-day", { top: [["LOW", "b", 1, 3], ["BIG", "b", 1, 40]], pool: [] }, null);
  await ins("screener4-best-5", { day: D }, { names: [["LOW", 0.05], ["BIG", 0.01]] });
  await ins("screener2-wide-day", { rows: [["LOW", "buy", 1, 3, 2e6, "liquid"], ["THIN", "buy", 1, 3, 1e5, "thin"]] }, { names: [["LOW", "buyLiquid", 0.04], ["THIN", "buyThin", 0.2]] });
  await ins("screener3-opps-day", { rows: [["LOW", 2, "rv", 3, "liquid"], ["GONE", 2, "rv", 8, "liquid"], ["BIG", 1, "r", 40, "liquid"]] }, { agree: { n: 1, mean: 0.03 }, alone: { n: 1, mean: 0.01 }, unlabelledLast: [["GONE", D, -0.1]] });
  const before = (await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n;
  const got = await sig3OwnCost(sql);
  assert.deepEqual(got.best.map((b) => [b.horizon, b.n, b.recorded, b.ownCost]), [[5, 2, 0.03, 0.025]]);
  assert.deepEqual(got.wide.map((w) => [w.horizon, w.n, w.recorded, w.ownCost]), [[20, 1, 0.04, 0.03]], "only the judged arm");
  assert.equal(got.opps.length, 1);
  assert.deepEqual([got.opps[0].agree.ownCost, got.opps[0].alone.ownCost, got.opps[0].exact], [0.02, 0.01, true]);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from estimates`)[0].n, before, "read-only");
});

test("STRONG stays an ordering word: its hover says so and claims no edge", async () => {
  const { STRONG_NOTE } = await import("./strong.ts");
  assert.match(STRONG_NOTE, /ordering word/);
  assert.match(STRONG_NOTE, /no tested edge/);
  assert.doesNotMatch(STRONG_NOTE, /\b(beats?|outperforms?|more likely|proven)\b/);
  assert.match(read("src/components/signal-card.tsx"), /title=\{strength === "strong" \? STRONG_NOTE : undefined\}>\{strength\}<\/span>/);
});

test("family amendment: the 16 unscored signals-2026-12-08 entries are amended, the 9 scored are not", () => {
  const reg = JSON.parse(read("research/register.json")) as { entries: Array<{ id: string; family?: string; amends?: string[]; notAmended?: string[] }> };
  const a = reg.entries.find((e) => e.id === "2026-12-24-sig3-family-placebo-gross-one-sided")!;
  const fam = reg.entries.filter((e) => e.family === "signals-2026-12-08" && /-sig-\d\d-/.test(e.id)).map((e) => e.id);
  assert.equal(fam.length, 25);
  assert.equal(a.amends!.length, 16);
  assert.equal(a.notAmended!.length, 9);
  assert.deepEqual([...a.amends!, ...a.notAmended!].sort(), [...fam].sort());
  for (const n of ["02", "03", "04", "09", "12", "15", "17", "19", "25"]) assert.ok(a.notAmended!.some((id) => id.includes(`-sig-${n}-`)), `sig-${n} is scored and stays as scored`);
});
