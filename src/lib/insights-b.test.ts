// Insights round, stage B (2026-12-12): the forward scorecard ("How our calls are doing"), the table of what passed,
// the history-says lines on Today, and the power-method figure beside the scored two-way figure.
//
//   node --experimental-strip-types --test src/lib/insights-b.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BANDS, CHANCE_KINDS, KIND_LINKS, MIN_FOR_BANDS, NO_FORWARD_RECORD, OVERDUE_GRACE_DAYS, calibrationOf, recordLines, scorecardHeadline, stateOf, whyOf, type BandRow, type KindRow } from "./call-scorecard.ts";
import { callScorecard } from "./call-scorecard.server.ts";
import { lead, passedHeadline, passedTable, type TestLite } from "./passed-table.ts";
import { HISTORY_FORWARD_ID, cellFigures, historyToday, holidayAfter, sessionInView } from "./history-today.ts";
import { historyResults } from "./history-results.ts";
import { DEVIG_TWO_WAY_TEST, fairPair, fairPairPower, powerBeside } from "./outside/espn.ts";
import { power } from "./bet-models/devig.ts";
import { LEDGER, verdictFor, type RegisterEntry } from "./test-ledger.ts";
import { PAUSE_KEYS } from "./source-watch.ts";
import { STEP_PLAN } from "./jobs/lanes.ts";
import { isSession, nextSession, nyseHolidays, previousSession } from "./nyse-calendar.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: RegisterEntry[] }).entries;
const NOW = Date.parse("2026-12-12T18:00:00Z");
const DAY = 86400_000;
const ago = (d: number) => new Date(NOW - d * DAY).toISOString();

// ------------------------------------------------------------------ said versus happened

test("calibration: bands, means, the miss score against the overall rate, and 'too few' under the minimum", () => {
  const def = CHANCE_KINDS.find((c) => c.kind === "earnings-beat")!;
  const rows: BandRow[] = [
    { kind: "earnings-beat", band: 2, n: 40, said: 0.5, happened: 0.6, sq: 40 * (0.6 * 0.25 + 0.4 * 0.25) },
    { kind: "earnings-beat", band: 3, n: 60, said: 0.7, happened: 0.75, sq: 60 * (0.75 * 0.09 + 0.25 * 0.49) },
    { kind: "earnings-beat", band: 4, n: 5, said: 0.9, happened: 0.2, sq: 5 * (0.2 * 0.01 + 0.8 * 0.81) },
    { kind: "crowd", band: 0, n: 999, said: 0.1, happened: 0.1, sq: 1 },
  ];
  const c = calibrationOf(def, rows);
  assert.equal(c.n, 105);
  assert.equal(c.bands.length, BANDS);
  assert.ok(Math.abs(c.said! - (40 * 0.5 + 60 * 0.7 + 5 * 0.9) / 105) < 1e-12);
  assert.ok(Math.abs(c.happened! - (24 + 45 + 1) / 105) < 1e-12);
  assert.ok(Math.abs(c.baseBrier! - c.happened! * (1 - c.happened!)) < 1e-12);
  assert.equal(c.bands[4].thin, true, "five rows is too few for a band");
  assert.ok(Math.abs(c.worstGap! - 10) < 1e-9, "the thin band's 70-point gap is not the headline gap");
  assert.match(c.line, /^105 graded\. Said 63% on average; it happened 67% of the time\. The widest band gap is 10 points\. Miss score 0\.\d{4}, (better|worse) than always saying the overall rate \(0\.\d{4}\)\.$/);
  const few = calibrationOf(def, [{ kind: "earnings-beat", band: 3, n: MIN_FOR_BANDS - 1, said: 0.7, happened: 0.5, sq: 10 }]);
  assert.match(few.line, /too few to read/);
  assert.equal(calibrationOf(def, []).line, "No graded row yet: nothing to compare.");
});

test("chance kinds: each has a writer in code whose stored figure is a chance, and a registered test where one is named", () => {
  const src = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  const ledger = src("./ledger.server.ts");
  assert.match(ledger, /\["btc15", "BTC-USD", pulse\.settle, pulse\.settle, Math\.max\(est\.pAbove, 1 - est\.pAbove\)/);
  assert.match(ledger, /rows\.push\(\["game", game\.id, "line", due, Math\.max\(game\.homeWin, 1 - game\.homeWin\)/);
  assert.match(ledger, /rows\.push\(\["crowd", row\.ticker, day, due, row\.crowd,/);
  assert.match(src("./earnings-outlook.server.ts"), /\$\{o\.chance\.chance\}::float8/);
  assert.match(src("./revgrowth-forward.server.ts"), /quoted: row\.detail\.pGrow/);
  assert.match(src("./revgrowth-forward.server.ts"), /\(detail\.pGrow >= 0\.5\) === \(o\.grew === 1\)/, "graded as whether the likelier call was right: a 'side' kind");
  assert.deepEqual(CHANCE_KINDS.filter((c) => c.basis === "side").map((c) => c.kind), ["revgrowth-est"]);
  for (const c of CHANCE_KINDS) if (c.registerId) assert.ok(register.some((e) => e.id === c.registerId), `${c.registerId} is registered`);
  for (const [kind, link] of Object.entries(KIND_LINKS)) {
    if (link.pause) assert.ok(PAUSE_KEYS[link.pause], `${kind}: ${link.pause} is a stored pause key`);
    for (const s of link.steps ?? []) assert.ok(STEP_PLAN[s], `${kind}: "${s}" is a collector step`);
  }
  for (const n of NO_FORWARD_RECORD) for (const id of n.history.match(/\d{4}-\d{2}-\d{2}-[a-z0-9-]+/g) ?? []) assert.ok(register.some((e) => e.id === id), `${id} is registered`);
});

test("no-record list: the history words are each test's verdict", async () => {
  const word = async (id: string) => (await verdictFor(id, register)).verdict;
  const said = (id: string) => NO_FORWARD_RECORD.find((n) => n.history.includes(id))!.history;
  // models5 stage A (2026-12-13): the weekly and monthly ranges and the 12-month range now have a forward record
  // (2026-12-12-m5-shown-ranges-forward), so they leave the no-record list.
  for (const id of ["2026-12-02-range-calibration", "2026-12-02-price-target-12m"]) assert.ok(!NO_FORWARD_RECORD.some((n) => n.history.includes(id)), `${id} is recorded now`);
  assert.equal(await word("2026-12-07-sentiment-gauges-history"), "passed in part");
  assert.match(said("2026-12-07-sentiment-gauges-history"), /^passed in part on history/);
  assert.equal(await word("2026-12-02-options-implied-swing"), "did not pass");
  assert.match(said("2026-12-02-options-implied-swing"), /did not pass/);
});

// ------------------------------------------------------------------ every record's state

const row = (o: Partial<KindRow>): KindRow => ({ kind: "k", written: 10, closed: 5, scored: 5, hits: 3, waiting: 5, overdue: 0, oldestOverdue: null, nextDue: ago(-3), lastWritten: ago(1), lastGraded: ago(1), ...o });

test("state: overdue with no recent grade is 'not grading'; with a recent one 'behind'; the reason is only what is stored", () => {
  assert.equal(stateOf(row({}), NOW), "grading");
  assert.equal(stateOf(row({ closed: 0, scored: 0, lastGraded: null }), NOW), "waiting");
  assert.equal(stateOf(row({ overdue: 4, oldestOverdue: ago(9), lastGraded: ago(1) }), NOW), "behind");
  assert.equal(stateOf(row({ overdue: 4, oldestOverdue: ago(9), lastGraded: ago(8) }), NOW), "not grading");
  assert.equal(stateOf(row({ overdue: 4, oldestOverdue: ago(9), lastGraded: null }), NOW), "not grading");
  assert.equal(stateOf(row({ waiting: 0, lastWritten: ago(30) }), NOW), "stopped");
  assert.equal(stateOf(row({ waiting: 0, lastWritten: ago(2) }), NOW), "grading");

  const stalled = row({ kind: "earnings-beat", overdue: 12, oldestOverdue: ago(20.5), lastGraded: ago(15) });
  const pauses = [{ key: "analyst-insider-refusal", source: PAUSE_KEYS["analyst-insider-refusal"].source, at: ago(16) }];
  const why = whyOf(stalled, "not grading", pauses, [], 40, NOW)!;
  assert.match(why, /^12 rows are past due, the oldest by 20 days; the last grade was on 2026-11-27\. Not grading: source refused since 2026-12-08 \(api\.nasdaq\.com\); it is not asked again/, "bets13: the refused list's date, not the pause row's");
  assert.doesNotMatch(why, /does not say why/);

  const skipped = whyOf(row({ kind: "squeeze-watch-day", overdue: 3, oldestOverdue: ago(6), lastGraded: null }), "not grading", [], [{ step: "grade squeeze watch", times: 7 }], 40, NOW)!;
  assert.match(skipped, /none has ever been graded\. Its step "grade squeeze watch" was skipped for want of time in 7 of the last 40 collector runs\.$/);
  assert.match(whyOf(row({ kind: "squeeze-watch-day", overdue: 3, oldestOverdue: ago(6) }), "behind", [], [], 40, NOW)!, /was not skipped for time in the last 40 runs; the database does not say why it is behind\.$/);
  assert.match(whyOf(row({ kind: "something-else", overdue: 1, oldestOverdue: ago(6) }), "not grading", pauses, [{ step: "grade squeeze watch", times: 7 }], 40, NOW)!, /The database does not say why: no stored pause or skipped step is linked to this record\.$/, "an unlinked record is never given another record's reason");
  assert.equal(whyOf(row({}), "grading", pauses, [], 40, NOW), null);

  const lines = recordLines([row({ kind: "a" }), stalled, row({ kind: "b", closed: 0, scored: 0, lastGraded: null }), row({ kind: "c", waiting: 0, lastWritten: ago(40) })], pauses, [], 40, NOW);
  // audit17 (owner 2026-12-24: keep holding the Nasdaq records): earnings-beat's source is gated, so it is held, not "not grading".
  assert.deepEqual(lines.map((l) => [l.kind, l.state]), [["c", "stopped"], ["earnings-beat", "held"], ["b", "waiting"], ["a", "grading"]]);
  assert.equal(scorecardHeadline(lines), "4 records are kept. 1 are grading, 1 have nothing due yet, 0 are not grading, 1 is held because its source refused the site (api.nasdaq.com), and 1 has had nothing new written for 14 days.");
});

test("the scorecard read: counts, overdue, bands and the collector's skipped steps, from stored rows only", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table collector_runs (id bigserial primary key, at timestamptz not null default now(), ok boolean not null, ms integer not null, note text not null);`);
  const sql = Object.assign(async () => [], { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows }) as never;
  const ins = (kind: string, i: number, made: number, due: number, quoted: number | null, graded: number | null, hit: boolean | null) =>
    pg.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ($1, $2, $3, $4, $5, $6, '{}', $7, $8)`, [kind, `s${i}`, "x", ago(made), ago(due), quoted, graded == null ? null : ago(graded), hit]);
  // earnings-beat: 60 graded at 0.7 (45 beat), 8 overdue with no grade for 15 days.
  for (let i = 0; i < 60; i++) await ins("earnings-beat", i, 40, 20, 0.7, 15, i < 45);
  for (let i = 60; i < 68; i++) await ins("earnings-beat", i, 30, 10, 0.6, null, null);
  // revgrowth-est: a "side" kind. pGrow 0.2 with the call right is a said chance of 0.8.
  for (let i = 0; i < 4; i++) await ins("revgrowth-est", i, 5, 3, 0.2, 1, i < 3);
  // A day record: closed with no yes or no, one waiting and not due.
  await ins("confluence-day", 0, 14, 3, 6, 1, null);
  await ins("confluence-day", 1, 1, -13, 4, null, null);
  // A row whose stored figure is not a chance never reaches a band.
  await ins("btc15", 0, 3, 2, 1.7, 1, true);
  await pg.query(`insert into kv (key, value, at) values ('analyst-insider-refusal', $1, $2)`, [JSON.stringify({ host: "api.nasdaq.com", status: 403, at: ago(16) }), ago(16)]);
  // Run notes dated by the database's own clock: COLLECTOR_ROWS_SQL reads the last 7 days by now() in SQL, so a fixed
  // calendar date here aged out once the real date passed 2026-12-18 (time bomb found 2026-12-19, ops1).
  await pg.query(`insert into collector_runs (at, ok, ms, note) values (now() - interval '1 day', true, 50000, $1), (now() - interval '1 day', true, 50000, $2), (now() - interval '1 day', true, 1, 'started')`, ["via schedule · grade crowd 5 graded (3 s) · grade squeeze watch skipped: out of time · halts skipped: out of time", "via schedule · grade crowd 2 graded (2 s)"]);

  const card = await callScorecard(sql, NOW);
  const eb = card.records.find((r) => r.kind === "earnings-beat")!;
  // audit17: held by api.nasdaq.com's standing refusal (owner 2026-12-24: keep holding), amber, with the held words.
  assert.deepEqual([eb.written, eb.closed, eb.scored, eb.hits, eb.waiting, eb.overdue, eb.state, eb.stateWords], [68, 60, 60, 45, 8, 8, "held", "held: api.nasdaq.com refused since 12-08"]);
  assert.match(eb.why!, /^Held, not failed: api\.nasdaq\.com refused this site on 2026-12-08/);
  assert.equal(card.records[0].kind, "earnings-beat", "nothing is not grading here, so the held record with the most overdue comes first");
  const cd = card.records.find((r) => r.kind === "confluence-day")!;
  assert.deepEqual([cd.written, cd.closed, cd.scored, cd.waiting, cd.overdue, cd.state], [2, 1, 0, 1, 0, "grading"]);
  const cal = card.calibrations.find((c) => c.kind === "earnings-beat")!;
  assert.deepEqual([cal.n, cal.bands[3].n, cal.bands[3].happened], [60, 60, 0.75]);
  const side = card.calibrations.find((c) => c.kind === "revgrowth-est")!;
  assert.deepEqual([side.n, side.bands[4].n, side.bands[4].said, side.bands[4].happened], [4, 4, 0.8, 0.75]);
  assert.equal(card.calibrations.find((c) => c.kind === "btc15")!.n, 0, "a stored figure outside 0 to 1 is left out");
  assert.deepEqual(card.pauses.map((p) => p.key), ["analyst-insider-refusal"]);
  assert.deepEqual([card.collector?.runs, card.collector?.starved, card.collector?.gradingSkipped], [2, 1, 1]);
  assert.deepEqual(card.collector?.skipped.map((s) => s.step).sort(), ["grade squeeze watch", "halts"]);
  assert.deepEqual(card.afterCost.map((a) => [a.section, a.written, a.graded]), [["bets", 0, 0], ["movers", 0, 0], ["stocks", 0, 0], ["coins", 0, 0]], "the four lists' own records, empty here");
  assert.deepEqual(card.notes, []);
  await pg.exec("drop table collector_runs");
  const blind = await callScorecard(sql, NOW);
  assert.equal(blind.collector, null);
  assert.ok(blind.notes.some((n) => n.includes("run notes could not be read")), "a read that failed is said, not hidden");
  // audit17: earnings-beat and revgrowth-est read api.nasdaq.com (gated since 2026-12-08): both held, never "grading" or "not grading".
  assert.equal(card.headline, "4 records are kept. 2 are grading, 0 have nothing due yet, 0 are not grading, and 2 are held because their source refused the site (api.nasdaq.com).");
  assert.equal(OVERDUE_GRACE_DAYS, 2);
});

// ------------------------------------------------------------------ what passed

test("passed table: the register's own passes, newest first, in the results files' words", async () => {
  const t = (o: Partial<TestLite>): TestLite => ({ id: "x", date: "2026-12-01", name: null, claim: "The claim. More.", verdict: "passed", said: null, parts: null, ...o });
  const table = passedTable([
    t({ id: "a", date: "2026-12-02", said: "PASS" }),
    t({ id: "b", date: "2026-12-08", name: "Named", said: "Top fifth beat the rest by 0.66% a month (t 4.12). It held in both halves. A third sentence." }),
    t({ id: "c", verdict: "passed in part", parts: { passed: ["one"], not: [{ verdict: "no edge", items: ["two", "three"] }] } }),
    t({ id: "d", verdict: "did not pass" }),
    t({ id: "e", verdict: "running" }),
  ]);
  assert.deepEqual(table.passed.map((r) => r.id), ["b", "a"]);
  assert.equal(table.passed[0].title, "Named");
  assert.equal(table.passed[0].found, "Top fifth beat the rest by 0.66% a month (t 4.12). It held in both halves.", "a decimal is not a sentence end");
  assert.equal(table.passed[1].found, "The claim. More.", "a file that says only PASS shows the registered claim");
  assert.deepEqual([table.part[0].passedParts, table.part[0].notParts], [["one"], 2]);
  assert.match(passedHeadline(table), /^2 of 5 registered tests passed and 1 passed in part; 1 did not pass\./);
  assert.equal(lead("x".repeat(500)).length <= 321, true);
  assert.equal(lead(null), "");

  // On the real register: the counts are the test ledger's.
  const real: TestLite[] = [];
  for (const e of register) {
    const o = await verdictFor(e.id, register);
    real.push({ id: e.id, date: String(e.registered ?? ""), name: o.name ?? null, claim: String(e.claim ?? ""), verdict: o.verdict, said: o.said ?? null, parts: o.parts ?? null });
  }
  const live = passedTable(real);
  assert.equal(live.total, register.length);
  assert.ok(live.passed.length >= 12 && live.part.length >= 24, `passed ${live.passed.length}, in part ${live.part.length}`);
  for (const r of [...live.passed, ...live.part]) assert.ok(r.title.length > 0 && r.found.length > 0, `${r.id} has words`);
});

// ------------------------------------------------------------------ history says, on Today

test("history today: the pre-holiday line only before a weekday closure, with the results file's figures", () => {
  const cellS1 = historyResults.seasonality.cells.find((c) => c.id === "S1")!;
  assert.equal(cellS1.verdict, "passed");
  // Christmas 2026 is a Friday: Thursday 24 December is the session before it.
  assert.ok(nyseHolidays(2026).has("2026-12-25"));
  assert.equal(holidayAfter("2026-12-24"), "2026-12-25");
  assert.equal(holidayAfter("2026-12-18"), null, "a weekend is not a holiday");
  const morning = Date.parse("2026-12-24T14:00:00Z");
  assert.equal(sessionInView(morning), "2026-12-24");
  const v = historyToday(morning, null);
  assert.deepEqual(v.lines.map((l) => l.id), ["S1"]);
  assert.equal(v.lines[0].title, "Today is the session before a market holiday (closed Fri 25 Dec)");
  assert.ok(v.lines[0].text.includes(cellFigures(cellS1 as never)));
  assert.match(cellFigures(cellS1 as never), /^\+0\.27% before 2006, \+0\.13% since \(t 2\.0 since: two standard errors on its own\)$/);
  assert.ok(v.lines[0].text.includes(`beat T-bills ${Math.round((cellS1.heldOut.hitFlagged ?? 0) * 100)} times in 100 since 2006 against ${Math.round((cellS1.heldOut.hitOther ?? 0) * 100)}`));
  assert.match(v.lines[0].caveat, /Passed on history only, before costs\. The forward record is filling in; no model, buying window, order or size uses it\./);
  assert.equal(v.priceRead, false);
  // The evening before: the line is about the next session.
  const eve = historyToday(Date.parse("2026-12-23T23:00:00Z"), null);
  assert.equal(eve.session, "2026-12-24");
  assert.equal(eve.lines[0].title, "Thu 24 Dec is the session before a market holiday (closed Fri 25 Dec)");
  // An ordinary day says nothing.
  assert.deepEqual(historyToday(Date.parse("2026-12-15T15:00:00Z"), null).lines, []);
  assert.ok(register.some((e) => e.id === HISTORY_FORWARD_ID) && LEDGER[HISTORY_FORWARD_ID]);
});

test("history today: the price readings need over five years of closes, leave out an unfinished bar, and fire only at an extreme", () => {
  const now = Date.parse("2026-12-15T15:00:00Z"); // a Tuesday, mid-session
  const days: string[] = [previousSession("2026-12-15")];
  while (days.length < 1400) days.unshift(previousSession(days[0]));
  const at = (d: string) => Date.parse(`${d}T21:00:00Z`);
  // A zig-zag with no trend, then the worst 5 sessions of the record at the end.
  const calm = days.map((d, i) => ({ t: at(d), c: 100 * (1 + 0.004 * ((i * 7) % 5 - 2)) }));
  assert.deepEqual([historyToday(now, calm).priceRead, historyToday(now, calm).lines.length], [true, 0]);
  const fell = calm.map((b, i) => (i >= calm.length - 5 ? { ...b, c: b.c * (1 - 0.03 * (i - (calm.length - 6))) } : b));
  const v = historyToday(now, fell);
  assert.deepEqual(v.lines.map((l) => l.id), ["W5-5"]);
  assert.match(v.lines[0].caveat, /did not hold on its own since 2006/);
  assert.ok(Math.abs(historyResults.extremes.cells.find((c) => c.id === "W5-5")!.heldOut.t as number) < 1.96, "which is what the results file says");
  const rose = calm.map((b, i) => (i >= calm.length - 20 ? { ...b, c: b.c * (1 + 0.012 * (i - (calm.length - 21))) } : b));
  assert.deepEqual(historyToday(now, rose).lines.map((l) => l.id), ["B20"]);
  // Today's unfinished bar (a crash in progress) is not read as a close.
  const live = [...calm, { t: Date.parse("2026-12-15T15:00:00Z"), c: 50 }];
  assert.equal(historyToday(now, live).lines.length, 0);
  assert.equal(historyToday(now, calm.slice(-300)).priceRead, false);
  assert.ok(isSession("2026-12-15") && nextSession("2026-12-15") === "2026-12-16");
});

// ------------------------------------------------------------------ the power-method figure beside the scored one

test("two-way de-vig: the power figure is beside, never in place; its test is registered and not yet run", async () => {
  const plain = fairPair(-400, 300)!;
  const pow = fairPairPower(-400, 300)!;
  assert.ok(Math.abs(plain[0] + plain[1] - 1) < 1e-12 && Math.abs(pow[0] + pow[1] - 1) < 1e-9);
  assert.ok(pow[0] > plain[0], "the power method takes more of the margin from the long shot");
  assert.deepEqual(pow.map((x) => Math.round(x * 1e6)), power([1 / 0.8, 1 / 0.25])!.map((x) => Math.round(x * 1e6)));
  const even = fairPairPower(-110, -110)!;
  assert.ok(Math.abs(even[0] - 0.5) < 1e-9, "an even line is the same by both methods");
  assert.equal(fairPairPower(null, 300), null);
  assert.equal(fairPairPower(150, 150), null, "a book with no margin is left alone");
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const s = powerBeside(-400, 300, "Home", 0, pct);
  assert.equal(s, ` By the power method the same lines give Home ${pct(pow[0])}; that method passed the site's test on three-way soccer odds only, and its test on two-way lines like these is written down and not yet run, so the first figure is the one the site scores.`);
  assert.equal(powerBeside(null, 300, "Home", 0, pct), "");
  const e = register.find((x) => x.id === DEVIG_TWO_WAY_TEST);
  assert.ok(e && e.registered === "2026-12-12");
  assert.match(String(e.passRule), /t >= 2\.0 in BOTH halves/);
  assert.equal((await verdictFor(DEVIG_TWO_WAY_TEST, register)).verdict, "not yet run");
  assert.equal((await verdictFor("2026-12-02-devig-method", register)).verdict, "passed");
  // The readers still score the plain figure: the sentence is appended after it.
  for (const f of ["./outside/nfl-lines.ts", "./outside/basketball-model.ts", "./outside/mma.ts"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.match(src, /fairPair\(/);
    assert.match(src, /cut (is )?taken out\.\$\{[^`]*powerBeside\(/, `${f}: the power sentence follows the plain one`);
  }
});
