// The "board" collector step against an in-memory Postgres (PGLite) with every migration applied and made-up
// stores: the board, the alert events and the scoreboard it keeps, and the one-row reads the pages make. No network.
//
//   node --experimental-strip-types --test src/lib/board.server.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { ALERTS_KEY, BOARD_KEY, STORE_KEYS, collectBoard, computeBoard, combinedStatus, loadAlertsFor, loadBoardToday, scoreCounts, type AlertStore, type BoardDeps, type BoardStore } from "./board.server.ts";
import { notifyAlerts, SENT_KEY } from "./alerts-notify.server.ts";
import { noteState } from "./collector-budget.ts";
import type { RegisterEntry } from "./test-ledger.ts";
import type { VerdictRead } from "./board.ts";
import type { EdgeRow, EdgeVerdict } from "./edge-ledger.ts";
import * as breakoutServer from "./breakout-forward.server.ts";
import * as sentimentServer from "./sentiment.server.ts";

const NOW = new Date("2026-12-08T22:00:00Z");
const DAY = "2026-12-08";

const REGISTER: RegisterEntry[] = [
  { id: "2026-12-05-options-lean-history", registered: "2026-12-05", claim: "Options lean." },
  { id: "2026-12-06-sentiment-agreement-forward", registered: "2026-12-06", claim: "Sentiment.", passRule: "Judged once: when 120 counted sessions have been graded, or on 2027-12-31." },
  { id: "2026-12-06-h9-maker-taker-split", registered: "2026-12-06", claim: "H9." },
  { id: "2026-12-06-paper-market-making", registered: "2026-12-06", claim: "Paper maker.", passRule: "Judged at 300 settled fills in 40 markets, or on 2027-06-30." },
  { id: "2026-12-05-breakout-rules-history", registered: "2026-12-05", claim: "Breakouts." },
  { id: "2026-12-05-breakout-rules-forward", registered: "2026-12-05", claim: "Breakouts forward.", passRule: "on 2028-01-31, or the day the rule has 200 graded flagged rows (stocks)." },
  { id: "2026-12-02-cheap-stock-jump", registered: "2026-12-02", claim: "Cheap stocks." },
  { id: "2026-12-02-rule-sweep", registered: "2026-12-02", claim: "Rule sweep." },
  { id: "2026-12-02-earnings-beat", registered: "2026-12-02", claim: "Earnings." },
];

const VERDICTS: Record<string, VerdictRead> = {
  "2026-12-05-options-lean-history": { registerId: "2026-12-05-options-lean-history", verdict: "passed in part", said: null, parts: { passed: ["Leans calls most (top fifth), next 20 sessions"], not: [] } },
  "2026-12-06-sentiment-agreement-forward": { registerId: "2026-12-06-sentiment-agreement-forward", verdict: "running", said: null, parts: null },
  "2026-12-06-h9-maker-taker-split": { registerId: "2026-12-06-h9-maker-taker-split", verdict: "passed in part", said: null, parts: { passed: ["Maker buying at 91-99¢"], not: [] } },
  "2026-12-06-paper-market-making": { registerId: "2026-12-06-paper-market-making", verdict: "running", said: null, parts: null },
  "2026-12-05-breakout-rules-history": { registerId: "2026-12-05-breakout-rules-history", verdict: "passed in part", said: null, parts: { passed: ["stocks: highTightFlag", "futures: trendTemplate"], not: [] } },
  "2026-12-05-breakout-rules-forward": { registerId: "2026-12-05-breakout-rules-forward", verdict: "running", said: null, parts: null },
  "2026-12-02-cheap-stock-jump": { registerId: "2026-12-02-cheap-stock-jump", verdict: "passed in part", said: null, parts: { passed: ["A on history"], not: [{ verdict: "not yet decided", items: ["the forward record"] }] } },
  "2026-12-02-rule-sweep": { registerId: "2026-12-02-rule-sweep", verdict: "passed", said: null, parts: null },
  "2026-12-02-earnings-beat": { registerId: "2026-12-02-earnings-beat", verdict: "did not pass", said: null, parts: null },
};

const LISTED = Array.from({ length: 30 }, (_, i) => ({ s: `S${String(i).padStart(2, "0")}`, n: `Stock ${i}` })).concat([{ s: "BRK-B", n: "Berkshire B" }]);

// Edge audit 2026-12-08: only a signal the edge ledger calls a real edge after costs raises a board alert. Here the
// options, breakout, cheap and rule-sweep signals are made picks so their alerts can be checked; Kalshi is context.
const edgeRow = (id: string, verdict: EdgeVerdict) => ({ id, boardIds: [id], verdict }) as unknown as EdgeRow;
const EDGE_ROWS = [edgeRow("options-calls-top-fifth", "real edge after costs"), edgeRow("breakout-htf-stocks", "real edge after costs"), edgeRow("cheap-arm-a", "real edge after costs"), edgeRow("rule-sweep-buy", "real edge after costs"), edgeRow("kalshi-maker-dear", "no edge")];
const deps: BoardDeps = { register: async () => REGISTER, verdict: async (id) => VERDICTS[id] ?? { registerId: id, verdict: "not yet run", said: null, parts: null }, listed: async () => LISTED, edge: async () => ({ rows: EDGE_ROWS }) };

async function kvPut(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function est(sql: Sql, kind: string, subject: string, slot: string, detail: unknown, extra: { quoted?: number; graded?: boolean; hit?: boolean | null } = {}): Promise<void> {
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit) values (${kind}, ${subject}, ${slot}, ${NOW.toISOString()}::timestamptz, ${extra.quoted ?? null}, ${JSON.stringify(detail)}::jsonb, ${extra.graded ? NOW.toISOString() : null}::timestamptz, ${extra.hit ?? null})`;
}

async function seed(sql: Sql): Promise<void> {
  // Options: S00..S29 with rising call share; S29 heaviest. BRKB under 100 contracts.
  const v: Record<string, [number, number]> = { BRKB: [10, 5] };
  LISTED.slice(0, 30).forEach((m, i) => (v[m.s] = [100 + i * 10, 300 - i * 5]));
  await est(sql, "options-day", "occ", "2026-12-05", { day: "2026-12-05", v: { S00: [1, 1] } });
  await est(sql, "options-day", "occ", DAY, { day: DAY, v });
  // Kalshi: one dear yes in weather, one dear no in crypto, one in sports (left out), one closing too soon.
  const bet = (id: string, category: string, price: number, closesInH: number, vol: number) =>
    sql`insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, closes_at, url, seen_at) values ('kalshi', ${id}, ${id}, ${`Event ${id}`}, 'Yes', ${category}, ${price}, ${vol}, ${new Date(NOW.getTime() + closesInH * 3600_000).toISOString()}::timestamptz, ${`https://kalshi.com/${id}`}, ${NOW.toISOString()}::timestamptz)`;
  await bet("KXHIGH-1", "Climate and Weather", 0.95, 48, 500);
  await bet("KXBTC-1", "Crypto", 0.04, 72, 900);
  await bet("KXNFL-1", "Sports", 0.97, 48, 9999);
  await bet("KXHIGH-2", "Climate and Weather", 0.93, 2, 100);
  await bet("KXHIGH-3", "Climate and Weather", 0.5, 48, 100);
  // Breakout radar and tally: the futures rule failed forward, so it leaves the board.
  await kvPut(sql, STORE_KEYS.radar, { day: "2026-12-07", rows: [
    { id: "S05", name: "Stock 5", kind: "equity", close: 12.5, flags: { highTightFlag: true }, fires: { highTightFlag: { day: "2026-12-04", pivot: 12 } }, rsPercentile: 97 },
    { id: "S06", name: "Stock 6", kind: "equity", close: 9, flags: { highTightFlag: false } },
    { id: "ES=F", name: "S&P futures", kind: "futures", close: 6000, flags: { trendTemplate: true } },
  ] });
  await kvPut(sql, STORE_KEYS.breakoutTally, { daysGraded: 70, rules: [
    { id: "highTightFlag", kind: "equity", verdict: "collecting", compare: { n: 41, rate: 0.22, baseRate: 0.07 } },
    { id: "trendTemplate", kind: "futures", verdict: "NO EDGE", compare: { n: 61, rate: 0.05, baseRate: 0.06 } },
  ] });
  // Cheap arms.
  await est(sql, "cheap-a", "S07", DAY, { name: "Stock 7", close: 4.2, ret20: 0.31, volumeMultiple: 3.4, rank: 1 });
  await est(sql, "cheap-b", "S08", DAY, { name: "Stock 8", close: 6.1, ret20: 0.5, volumeMultiple: 1.1, rank: 1 });
  await kvPut(sql, STORE_KEYS.cheapTally, { arms: { A: { written: 30, graded: 10, jumps: 3, jumpRate: 0.3, status: "collecting", statusNote: "Collecting." }, B: { written: 50, graded: 20, jumps: 4, jumpRate: 0.2, status: "collecting" } }, base: { jumpRate: 0.12 } });
  // Rule flags for the rules that passed (read from the real results file).
  const passed = (await import("./rule-sweep-results.ts")).ruleSweepResults.rules.filter((r) => r.verdict === "PASS").map((r) => r.id);
  await est(sql, "rule-flag", passed[0], "2026-10", { symbols: ["S01"] }, { graded: true, hit: true });
  await est(sql, "rule-flag", passed[0], "2026-11", { symbols: ["S01", "S02"] });
  await est(sql, "rule-flag", passed[1], "2026-11", { symbols: ["S02"] });
  // Earnings (its test did not pass here, so nothing shows).
  await est(sql, "earnings-beat", "S09", "after Q3", { k: 3, expected: "2026-12-10" }, { quoted: 0.9 });
  // Moves, the strategy record, sentiment lists and an earlier alerts row holding yesterday's lists.
  await kvPut(sql, STORE_KEYS.spikes, { day: DAY, rows: [{ symbol: "S11", ret1: 0.14 }, { symbol: "S12", ret1: -0.02 }, { symbol: "S13", ret1: -0.2 }] });
  await kvPut(sql, STORE_KEYS.strategy, { mm: { fills: 12, settled: 4, markets: 3, all: { n: 4, mean: 0.01, t: 0.5 }, state: "filling in" }, lead: { intervals: 200, pairs: 5, state: "filling in" }, flow: { events: 7, markets: 2, afterCost: { mean: -0.01 }, state: "filling in" } });
  await kvPut(sql, STORE_KEYS.sentimentToday, { day: DAY, bullish: [{ symbol: "S20" }], bearish: [{ symbol: "S21" }] });
  await kvPut(sql, ALERTS_KEY, { at: "2026-12-07T22:00:00Z", day: "2026-12-07", events: [], counts: { board: 0, move: 0, sentiment: 0 }, sentiment: { day: "2026-12-07", bullish: ["S21"], bearish: ["S20"] }, sentimentBefore: null, sentimentNote: "" });
}

test("the board step keeps only passed signals with today's lists, drops a forward failure, and writes alerts and the scoreboard", async () => {
  const sql = await migratedDb();
  await seed(sql);
  const note = await collectBoard(sql, { now: NOW, budgetMs: 15_000, deps, notify: false });
  assert.match(note, /^board: 5 signals on, 1 dropped, 4 forward tests/);
  assert.equal(noteState(note), "ok");

  const board = (await loadBoardToday(sql)) as BoardStore;
  assert.equal(board.day, DAY);
  assert.equal(board.line, "Only signals that passed a test. A pass on history is not a promise.");
  const ids = board.signals.map((s) => s.id);
  assert.deepEqual(ids, ["options-calls-top-fifth", "kalshi-maker-dear", "breakout-htf-stocks", "cheap-arm-a", "rule-sweep-buy"]);
  assert.ok(!ids.includes("earnings-record"), "a test that did not pass is not on the board");
  assert.ok(!ids.includes("cheap-arm-b"), "an arm whose part did not pass is not on the board");
  assert.deepEqual(board.dropped.map((d) => d.id), ["breakout-trend-futures"], "NO EDGE forward takes a passed rule off");
  assert.equal(board.signals.length, 5);

  const by = Object.fromEntries(board.signals.map((s) => [s.id, s]));
  // Top fifth of 30 ranked: percentiles (rank - 0.5) / 30 >= 0.8 is rank >= 24.5, so ranks 25..30 (6 stocks).
  assert.equal(by["options-calls-top-fifth"].total, 6);
  assert.equal(by["options-calls-top-fifth"].firings[0].symbol, "S29");
  assert.equal(by["options-calls-top-fifth"].asOf, DAY);
  assert.deepEqual(by["kalshi-maker-dear"].firings.map((f) => [f.symbol, f.watchable]), [["KXBTC-1", false], ["KXHIGH-1", false]]);
  assert.match(by["kalshi-maker-dear"].firings[0].detail, /^No at 96¢/);
  assert.deepEqual(by["breakout-htf-stocks"].firings.map((f) => f.symbol), ["S05"]);
  assert.deepEqual([by["breakout-htf-stocks"].forward.graded, by["breakout-htf-stocks"].forward.hitRate, by["breakout-htf-stocks"].forward.status], [41, 0.22, "running"]);
  assert.deepEqual(by["cheap-arm-a"].firings.map((f) => f.symbol), ["S07"]);
  assert.deepEqual([by["cheap-arm-a"].forward.firings, by["cheap-arm-a"].forward.graded, by["cheap-arm-a"].forward.baseRate], [30, 10, 0.12]);
  assert.deepEqual(by["rule-sweep-buy"].firings.map((f) => f.symbol), ["S02", "S01"], "the newest month, most rules first");
  assert.equal(by["rule-sweep-buy"].asOf, "2026-11");
  assert.deepEqual([by["rule-sweep-buy"].forward.firings, by["rule-sweep-buy"].forward.graded, by["rule-sweep-buy"].forward.hitRate], [3, 1, 1]);
  assert.equal(by["kalshi-maker-dear"].forward.firings, 12);
  assert.equal(by["options-calls-top-fifth"].forward.note, "Not started: the sentiment test's first session is 2026-12-07.");
  for (const s of board.signals) assert.notEqual(s.passedLine, "–", `${s.id} has a line from its results file`);

  // Scoreboard: forward entries plus the cheap test's own record; counts from the stores, dashes otherwise.
  const rows = Object.fromEntries(board.scoreboard.map((r) => [r.registerId, r]));
  assert.deepEqual(Object.keys(rows).sort(), ["2026-12-02-cheap-stock-jump", "2026-12-05-breakout-rules-forward", "2026-12-06-paper-market-making", "2026-12-06-sentiment-agreement-forward"]);
  assert.deepEqual([rows["2026-12-06-paper-market-making"].firings, rows["2026-12-06-paper-market-making"].graded, rows["2026-12-06-paper-market-making"].bar, rows["2026-12-06-paper-market-making"].deadline], [12, 4, "300 settled fills", "2027-06-30"]);
  assert.deepEqual([rows["2026-12-02-cheap-stock-jump"].firings, rows["2026-12-02-cheap-stock-jump"].graded, rows["2026-12-02-cheap-stock-jump"].hitRate], [80, 30, 7 / 30]);
  assert.deepEqual([rows["2026-12-06-sentiment-agreement-forward"].firings, rows["2026-12-06-sentiment-agreement-forward"].status], [null, "running"], "no store yet: a dash");
  assert.equal(rows["2026-12-05-breakout-rules-forward"].graded, 70);

  // Alerts: every top-fifth stock, the breakout and cheap names, both big moves, both flips; not Kalshi contracts.
  const alerts = (await sql<{ value: AlertStore }>`select value from kv where key = ${ALERTS_KEY}`)[0].value;
  const syms = (kind: string) => alerts.events.filter((e) => e.kind === kind).map((e) => e.symbol).sort();
  assert.ok(["S24", "S25", "S29", "S05", "S07", "S01", "S02"].every((s) => syms("board").includes(s)));
  assert.ok(!syms("board").some((s) => s.startsWith("KX")));
  assert.deepEqual(syms("move"), ["S11", "S13"]);
  assert.deepEqual(syms("sentiment"), ["S20", "S21"]);
  assert.equal(alerts.sentimentBefore?.day, "2026-12-07");
  assert.ok(alerts.events.find((e) => e.symbol === "S01")!.id.startsWith("2026-11|board|"), "a monthly list's event is dated by its month, so it alerts once");

  // A signal the edge ledger does not call a pick stays on the page but raises no alert.
  const onlyContext = await computeBoard(sql, { now: NOW, deps: { ...deps, edge: async () => ({ rows: EDGE_ROWS.map((r) => ({ ...r, verdict: r.id === "breakout-htf-stocks" ? "real edge after costs" : "edge before costs only" }) as EdgeRow) }) } });
  assert.equal(onlyContext.board.signals.length, 5, "context signals stay on the page");
  assert.deepEqual([...new Set(onlyContext.alerts.events.filter((e) => e.kind === "board").map((e) => e.signalId))], ["breakout-htf-stocks"]);

  // The browser's read: only the watched symbols, plus the first of the rest.
  const view = await loadAlertsFor(sql, ["s13", "S05", "nope!"], 2);
  assert.deepEqual(view.watched.map((e) => e.symbol).sort(), ["S05", "S13"]);
  assert.equal(view.others.length, 2);
  assert.ok(view.others.every((e) => e.symbol !== "S05" && e.symbol !== "S13"));
  assert.equal(view.day, DAY);
  const none = await loadAlertsFor(sql, [], 0);
  assert.deepEqual([none.watched.length, none.others.length], [0, 0]);

  // A second run within 20 minutes does nothing; forced, it runs again.
  assert.equal(await collectBoard(sql, { now: new Date(NOW.getTime() + 5 * 60_000), deps, notify: false }), "board up to date");
  assert.match(await collectBoard(sql, { now: new Date(NOW.getTime() + 5 * 60_000), deps, notify: false, force: true }), /^board: /);
  assert.equal(noteState("board up to date"), "ok");
});

test("an empty database gives an empty board, dashes and notes, never a throw", async () => {
  const sql = await migratedDb();
  const note = await collectBoard(sql, { now: NOW, deps, notify: false });
  assert.match(note, /^board: /);
  const board = (await loadBoardToday(sql)) as BoardStore;
  for (const s of board.signals) assert.ok(s.firings.length === 0 && s.emptyNote, `${s.id}: ${s.emptyNote}`);
  assert.ok(board.scoreboard.every((r) => r.graded == null));
  const empty = await migratedDb();
  assert.equal(await loadBoardToday(empty), null);
  assert.deepEqual((await loadAlertsFor(empty, ["X"])).watched, []);
});

test("the store keys match the modules that own them", () => {
  assert.equal(STORE_KEYS.radar, breakoutServer.RADAR_KEY);
  assert.equal(STORE_KEYS.radarStage, breakoutServer.STAGE_KEY);
  assert.equal(STORE_KEYS.breakoutTally, breakoutServer.TALLY_KEY);
  assert.equal(STORE_KEYS.sentimentToday, sentimentServer.TODAY_KEY);
  assert.equal(STORE_KEYS.sentimentTally, sentimentServer.TALLY_KEY);
  const src = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(src("./cheap-forward.server.ts"), new RegExp(`TALLY_KEY = "${STORE_KEYS.cheapTally}"`));
  assert.match(src("./options-activity.server.ts"), new RegExp(`TALLY_KEY = "${STORE_KEYS.optionsTally}"`));
  assert.match(src("./exploder-forward.server.ts"), new RegExp(`TALLY_KEY = "${STORE_KEYS.exploderTally}"`));
  assert.match(src("./bets-strategy.server.ts"), new RegExp(`"${STORE_KEYS.strategy}"`));
  assert.match(src("./ledger.server.ts"), new RegExp(`key = '${STORE_KEYS.spikes}'`));
});

test("scoreboard counts and combined states", () => {
  assert.equal(combinedStatus([]), "running");
  assert.equal(combinedStatus(["passed", "failed"]), "passed");
  assert.equal(combinedStatus(["failed", "running"]), "running");
  assert.equal(combinedStatus(["failed", "void"]), "failed");
  assert.equal(combinedStatus(["void", "void"]), "void");
  const c = scoreCounts(new Map([[STORE_KEYS.optionsTally, { value: { arms: [{ arm: "call", written: 10, graded: 4, beatBase: 0.5, status: "collecting" }, { arm: "put", written: 6, graded: 6, beatBase: 0.25, status: "NO EDGE" }] } }], [STORE_KEYS.exploderTally, { value: { weeksWritten: 3, weeksGraded: 1, status: "collecting", picks: { explodeRate: 0.1 }, base: { explodeRate: 0.05 } } }]]));
  assert.deepEqual([c["2026-12-02-options-unusual-forward"].firings, c["2026-12-02-options-unusual-forward"].graded, c["2026-12-02-options-unusual-forward"].hitRate, c["2026-12-02-options-unusual-forward"].status], [16, 10, (0.5 * 4 + 0.25 * 6) / 10, "running"]);
  assert.deepEqual([c["2026-12-02-exploder-score-forward"].firings, c["2026-12-02-exploder-score-forward"].baseRate], [3, 0.05]);
});

test("alert mail: nothing without keys; with them, each watched event once; a refusal pauses the day", async () => {
  const sql = await migratedDb();
  const store = { day: DAY, events: [{ id: `${DAY}|move|AAPL`, day: DAY, kind: "move" as const, symbol: "AAPL", title: "AAPL rose +12.0% in a day", body: "x" }] };
  let calls = 0;
  const ok = async () => (calls++, { status: 200 });
  assert.equal(await notifyAlerts(sql, store, {}, ok), "");
  const env = { RESEND_API_KEY: "test-key", ALERT_EMAIL: "to@example.test", ALERT_FROM: "from@example.test", ALERT_SYMBOLS: "AAPL" };
  assert.equal(await notifyAlerts(sql, store, env, ok), "alert mail sent (1)");
  assert.equal(await notifyAlerts(sql, store, env, ok), "no new alert mail");
  assert.equal(calls, 1);
  await sql`delete from kv where key = ${SENT_KEY}`;
  assert.match(await notifyAlerts(sql, store, env, async () => ({ status: 403 })), /refused \(403\)/);
  assert.equal(await notifyAlerts(sql, store, env, ok), "alert mail paused today (refused)");
});
