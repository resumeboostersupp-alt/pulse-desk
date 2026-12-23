// weak1 (W2): the fast-entry variant of bets14's stance trade. Registered first (fff857bf) with its expected answer;
// pure rules on made-up quotes, then the job end to end on an in-memory Postgres with every migration (no network).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { feeAt } from "../outside-ledger.ts";
import { migratedDb } from "../test-pglite.ts";
import { MODEL, type Quote, type Unit } from "../bets14/stance-edge.ts";
import { FAST, FAST_IDS, fastTradeOf, scoreFast } from "./fast-entry.ts";
import { FAST_KEYS, runFastEntry } from "./fast-entry.server.ts";

const H = 3_600_000;
const root = new URL("../../../", import.meta.url);
const src = (p: string) => readFileSync(new URL(p, root), "utf8");
const register = (JSON.parse(src("research/register.json")) as { entries: Array<Record<string, string>> }).entries;
const T = FAST.historyBefore - 5 * 24 * H;
const unit: Unit = { venue: "kalshi", event: "E", outcome: "E-A", day: "2026-12-18", known: T, news: "n", side: "yes", category: "Sports" };
const q = (dt: number, bid: number, ask: number, from: Quote["from"]): Quote => ({ at: T + dt * H, bid, ask, bidSize: 5, askSize: 6, from });

test("registered before the scorer, in its own family, the expected answer first, only the entry changed", () => {
  const h = register.find((e) => e.id === FAST_IDS.history);
  const f = register.find((e) => e.id === FAST_IDS.forward);
  assert.ok(h && f);
  assert.equal(h.family, "weak1-2026-12-23");
  assert.match(h.why, /Expected answer, written before any return of this rule is read: TOO FEW TO TELL .* or NO EDGE AFTER COSTS/);
  assert.match(h.data, /bet_ticks quote .* at or after T and no later than T \+ 60 minutes/);
  assert.match(h.data, /bet_snaps are NOT used/);
  assert.match(h.passRule, /at least 60 events in each half/);
  assert.match(h.mustAlsoReport, /not out of sample/);
  assert.match(f.data, /T at or after 2026-12-24T00:00:00Z and before 2027-06-27T00:00:00Z/);
  // Registered in the commit before this file: the register entry exists without any scorer reference to a result.
  assert.equal(FAST.historyBefore, Date.parse("2026-12-23T00:10:00Z"));
});

test("entry: the first two-sided TICK within 60 minutes; a snap or mark never enters; none is a drop", () => {
  const now = T + 100 * H;
  assert.deepEqual(fastTradeOf(unit, [q(0.2, 0.3, 0.32, "snap"), q(2, 0.4, 0.42, "tick")], null, now), { dropped: "no tick within 60 min" });
  const r = fastTradeOf(unit, [q(0.1, 0.3, 0.32, "snap"), q(0.5, 0.4, 0.42, "tick"), q(25, 0.6, 0.62, "snap"), q(26, 0.55, 0.57, "mark")], null, now);
  assert.ok("trade" in r);
  assert.equal(r.trade.entryAt, T + 0.5 * H);
  assert.equal(r.trade.yes.paid, 0.42);
  assert.equal(r.trade.exitAt, T + 26 * H, "the snap at 25 h is skipped; the mark at 26 h exits");
  assert.ok(Math.abs(r.trade.yes.net - (0.55 - feeAt("kalshi", 0.55) - 0.42 - feeAt("kalshi", 0.42))) < 1e-12);
  assert.ok(Math.abs(r.trade.no.net - ((1 - 0.57) - feeAt("kalshi", 1 - 0.57) - (1 - 0.4) - feeAt("kalshi", 1 - 0.4))) < 1e-12);
  // No exit quote, a stored result: held to settlement with no exit fee.
  const s = fastTradeOf(unit, [q(0.5, 0.4, 0.42, "tick")], true, now);
  assert.ok("trade" in s && s.trade.settled && s.trade.yes.feeOut === 0 && s.trade.yes.value === 1);
  assert.deepEqual(fastTradeOf(unit, [q(0.5, 0.4, 0.42, "tick")], null, T + 10 * H), { dropped: "exit not due" });
});

test("scoreFast renames bets14's cells and reports the kept share and the p90 delay", () => {
  const s = scoreFast([unit, { ...unit, outcome: "E-B" }], (_v, o) => (o === "E-A" ? [q(0.5, 0.4, 0.42, "tick"), q(26, 0.5, 0.52, "tick")] : []), () => null, T + 100 * H, 2, { draws: 10 });
  assert.deepEqual(s.cells.map((c) => c.cell), ["K1h", "P1h"]);
  assert.equal(s.cells[0].units, 1);
  assert.equal(s.cells[0].entryDelayMinutesP90, 30);
  assert.equal(s.keptShare, 0.5);
  assert.equal(s.dropped["no tick within 60 min"], 1);
  assert.equal(s.cells[0].before, "too few to tell");
});

async function seed(sql: Awaited<ReturnType<typeof migratedDb>>, at: number, event: string, outcome: string, news: string, ticks: ReadonlyArray<readonly [number, number, number]>) {
  const iso = (ms: number) => new Date(ms).toISOString();
  await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, $2, $3::timestamptz)`, [event, news, iso(at)]);
  await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, $3, $4, 1, 'yes', 'r', $5::timestamptz)`, [event, outcome, news, MODEL, iso(at + 0.1 * H)]);
  for (const [dt, bid, ask] of ticks) await sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size) values ('kalshi', $1, $2::timestamptz, $3, $4, 3, 4) on conflict do nothing`, [outcome, iso(at + dt * H), bid, ask]);
}

test("the job: a dry run counts units and tick coverage and writes nothing; the history is scored once and kept; the forward part waits for its day", async () => {
  const sql = await migratedDb();
  await seed(sql, T, "E1", "E1-A", "a", [[0.5, 0.4, 0.42], [26, 0.6, 0.62]]);
  await seed(sql, T + 24 * H, "E2", "E2-A", "b", [[3, 0.4, 0.42], [30, 0.6, 0.62]]);
  const now = FAST.historyBefore + 60 * H;
  const dry = await runFastEntry(sql, { now, dry: true });
  assert.equal(dry.answer, null);
  assert.match(dry.note, /dry run: history not scored; 2 yes\/no stances, 2 units \(kalshi 2\) on 2 events; 1 units \(kalshi 1\) have a two-sided tick within 60 minutes of T/);
  assert.doesNotMatch(dry.note, /¢|net|mean/i, "no return is printed on a dry run");
  assert.equal(((await sql.query(`select count(*)::int as n from kv where key like 'weak1-%'`)) as Array<{ n: number }>)[0].n, 0);
  const first = await runFastEntry(sql, { now });
  assert.equal(first.already, false);
  assert.equal(first.answer!.registerId, FAST_IDS.history);
  assert.equal(first.answer!.scored.cells[0].units, 1);
  assert.equal(first.answer!.scored.dropped["no tick within 60 min"], 1);
  await seed(sql, T + 48 * H, "E3", "E3-A", "c", [[0.2, 0.4, 0.42], [26, 0.6, 0.62]]);
  const again = await runFastEntry(sql, { now: now + H });
  assert.equal(again.already, true);
  assert.equal(again.answer!.scored.cells[0].units, 1, "never re-scored");
  const fwd = await runFastEntry(sql, { now, part: "forward" });
  assert.match(fwd.note, /judged once on or after 2027-06-30/);
  assert.equal(((await sql.query(`select count(*)::int as n from kv where key = $1`, [FAST_KEYS.forward])) as Array<{ n: number }>)[0].n, 0);
});

test("the route serves it as a cron-secret, window-only mode of /api/bets14, and nothing schedules it", () => {
  const route = src("src/routes/api/bets14.ts");
  assert.match(route, /mode !== "stance" && mode !== "fast-entry"/);
  assert.ok(route.indexOf("tickWindowOpen") < route.indexOf("runFastEntry"), "the window is checked first");
  for (const wf of ["bets-grade.yml"]) assert.doesNotMatch(src(`.github/workflows/${wf}`), /fast-entry/);
});
