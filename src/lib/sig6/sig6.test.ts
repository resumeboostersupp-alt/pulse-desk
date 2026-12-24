// sig6 (signals audit round 6 of 20, 2026-12-24). Register 2026-12-24-sig6-monthly-on-time. No network: every test
// runs under scripts/no-real-fetch.mjs, and nothing here calls fetch. Dates are the stored rows' own (past), so the
// clock-ahead runner changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { counted, deadlineOf, factorTally, lateMonthsLine, madeAtMs, monthDeadline, onTime, sessionDeadline } from "./on-time.ts";
import { MONTH_KINDS, SESSION_KINDS, factorRecord, monthEndNotes, onTimeCheck, summarise } from "./on-time.server.ts";

aliasImports({ "@/lib/db": DB_STUB });

test("the month-end cut-off is 13:30 UTC on the next month's first NYSE session", () => {
  assert.equal(monthDeadline("2026-10"), "2026-11-02T13:30:00.000Z"); // 1 November 2026 is a Sunday
  assert.equal(monthDeadline("2026-11"), "2026-12-01T13:30:00.000Z"); // a Tuesday session
  assert.equal(monthDeadline("2026-12"), "2027-01-04T13:30:00.000Z"); // New Year's Day holiday, then the weekend
  assert.equal(monthDeadline("2027-01"), "2027-02-01T13:30:00.000Z");
  assert.equal(monthDeadline("bad"), null);
});

test("a session row's cut-off is 13:30 UTC on the next session (Christmas and the weekend skipped)", () => {
  assert.equal(sessionDeadline("2026-12-23"), "2026-12-24T13:30:00.000Z");
  assert.equal(sessionDeadline("2026-12-24"), "2026-12-28T13:30:00.000Z");
  assert.equal(deadlineOf("2026-12-24"), "2026-12-28T13:30:00.000Z");
  assert.equal(deadlineOf("2026-12"), "2027-01-04T13:30:00.000Z");
  assert.equal(deadlineOf("x"), null);
});

test("made_at is read as UTC in both shapes the store prints", () => {
  assert.equal(madeAtMs("2026-12-02T19:33:21"), Date.parse("2026-12-02T19:33:21Z"));
  assert.equal(madeAtMs("2026-12-02 19:33:21.5+00"), Date.parse("2026-12-02T19:33:21.5Z"));
  assert.equal(madeAtMs(new Date("2026-12-02T19:33:21Z")), Date.parse("2026-12-02T19:33:21Z"));
  assert.equal(madeAtMs(null), null);
  assert.equal(madeAtMs("not a time"), null);
});

test("the live rows: the model portfolio's 2026-11 row and the Plays 2026-10 row were written late; Plays 2026-11 on time", () => {
  // Read 2026-12-24 11:34Z and 11:36Z (/api/collect?show=model-portfolio and show=factor).
  assert.equal(onTime("2026-11", "2026-12-02T19:33:21").onTime, false);
  assert.equal(onTime("2026-10", "2026-11-30T15:09:20").onTime, false);
  assert.equal(onTime("2026-11", "2026-12-01T00:07:00").onTime, true);
  // A row written on New Year's Day for December is on time; one written after 4 January's cut-off is not.
  assert.equal(onTime("2026-12", "2027-01-01T00:20:00Z").onTime, true);
  assert.equal(onTime("2026-12", "2027-01-04T13:31:00Z").onTime, false);
  // An unreadable time is never dropped.
  assert.equal(counted(onTime("2026-11", null)), true);
});

test("the Plays tally leaves a late month out and counts it as late", () => {
  const rows = [
    { slot: "2026-10", made_at: "2026-11-30T15:09:20", hit: true, graded: true, top: 0.05, all: 0.01 },
    { slot: "2026-11", made_at: "2026-12-01T00:07:00", hit: null, graded: false, top: null, all: null },
  ];
  assert.deepEqual(factorTally(rows), { months: 0, beat: 0, top: null, all: null, pending: 1, late: 1 });
  // Before sig6 one SQL count over every row: 1 of 1 months beaten, from a list written when November had traded.
  const onTimeRows = [{ ...rows[0], made_at: "2026-11-01T00:07:00" }, rows[1]];
  assert.deepEqual(factorTally(onTimeRows), { months: 1, beat: 1, top: 0.05, all: 0.01, pending: 1, late: 0 });
});

test("the late months' sentence names the month, the day written and the session missed", () => {
  const line = lateMonthsLine([onTime("2026-11", "2026-12-02T19:33:21")]);
  assert.equal(line, "November 2026's were written on 2 December 2026, later than the cut-off before December's first session (1 December 2026), so that month is shown but not counted in the forward record.");
  assert.equal(lateMonthsLine([onTime("2026-12", "2027-01-01T00:20:00Z")]), null);
  assert.equal(lateMonthsLine([]), null);
  assert.doesNotMatch(line ?? "", /NaN|undefined|Infinity/);
});

test("summarise: per-kind slots, late slots and unread times", () => {
  const out = summarise(
    [
      { kind: "factor", slot: "2026-10", made_at: "2026-11-30T15:09:20" },
      { kind: "factor", slot: "2026-11", made_at: "2026-12-01T00:07:00" },
      { kind: "screener4-best-day", slot: "2026-12-23", made_at: "2026-12-24T05:02:33" },
      { kind: "screener4-best-day", slot: "2026-12-22", made_at: null },
      { kind: "screener4-best-day", slot: "2026-12-25", made_at: "2026-12-26T05:02:33" },
    ],
    ["factor", "screener4-best-day", "signals1-day"],
  );
  assert.deepEqual(out.map((k) => [k.kind, k.slots, k.late.length, k.unread, k.newest]), [
    ["factor", 2, 1, 0, "2026-11"],
    ["screener4-best-day", 3, 0, 1, "2026-12-25"],
    ["signals1-day", 0, 0, 0, null],
  ]);
  // Christmas Day has no session: a session record dated on it is reported.
  assert.deepEqual(out.map((k) => k.notSession), [[], ["2026-12-25"], []]);
});

test("PGlite: the on-time check and the Plays record read the store as written", async () => {
  const sql = await migratedDb();
  const put = (kind: string, slot: string, made: string, graded: boolean, hit: boolean | null, outcome: unknown) =>
    sql`insert into estimates (kind, subject, slot, due_at, made_at, graded_at, hit, outcome, detail) values (${kind}, ${"s"}, ${slot}, now(), ${made}::timestamptz, ${graded ? new Date().toISOString() : null}::timestamptz, ${hit}, ${outcome == null ? null : JSON.stringify(outcome)}::jsonb, ${"{}"}::jsonb)`;
  await put("factor", "2026-10", "2026-11-30T15:09:20Z", true, true, { top: 0.05, all: 0.01 });
  await put("factor", "2026-11", "2026-12-01T00:07:00Z", false, null, null);
  await put("model-portfolio", "2026-11", "2026-12-02T19:33:21Z", false, null, null);
  await put("screener4-best-day", "2026-12-23", "2026-12-24T05:02:33Z", false, null, null);
  // The live buying-window shape: 2026-12-04 windows written during the 2026-12-07 session.
  await put("buying-window", "2026-12-04|cheap-arm-b", "2026-12-07T17:29:21Z", false, null, null);
  await put("buying-window", "2026-12-08|cheap-arm-b", "2026-12-08T21:38:56Z", false, null, null);
  assert.deepEqual(await factorRecord(sql), { months: 0, beat: 0, top: null, all: null, pending: 1, late: 1 });
  await sql`insert into kv (key, value, at) values ('model-portfolio-refusal', ${JSON.stringify({ host: "query1.finance.yahoo.com", status: 429, at: "2026-12-31T20:00:00.000Z" })}::jsonb, now())`;
  await sql`insert into collector_runs (ok, ms, note) values (true, 1000, ${"stocks · plays fresh · model portfolio done for 2026-11 · picks: history already holds 2026-11"}), (true, 1000, ${"plays 2401 ranked · model portfolio waits: the ranking is for 2026-11, not the month just ended"})`;
  const check = await onTimeCheck(sql, new Date("2026-12-24T12:00:00Z"));
  // The next month-end: December, readable from New Year's Day 00:00 UTC to 4 January 13:30 UTC (85.5 hours).
  assert.equal(check.monthEnd.month, "2026-12");
  assert.deepEqual(check.monthEnd.window, { opens: "2027-01-01T00:00:00.000Z", deadline: "2027-01-04T13:30:00.000Z", hours: 85.5 });
  assert.equal(check.monthEnd.modelPortfolio.row, null);
  assert.equal(check.monthEnd.plays.row, null);
  // A 429 at 20:00Z on 31 December would still pause the price host when the window opens.
  assert.equal(check.monthEnd.modelPortfolio.refusalCoversWindowOpen, true);
  assert.deepEqual(check.monthEnd.collector.notes.map((n) => n.notes), [["plays 2401 ranked", "model portfolio waits: the ranking is for 2026-11, not the month just ended"]]);
  assert.equal(check.kinds.length, MONTH_KINDS.length + SESSION_KINDS.length);
  assert.equal(check.late, 3);
  assert.deepEqual(check.kinds.filter((k) => k.late.length).map((k) => [k.kind, k.late[0].slot]), [["model-portfolio", "2026-11"], ["factor", "2026-10"], ["buying-window", "2026-12-04"]]);
  assert.equal(check.kinds.find((k) => k.kind === "screener4-best-day")?.late.length, 0);
});

test("PGlite: the model portfolio board shows a late month but leaves it out of the forward tally", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const { loadModelPortfolio } = await import("../model-portfolio.server.ts");
  const row = (slot: string, made: string, outcome: unknown) =>
    sql`insert into estimates (kind, subject, slot, due_at, made_at, graded_at, hit, outcome, detail) values (${"model-portfolio"}, ${"holdings"}, ${slot}, now(), ${made}::timestamptz, now(), ${true}, ${JSON.stringify(outcome)}::jsonb, ${JSON.stringify({ asOf: slot, cost: 0.001, turnover: 1, ranked: 900 })}::jsonb)`;
  await row("2026-11", "2026-12-02T19:33:21Z", { port: 0.03, yard: 0.01, from: "2026-11", to: "2026-12", months: 1 });
  await row("2026-12", "2027-01-01T00:20:00Z", { port: 0.02, yard: 0.01, from: "2026-12", to: "2027-01", months: 1 });
  await sql`insert into estimates (kind, subject, slot, due_at, made_at, detail) values (${"model-portfolio"}, ${"holdings"}, ${"2027-01"}, now(), ${"2027-02-01T00:20:00Z"}::timestamptz, ${"{}"}::jsonb)`;
  const board = await loadModelPortfolio(new Date("2027-02-02T00:00:00Z"));
  assert.equal(board.forwardMonths.length, 2);
  assert.deepEqual(board.forwardMonths.map((m) => [m.to, m.counted]), [["2026-12", false], ["2027-01", true]]);
  assert.equal(board.forward.graded, 1);
  assert.equal(board.forward.pending, 1);
  assert.equal(board.forward.ahead, 1);
  assert.equal(board.late.length, 1);
  assert.equal(board.late[0].slot, "2026-11");
  assert.match(lateMonthsLine(board.late) ?? "", /^November 2026's were written on 2 December 2026/);
});

test("the read-only route is mounted inside the database window", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../routes/api/jobs.ts", import.meta.url), "utf8");
  const at = src.indexOf('if (modeArg === "sig6-on-time" || modeArg === "sig6-liquidity")');
  assert.ok(at > 0, "the sig6-on-time mode is in /api/jobs");
  const block = src.slice(at, src.indexOf("\n          }\n", at));
  assert.match(block, /tickWindowOpen/);
  assert.match(block, /onTimeCheck/);
  assert.match(block, /liquidityCheck/);
  assert.doesNotMatch(block, /insert |update |delete /i);
});

test("a halt with no posted restart says when reading paused, while the halts reader is paused", async () => {
  const { haltNote, NO_RESTART_WORDS, pausedRestartWords } = await import("../halts.ts");
  const halt = { key: "OPTT|2026-12-23T10:09:00", symbol: "OPTT", name: "Ocean Power", market: "NYSE American", code: "T1", haltDate: "2026-12-23", haltTime: "10:09:00", haltAt: "2026-12-23T15:09:00.000Z", pauseThreshold: null, resumption: null, firstSeen: "2026-12-23T15:10:00.000Z", resumptionFirstSeen: null };
  const now = Date.parse("2026-12-24T11:00:00Z");
  // Before: the same words with or without a pause.
  assert.match(haltNote("OPTT", [halt] as never, now, null) ?? "", new RegExp(`${NO_RESTART_WORDS.replace(/\./g, "\\.")}$`));
  // After: the pause time (2026-12-24 06:07:48Z is 1:07 a.m. in New York) and that a later restart is not known.
  const paused = haltNote("OPTT", [halt] as never, now, null, "2026-12-24T06:07:48.992Z") ?? "";
  assert.match(paused, /Reading has been paused since 24 December at 1:07 a\.m\. New York time \(the feed refused this site\), so a later restart is not known here\.$/);
  assert.equal(pausedRestartWords("not a time", now), NO_RESTART_WORDS);
  assert.doesNotMatch(paused, /NaN|undefined|Infinity/);
});

test("the month-end notes keep the two steps' own words and drop the idle ones", () => {
  assert.deepEqual(monthEndNotes("stocks 2400 · plays fresh · model portfolio done for 2026-11 · grade model portfolio: model portfolio graded 0"), ["model portfolio: model portfolio graded 0"]);
  assert.deepEqual(monthEndNotes("plays skipped: only 12 stocks loaded · model portfolio skipped: 12 stocks loaded, newest month none"), ["plays skipped: only 12 stocks loaded", "model portfolio skipped: 12 stocks loaded, newest month none"]);
});

test("a signal's own windows line counts windows opened from the record's registered start (2026-12-07) only", async () => {
  const { recordOf, FORWARD_FROM } = await import("../buying-windows.ts");
  const row = (opened: string, rule: string | null) => ({ symbol: `S${opened}`, signalId: "cheap-arm-b", opened, endsOn: "2027-01-05", tier: 2 as const, rule, kind: "stock" as const, anchor: 8.16, r: null, spyR: null, baseR: null, baseUp: null, graded: false, missing: false, endClose: null });
  // The live shape: windows opened 2026-12-04 under the first version (written 2026-12-07 17:29Z), later ones under v2.
  const rows = [row("2026-12-04", null), row("2026-12-04", null), row("2026-12-08", "v2")];
  const rec = recordOf(rows as never);
  assert.equal(FORWARD_FROM, "2026-12-07");
  // Before sig6 the signal's line counted all 3; now the 2 opened before the record began are left to "earlier".
  assert.equal(rec.signals["cheap-arm-b"].opened, 1);
  assert.equal(rec.earlier?.opened, 2);
});

test("the liquidity check counts the newest session's BUYs by basis (PGlite)", async () => {
  const { basisSummary, liquidityCheck } = await import("./liquidity.server.ts");
  assert.deepEqual(basisSummary([{ in_scan: true, dv_basis: "usual", liquidity: "liquid", n: 58 }, { in_scan: true, dv_basis: "marketstack", liquidity: null, n: 200 }, { in_scan: false, dv_basis: "session", liquidity: null, n: 44 }]), {
    total: 302, liquid: 58, unknown: 244, byBasis: { usual: 58, marketstack: 200, session: 44 }, byLiquidity: { liquid: 58, unknown: 244 }, inScanUnknown: 200,
  });
  const sql = await migratedDb();
  const cols = await sql<{ column_name: string }>`select column_name from information_schema.columns where table_name = 'screener_rows'`;
  for (const c of ["in_scan", "dv_basis", "liquidity", "verdict", "kind", "day"]) assert.ok(cols.some((r) => r.column_name === c), `screener_rows has ${c}`);
  const out = await liquidityCheck(sql, Date.parse("2026-12-24T12:00:00Z"));
  assert.equal(out.session, "2026-12-23");
  assert.equal(out.total, 0);
  assert.doesNotMatch(out.note, /NaN|undefined/);
});
