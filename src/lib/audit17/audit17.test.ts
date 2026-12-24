// audit17 (audit track round 6 of 20): the data, grading, formula and edge upgrades, on made-up rows and the notes the
// collector stored (db-audit failedBy at 05:00Z on 2026-12-24). No network, no database.
//
//   node --experimental-strip-types --test src/lib/audit17/audit17.test.ts
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fromBatch, seriesFeesDue, tickerBatches, DETAIL_TICKERS_PER_ASK, type KalshiBatch } from "./kalshi-batch.ts";
import { heldWords, NASDAQ_HELD_KINDS } from "./nasdaq-held.ts";
import { noteState, pauseWords, splitFailures } from "../collector-budget.ts";
import { laneVerdict, reEnableAnswer, replayLaneRows, type StoredLaneRow } from "../jobs/lane-verdict.ts";
import { judgeJobs, type JobsInput } from "../jobs/jobs-health.ts";
import { KIND_SOURCE_HOST } from "../health-daily.ts";
import { KIND_LINKS, recordLines, type KindRow } from "../call-scorecard.ts";
import { sourceState } from "../catalysts6/calendar6.ts";
import { fieldAtSets, fieldFee } from "../bets-strategy.ts";
import { compareGaps, type GapPairRow } from "../audit16/gap-recompute.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(root + p, "utf8");

// ------------------------------------------------------------------ data: a cooling-off pause is not a failure

// The 7 days' failed step notes the collector stored, as db-audit's failedBy listed them at 05:00Z on 2026-12-24.
const STORED = {
  pause: [
    "props agree grading failed: Kalshi is cooling off after a refusal",
    "props-book grading failed: Kalshi is cooling off after a refusal",
    "props-gate failed: Kalshi is cooling off after a refusal (0.0 s)",
  ],
  held: [
    "grade earnings beat stopped: not grading: source refused since 2026-12-08 (api.nasdaq.com); not asked again until the owner clears it, and never switched to ano",
    "cheap growth: sec check: 0 read, 0 with nothing usable; figures stopped: api.nasdaq.com refused this server; accel 2026-12-23 already written; revgrowth forward",
    "growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08",
    "analyst-insider: api.nasdaq.com refused (403) on 2026-12-08, not asked again until a person clears it",
    "options flow paused: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08; options big: all 23 ranked underlyings up to date (23 read for 2026-12-23)",
  ],
  fresh: [
    "crowd graded 0; stopped: Kalshi did not answer",
    "crowd 271; Kalshi could not be read for: Rates, Inflation, Jobs, Fuel, NBA, NFL",
    "props-book failed: Bovada 503",
    "weather forward 2026-12-23: 12 rows (STOPPED api.open-meteo.com refused (429); KNYC no crowd ranges for 2026-12-23)",
  ],
  degraded: [
    "crowd 111; partial: Kalshi is cooling off after a refusal; not read this run: Rates, Inflation, Jobs, Fuel, NBA, NFL (0.2 s)",
    "props-book partial: Kalshi is cooling off, the rest wait for the next run (0.3 s)",
  ],
};

test("a grader that met an exchange's cooling-off pause is a step cut short, not a failure; other failures still fail", () => {
  for (const n of STORED.pause) assert.equal(noteState(n), "degraded", n);
  for (const n of STORED.degraded) assert.equal(noteState(n), "degraded", n);
  for (const n of [...STORED.held, ...STORED.fresh]) assert.equal(noteState(n), "failed", n);
  // A pause beside a new fault in one note still fails it, and the pause words are only the pause clause.
  assert.equal(noteState("props-book grading failed: Kalshi is cooling off after a refusal; props-book failed: Bovada 503"), "failed");
  assert.equal(pauseWords("props-gate failed: Kalshi is cooling off after a refusal"), "props-gate paused: Kalshi cooling off after a refusal");
  assert.equal(noteState("x failed: the parser is cooling off after a refusal"), "failed", "only a named source's pause (a capitalised name) is read as one");
});

test("one rule, two readers: laneVerdict and splitFailures judge every stored note the same way", () => {
  const all = Object.values(STORED).flat();
  for (const note of all) {
    const v = laneVerdict([{ name: "step", note, ran: true }]);
    const s = splitFailures(note);
    const state = noteState(note);
    // splitFailures names a failed note as fresh or standing; laneVerdict as fresh (failed) or held (degraded).
    if (state === "failed") {
      assert.equal(v.fresh.length > 0, s.fresh.length > 0, `fresh differs: ${note}`);
      assert.equal(v.held.length > 0, s.standing.length > 0 && s.fresh.length === 0, `held differs: ${note}`);
      assert.equal(v.status, s.fresh.length ? "failed" : "degraded", note);
    } else {
      assert.deepEqual(s, { fresh: [], standing: [] }, note);
      assert.equal(v.fresh.length + v.held.length, 0, note);
      assert.notEqual(v.status, "failed", note);
    }
  }
  // The groups as the readers now see them.
  assert.ok(STORED.held.every((n) => splitFailures(n).standing.length === 1 && splitFailures(n).fresh.length === 0));
  assert.ok(STORED.fresh.every((n) => splitFailures(n).fresh.length === 1));
  assert.ok(STORED.pause.every((n) => laneVerdict([{ name: "p", note: n, ran: true }]).status === "degraded"));
});

// ------------------------------------------------------------------ data: the lanes since they went on

const base = (over: Partial<JobsInput> = {}): JobsInput => ({
  mode: { lanes: true, grading: "collector", at: "2026-12-24T04:31:15.095Z" },
  last: [],
  week: [{ lane: "stocks", runs: 3, p50: 59600, p90: 87600, failed: 2, killed: 0, withSkips: 0 }],
  grading: [],
  shadow: { windows: 3, wouldSkip: 0, firstSlot: "2026-12-23T07:30:00Z" },
  undeclared: [{ job: "sec figures", host: "api.elections.kalshi.com", requests: 74 }],
  paused: [],
  locks: [],
  ...over,
});

test("with the lanes on, the undeclared-host warning and the lane counts come from the windows since they went on", () => {
  const before = judgeJobs(base(), Date.parse("2026-12-24T05:00:00Z"));
  assert.match(before.text, /1 host\(s\) reached by a step that the lane map does not list for it\./);
  assert.equal(before.sinceOn, null);
  const after = judgeJobs(base({ sinceOn: { at: "2026-12-24T04:31:15.095Z", week: [{ lane: "stocks", runs: 1, p50: 94500, p90: 94500, failed: 0, killed: 0, withSkips: 0 }], undeclared: [] } }), Date.parse("2026-12-24T05:00:00Z"));
  assert.doesNotMatch(after.text, /host\(s\) reached/);
  assert.deepEqual(after.sinceOn?.lanes.find((l) => l.lane === "stocks"), { lane: "stocks", runs: 1, failed: 0, killed: 0, withSkips: 0 });
  assert.equal(after.lanes.find((l) => l.lane === "stocks")?.week.failed, 2, "the seven-day figure is kept beside it");
  const still = judgeJobs(base({ sinceOn: { at: "2026-12-24T04:31:15.095Z", week: [], undeclared: [{ job: "warm feeds", host: "clob.polymarket.com", requests: 3 }] } }), Date.parse("2026-12-24T05:00:00Z"));
  assert.match(still.text, /1 host\(s\) reached by a step that the lane map does not list for it since the lanes went on \(2026-12-24 04:31 UTC\)/);
  const off = judgeJobs(base({ mode: { lanes: false, grading: "collector" }, sinceOn: { at: "x", week: [], undeclared: [] } }), Date.now());
  assert.equal(off.sinceOn, null, "lanes off: the seven-day rows stand");
  const sqlFile = read("src/lib/jobs/jobs-health.server.ts");
  assert.match(sqlFile, /SINCE_ON_UNDECLARED_SQL/);
  assert.match(sqlFile, /started_at >= \$1::timestamptz and h\.value \? 'undeclared'/);
});

// ------------------------------------------------------------------ grading: one Kalshi read for the outside record

test("the outside record's Kalshi questions are read in batches of 60 tickers; a question not fully answered asks alone", () => {
  const t = Array.from({ length: 130 }, (_, i) => `KX-${i % 125}`);
  const b = tickerBatches(t);
  assert.deepEqual(b.map((x) => x.length), [60, 60, 5]);
  assert.equal(DETAIL_TICKERS_PER_ASK, 60);
  assert.deepEqual(tickerBatches([]), []);
  const pre: KalshiBatch = { byId: new Map([["A", { ticker: "A", yes_bid_dollars: "0.4" }], ["B", { ticker: "B" }]]), answered: new Set(["A", "B", "C"]), refused: false, requests: 1 };
  assert.deepEqual(fromBatch(pre, ["A", "B"])?.body.markets.map((m) => m.ticker), ["A", "B"]);
  // C was in an answered batch but left out of the reply: the same as readDetail's own read leaving it out.
  assert.deepEqual(fromBatch(pre, ["A", "C"])?.body.markets.map((m) => m.ticker), ["A"]);
  assert.equal(fromBatch(pre, ["A", "D"]), null, "D was never asked: the question asks on its own");
  assert.equal(fromBatch({ ...pre, refused: true }, ["A"]), null);
  assert.equal(fromBatch(undefined, ["A"]), null);
  const ledger = read("src/lib/outside-ledger.server.ts");
  assert.match(ledger, /readKalshiBatch\(sql, \[\.\.\.tickers\.values\(\)\]\.flat\(\)/);
  assert.match(ledger, /q\.venue === "kalshi" \? pre : undefined/);
  const detail = read("src/lib/bet-detail.server.ts");
  assert.match(detail, /fromBatch\(pre, outcomes\.map\(\(o\) => o\.id\)\) \?\? \(await getJson\(/);
});

test("a series document read for its sources gives its fee too, unless the stored fee is under a week old", () => {
  const stale = Date.parse("2026-12-17T05:00:00Z");
  const docs = new Map<string, unknown>([["KXA", { series: {} }], ["KXB", { series: {} }], ["KXC", null]]);
  const due = seriesFeesDue({ KXA: { at: "2026-12-20T00:00:00Z" }, KXB: { at: "2026-12-10T00:00:00Z" } }, docs, stale);
  assert.deepEqual(due.map(([s]) => s), ["KXB"]);
  assert.deepEqual(seriesFeesDue({}, undefined, stale), []);
  const bets = read("src/lib/bets.server.ts");
  assert.match(bets, /const series = await readSeriesSources\(sql, deadline, seriesDocs\);/);
  assert.match(bets, /const fees = await readSeriesFees\(sql, deadline, seriesDocs\);/);
});

// ------------------------------------------------------------------ formulas

test("a field costed at the sets on offer pays Kalshi's round-up once an order, not once a contract", () => {
  // Ten 11-cent Kalshi bids: one set is eaten by the 1-cent-a-leg minimum; 250 sets leave money.
  const legs = Array.from({ length: 10 }, () => ({ bid: 0.11, rate: 0.07 }));
  const one = 1.1 - 1 - fieldFee("kalshi", legs);
  assert.ok(Math.abs(one) < 1e-9, `one set leaves ${one}`);
  const at = fieldAtSets("kalshi", legs, 250)!;
  assert.equal(at.sets, 250);
  // 0.07 x 250 x 0.89 x 0.11 = 1.71325, rounded up to $1.72 an order, 0.00688 a contract; ten legs 0.0688.
  assert.ok(Math.abs(at.fees - 0.0688) < 1e-9, String(at.fees));
  assert.ok(Math.abs(at.net - 0.0312) < 1e-9, String(at.net));
  assert.ok(Math.abs(at.total - 7.8) < 1e-6, String(at.total));
  assert.equal(fieldAtSets("kalshi", legs, null), null);
  assert.equal(fieldAtSets("kalshi", legs, 1), null);
  // audit21 (owner yes 2026-12-24): the page's field figure is live.net, costed at the sets on offer up to 100 (bets.server.ts checkFields).
  assert.match(read("src/components/bet-gaps.tsx"), /const net = live \? live\.net : field\.net;/);
  assert.match(read("src/lib/bets.server.ts"), /const fees = fieldFee\(field\.venue, held, contracts\);/);
});

test("the gap check counts the pairs whose list figure (1 contract) and board figure (100) disagree on paying", () => {
  const row = (kAsk: number, pBid: number): GapPairRow => ({ kId: "K", pId: "P", kBid: kAsk - 0.01, kAsk, kRate: 0.07, pBid, pAsk: pBid + 0.01, pRate: 0, sqlNet1: 0, sqlPays100: 0 });
  // 50c ask, 51.5c bid: 1.5c gap; one contract pays 2c of Kalshi fee (nothing left), 100 contracts 1.75c (nothing either).
  // 10c ask, 11.5c bid: 1.5c gap; one contract pays 1c (0.5c left), 100 contracts 0.63c (0.87c left): both pay.
  // 50c ask, 52c bid: 2c gap; one contract 2c (0 left), 100 contracts 1.75c (0.25c left): they disagree.
  const c = compareGaps([row(0.5, 0.515), row(0.1, 0.115), row(0.5, 0.52)], []);
  assert.equal(c.sizes.listPays, 1);
  assert.equal(c.sizes.boardPays, 2);
  assert.equal(c.sizes.disagree, 1);
  assert.equal(c.sizes.examples[0].net1 <= 1e-9 && c.sizes.examples[0].pays100 > 0, true);
});

// ------------------------------------------------------------------ edges: the Nasdaq records are held everywhere

test("the held kinds are health-daily's Nasdaq kinds, and every reader words them the same way", () => {
  assert.deepEqual([...NASDAQ_HELD_KINDS].sort(), Object.entries(KIND_SOURCE_HOST).filter(([, h]) => h === "api.nasdaq.com").map(([k]) => k).sort());
  assert.equal(KIND_LINKS["earnings-beat"].refused, "api.nasdaq.com");
  for (const k of NASDAQ_HELD_KINDS) assert.equal(heldWords(k), "held: api.nasdaq.com refused since 12-08", k);
  assert.equal(heldWords("crowd"), null);
  assert.equal(sourceState({ readAt: null, rows: 0, retired: true, held: 0, heldBy: heldWords("x", "api.nasdaq.com") }), "held: api.nasdaq.com refused since 12-08");
  assert.equal(sourceState({ readAt: null, rows: 0, retired: true, held: 0 }), "retired by rule");
});

test("the Record tab: a Nasdaq record is held (amber), whatever its rows say; a bookkeeping record stays a record", () => {
  const now = Date.parse("2026-12-24T05:00:00Z");
  const ago = (d: number) => new Date(now - d * 86400_000).toISOString();
  const row = (kind: string, o: Partial<KindRow> = {}): KindRow => ({ kind, written: 10, closed: 5, scored: 5, hits: 3, waiting: 0, overdue: 0, oldestOverdue: null, nextDue: null, lastWritten: ago(1), lastGraded: ago(1), ...o });
  const lines = recordLines([row("analyst-insider", { overdue: 30, oldestOverdue: ago(14), lastGraded: ago(15) }), row("cheap-growth-g"), row("props-book-tally"), row("crowd", { overdue: 4, oldestOverdue: ago(5), lastGraded: ago(9) })], [], [], 40, now);
  const by = Object.fromEntries(lines.map((l) => [l.kind, l]));
  assert.equal(by["analyst-insider"].state, "held");
  assert.equal(by["analyst-insider"].stateWords, "held: api.nasdaq.com refused since 12-08");
  assert.match(by["analyst-insider"].why!, /^Held, not failed: api\.nasdaq\.com refused this site on 2026-12-08/);
  assert.equal(by["cheap-growth-g"].state, "held", "even a record whose rows look current is held while its source is gated");
  assert.equal(by["props-book-tally"].state, "record");
  assert.equal(by["crowd"].state, "not grading");
  const tsx = read("src/components/call-scorecard.tsx");
  assert.match(tsx, /held: "warn"/);
  assert.match(read("src/components/ui/pill.tsx"), /warn: \{ edge: "border-warn\/50 text-warn", dot: "bg-warn" \}/);
  assert.match(read("src/components/catalysts-tab.tsx"), /s\.state\.startsWith\("held: "\) \? "border-warn\/50 text-warn"/);
});

// ------------------------------------------------------------------ edges: a window the host stopped is named

test("the lanes check names a lane window the host stopped, and the step it stopped in (the 05:00Z bets window of 12-24)", () => {
  const slot = "2026-12-24T05:00:00Z";
  const rows: StoredLaneRow[] = [
    { job: "lane:bets", lane: "bets", slot, status: "claimed", ms: null, note: null, attempt: 0, killed: true },
    { job: "bet media", lane: "bets", slot, status: "ok", ms: 4000, note: "bet media 12 read", attempt: 0, killed: false },
    { job: "bets", lane: "bets", slot, status: "claimed", ms: null, note: null, attempt: 0, killed: true },
    { job: "lane:grade", lane: "grade", slot, status: "ok", ms: 6200, note: "20 steps; none skipped", attempt: 0, killed: false },
  ];
  const checks = replayLaneRows(rows);
  const bets = checks.find((c) => c.lane === "bets")!;
  assert.deepEqual({ byHost: bets.stopped?.byHost, inSteps: bets.stopped?.inSteps }, { byHost: true, inSteps: ["bets"] });
  assert.equal(bets.wouldBackOff, false, "the back-off rule (a lane whose last run failed) is unchanged");
  assert.equal(checks.find((c) => c.lane === "grade")!.stopped, undefined);
  // audit17 item 1 (a takeover means off): the stopped window answers no until it is replayed as before the lane guard.
  const a = reEnableAnswer(checks);
  assert.equal(a.ok, false);
  assert.match(a.text, /^stopped by the host before it finished \(a lane stopped mid-request leaves its leases to run out under the other lanes\): bets 2026-12-24T05:00:00Z in bets; give since=/);
  const b = reEnableAnswer(checks, { guardSince: "2026-12-24T06:15:00Z" });
  assert.equal(b.ok, true);
  assert.match(b.text, /; stopped by the host before the lane guard, which now ends a lane inside the limit and lets its leases go: bets 2026-12-24T05:00:00Z in bets$/);
  assert.equal(reEnableAnswer(checks, { guardSince: "2026-12-24T05:10:00Z" }).ok, false, "a window that ran after the guard went live still answers no");
  assert.match(read("src/lib/jobs/lanes-check.server.ts"), /\(status = 'claimed' and lease_until <= now\(\)\) as killed/);
});
