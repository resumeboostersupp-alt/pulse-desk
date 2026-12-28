// The outside view's registered tests (betsmedia3 stage C): the daily forward record bet_view_marks, the grader's
// three cells, the history rebuild from stored point-in-time rows, and the once-only judgement on the fixed dates.
// Runs against an in-memory Postgres with every migration applied; nothing may ask an outside host.
//   node --experimental-strip-types --test src/lib/bet-outside/view-marks.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { gradeViewMarks, GRADE_RULE, type GradeMark, type GradeResult } from "./view-grade.ts";
import { historyMarks } from "./view-history.ts";
import type { OutsideRow } from "./outside-read.ts";

aliasImports();
const { writeOutsideViews, writeViewMarks, judgeViewTests, VIEW_JUDGE } = await import("./view.server.ts");

const mark = (i: number, o: Partial<GradeMark> = {}): GradeMark => ({ venue: i % 2 ? "kalshi" : "polymarket", eventId: `E${i}`, day: `2027-01-${String(1 + (i % 28)).padStart(2, "0")}`, version: 1, subject: ["Economy", "Crypto", "Sports", "Politics"][i % 4], outcomeId: `O${i}`, price: 0.4, bid: 0.39, ask: 0.41, feeRate: null, chance: 0.6, n: 1, weight: 0.8, gap: 0.2, verdict: "higher", sources: [{ source: "polymarket", kind: "exchange", weight: 0.8 }], ...o });
const res = (yes: boolean | null, at = "2027-03-01T00:00:00Z"): GradeResult => ({ yes, at });

test("the grader: one event once, at its first qualifying mark; the cells' sums; the pass rule; too few to tell", () => {
  // 400 events: the outside view says 60%, the market 40%; 70% of them come true, so the outside view is closer.
  const marks: GradeMark[] = [];
  const results = new Map<string, GradeResult>();
  for (let i = 0; i < 400; i++) {
    marks.push(mark(i));
    results.set(`${i % 2 ? "kalshi" : "polymarket"}|O${i}`, res(i % 10 < 7));
  }
  // A second, later mark of event 0 with a different reading never counts; nor a mark of another version.
  marks.push({ ...mark(0), day: "2027-02-20", chance: 0.01 });
  marks.push({ ...mark(1), eventId: "OTHER", version: 2 });
  const g = gradeViewMarks(marks, results, { version: 1, marksBy: "2027-06-15", settledBy: "2027-06-29" });
  const [v1, v2, v3] = g.cells;
  assert.equal(g.events, 400);
  assert.equal(v1.n, 400);
  // Per event: y=1: (0.4-1)^2 - (0.6-1)^2 = 0.2; y=0: 0.16 - 0.36 = -0.2. Mean 0.7*0.2 - 0.3*0.2 = 0.08.
  assert.ok(Math.abs(v1.mean! - 0.08) < 1e-9);
  assert.equal(v1.verdict, "passes");
  // Blend 0.5: y=1: 0.36 - 0.25 = 0.11; y=0: 0.16 - 0.25 = -0.09 → 0.7*0.11 - 0.3*0.09 = 0.05.
  assert.ok(Math.abs(v2.mean! - 0.05) < 1e-9);
  // V3 buys at the ask 0.41 plus the fee: Kalshi ceil(0.07*100*0.41*0.59*100) = 170 cents per 100 contracts, 1.7c each; Polymarket 5% x 0.41 x 0.59.
  assert.equal(v3.n, 400);
  // Odd events are Kalshi (3 in 5 come true), even ones Polymarket (4 in 5).
  const k = 0.6 - 0.41 - 0.017;
  const p = 0.8 - 0.41 - 0.05 * 0.41 * 0.59;
  assert.ok(Math.abs(v3.byVenue.kalshi.mean - Math.round(k * 10000) / 10000) < 1e-4);
  assert.ok(Math.abs(v3.byVenue.polymarket.mean - Math.round(p * 10000) / 10000) < 1e-4);
  assert.deepEqual(Object.keys(v1.bySources), ["one"]);
  assert.equal(g.leanOnOneSource, g.leans);

  // Under the minimum count: too few to tell, whatever the mean.
  const few = gradeViewMarks(marks.slice(0, 120), results, { version: 1, marksBy: "2027-06-15", settledBy: "2027-06-29" });
  assert.deepEqual(few.cells.map((c) => c.verdict), ["too few to tell", "too few to tell", "too few to tell"]);
  // One subject over 70% of enough events: does not pass (algo12: the entry keeps "too few" for the counts).
  const one = gradeViewMarks(marks.map((m) => ({ ...m, subject: "Sports" })), results, { version: 1, marksBy: "2027-06-15", settledBy: "2027-06-29" });
  assert.equal(one.cells[0].verdict, "does not pass");
  // A result known after the settle date does not count; a void never counts.
  const late = new Map([...results].map(([key, r]) => [key, res(r.yes, "2027-07-01T00:00:00Z")]));
  assert.equal(gradeViewMarks(marks, late, { version: 1, marksBy: "2027-06-15", settledBy: "2027-06-29" }).settledEvents, 0);
  // A market chance at the edges or a weight under the bar does not qualify for V1 and V2.
  const edge = gradeViewMarks([mark(1, { price: 0.99 }), mark(3, { weight: GRADE_RULE.minWeight - 0.01 })], results, { version: 1, marksBy: "2027-06-15", settledBy: "2027-06-29" });
  assert.deepEqual([edge.cells[0].n, edge.cells[2].n], [0, 2]);
  // "lean lower" buys against at 1 - bid.
  const lower = gradeViewMarks([mark(1, { verdict: "lower", chance: 0.2, gap: -0.2 })], new Map([["kalshi|O1", res(false)]]), { version: 1, marksBy: "2027-06-15", settledBy: "2027-06-29" });
  // Kalshi fee at 0.61: ceil(0.07*100*0.61*0.39*100) = 167 cents per 100 contracts.
  assert.ok(Math.abs(lower.cells[2].mean! - (1 - 0.61 - 0.0167)) < 1e-4);
});

test("the history rebuild uses the cards' own rules on stored rows: references 0.6, PredictIt 0.7, the quote's middle as the market", () => {
  const at = "2026-12-10T15:00:00.000Z";
  const marks = historyMarks(
    [
      { venue: "kalshi", id: "F-CUT", family: "fed", day: "2026-12-10", at, eventId: "KXFED", p: 0.2, sourceAsOf: "2026-12-10T14:00:00Z", bid: 0.09, ask: 0.11, feeRate: null },
      { venue: "kalshi", id: "F-HOLD", family: "fed", day: "2026-12-10", at, eventId: "KXFED", p: 0.8, sourceAsOf: "2026-12-10T14:00:00Z", bid: 0.88, ask: 0.9, feeRate: null },
      { venue: "kalshi", id: "NOQUOTE", family: "crypto", day: "2026-12-10", at, eventId: "KXB", p: 0.5, sourceAsOf: "", bid: null, ask: 0.5, feeRate: null },
    ],
    [{ venue: "kalshi", id: "F-CUT", source: "predictit", day: "2026-12-10", at, eventId: "KXFED", chance: 0.3, sourceAsOf: "2026-12-10T14:30:00Z", bid: 0.09, ask: 0.11 }, { venue: "kalshi", id: "F-CUT", source: "manifold", day: "2026-12-10", at, eventId: "KXFED", chance: 0.9, sourceAsOf: "", bid: 0.09, ask: 0.11 }],
  );
  assert.equal(marks.length, 2, "a bet-day with no two-sided quote gives no mark");
  assert.equal(marks[0].outcomeId, "F-HOLD", "within an event and day, the leading outcome first");
  const cut = marks.find((m) => m.outcomeId === "F-CUT")!;
  assert.equal(cut.n, 2, "manifold is not in the rebuild");
  assert.ok(Math.abs(cut.chance! - (0.2 * 0.6 + 0.3 * 0.7) / 1.3) < 1e-3);
  assert.ok(Math.abs(cut.price! - 0.1) < 1e-9);
  assert.equal(cut.subject, "Economy");
  assert.deepEqual(cut.sources.map((s) => s.kind).sort(), ["crowd", "reference"]);
});

const row = (source: string, kind: OutsideRow["kind"], outcomeId: string, chance: number, now: number): OutsideRow => ({ source, sourceName: source, kind, relation: "same", why: "Same question", question: "q", url: `https://${source}.example/q`, asOf: new Date(now - 3600_000).toISOString(), pairs: [{ outcomeId, label: "x", theirs: "x", chance }], chance: null, note: "", traders: null });

test("the forward record: once a day from 12:00 UTC, never rewritten, only events with a same-question source; judged once on its date", async () => {
  const sql = await migratedDb();
  const real = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input instanceof Request ? input.url : input));
    throw new Error("no network in this test");
  }) as typeof fetch;
  try {
    const noon = Date.parse("2026-12-14T13:00:00Z");
    const soon = new Date(noon + 10 * 86400_000).toISOString();
    const bet = (id: string, eventId: string, outcome: string, price: number, vol: number) =>
      sql.query(
        `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, change_hour, fee_rate, seen_at)
         values ('kalshi', $1, $2, 'Fed decision in January?', $3, 'Economics', $4, $5, $6, $7, 0, $8, 'https://x', false, '', '', null, null, null, now())`,
        // seen_at by the database's own clock: the stored board reads "seen in the last 12 hours" by now() in SQL,
        // so a fixed calendar date here would age out as the real date moves on (time bomb found 2026-12-19, ops1).
        [id, eventId, outcome, price, price - 0.01, price + 0.01, vol, soon],
      );
    // Not one-winner: the card orders by money traded (CUT first), the mark by price (HOLD first).
    await bet("KXJAN-CUT", "KXJAN", "Cut", 0.2, 90000);
    await bet("KXJAN-HOLD", "KXJAN", "Hold", 0.75, 10);
    await bet("KXNONE-1", "KXNONE", "Yes", 0.5, 5000);
    await sql.query(`insert into bet_outside (venue, event_id, read) values ('kalshi', 'KXJAN', $1::jsonb)`, [JSON.stringify({ v: 1, at: new Date(noon).toISOString(), state: "same", rows: [row("polymarket", "exchange", "KXJAN-CUT", 0.3, noon), row("polymarket", "exchange", "KXJAN-HOLD", 0.65, noon)], consensus: null, family: "fed", why: null, checked: { crowdMarkets: 0, crowdSources: [], crowdAt: null } })]);

    assert.match(await writeViewMarks(sql, [], Date.parse("2026-12-14T11:59:00Z")), /wait for 12:00 UTC/);
    assert.match(await writeOutsideViews(sql, { now: noon, ladder: false }), /1 view marks for 2026-12-14$/);
    const [m] = (await sql.query(`select * from bet_view_marks`)) as Array<Record<string, unknown>>;
    assert.equal(m.outcome_id, "KXJAN-HOLD", "the registered focus: the first outcome in price order that a source prices");
    assert.equal(m.version, 1);
    assert.equal(m.n, 1);
    assert.equal(m.verdict, "lower");
    assert.equal((m.sources as Array<{ source: string }>)[0].source, "polymarket");
    // A later run the same day writes nothing and changes nothing.
    await sql.query(`update bet_outside set read = jsonb_set(read, '{rows,1,pairs,0,chance}', '0.99')`);
    assert.match(await writeOutsideViews(sql, { now: noon + 3600_000, ladder: false }), /view marks written today \(1\)$/);
    assert.equal(((await sql.query(`select chance from bet_view_marks`)) as Array<{ chance: number }>)[0].chance, 0.65);
    // The next day: a new row.
    assert.match(await writeOutsideViews(sql, { now: noon + 86400_000, ladder: false }), /1 view marks for 2026-12-15$/);

    // Judgement: nothing before the date; once on it; never again.
    assert.equal(await judgeViewTests(sql, Date.parse("2026-12-30T12:00:00Z")), "view tests: nothing to judge yet");
    await sql.query(`insert into bet_refs (venue, id, family, day, at, event_id, event, outcome, p, low, high, source_as_of, bid, ask, test_id) values ('kalshi', 'F-HOLD', 'fed', '2026-12-09', '2026-12-09T13:00:00Z', 'KXFED', 'Fed decision in Dec 2026?', 'Fed maintains rate', 0.9, 0.85, 0.95, '2026-12-09T12:00:00Z', 0.8, 0.82, '')`);
    await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'F-HOLD', true, '2026-12-11T00:00:00Z')`);
    const said = await judgeViewTests(sql, Date.parse("2026-12-31T12:00:00Z"));
    assert.match(said, new RegExp(`${VIEW_JUDGE.history.id}: 1 events, 1 settled; V1 too few to tell \\(n 1\\), V2 too few to tell \\(n 1\\), V3 too few to tell \\(n 1\\)`));
    const [{ value }] = (await sql.query(`select value from kv where key = $1`, [VIEW_JUDGE.history.key])) as Array<{ value: { registerId: string; cells: Array<{ mean: number }> } }>;
    assert.equal(value.registerId, VIEW_JUDGE.history.id);
    assert.ok(Math.abs(value.cells[0].mean - ((0.81 - 1) ** 2 - (0.9 - 1) ** 2)) < 1e-4);
    assert.equal(await judgeViewTests(sql, Date.parse("2027-01-02T12:00:00Z")), "view tests: nothing to judge yet", "judged once, never again");
    assert.equal(calls.length, 0, "nothing asks an outside host");
  } finally {
    globalThis.fetch = real;
  }
});
