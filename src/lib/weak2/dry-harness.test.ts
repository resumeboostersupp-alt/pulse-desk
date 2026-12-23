// weak2 (W5, 2026-12-23): every registered scorer that has a dry mode reads more than zero rows of a fixture shaped like
// the stored data. bets14's scorer once read 0 stances (its model key lacked '#c1') and would have decided on nothing;
// weak1's zero-rows test catches that after a verdict is kept, this one before anything is scored. The fixture is the
// stance family's tables as the collector writes them (sent_links, sent_bet_stance, bet_ticks, bet_trades, bet_marks,
// bet_results) on an in-memory Postgres with every migration. No network: fetch throws on any request.
// Expected answer, written first: each of the three dry runs counts the fixture's 3 units; with the model key planted
// wrong (no '#c1', the bets14 slip), each counts 0 and the harness says so.
import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import { MODEL } from "../bets14/stance-edge.ts";
import { runStanceJob } from "../bets14/stance-edge.server.ts";
import { FAST } from "../weak1/fast-entry.ts";
import { runFastEntry } from "../weak1/fast-entry.server.ts";
import { runMakerEntry } from "./maker-entry.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

type Sql = Awaited<ReturnType<typeof migratedDb>>;
const H = 3_600_000;
const T = FAST.historyBefore - 5 * 24 * H;

/** Each scorer with a dry mode: its register id, and the units its dry run says it read (from its note). */
export const DRY_SCORERS: ReadonlyArray<{ id: string; dry: (sql: Sql, now: number) => Promise<{ note: string }> }> = [
  { id: "2026-12-23-bets14-stance-first-seen-history", dry: (sql, now) => runStanceJob(sql, { now, dry: true }) },
  { id: "2026-12-23-weak1-stance-fast-entry-history", dry: (sql, now) => runFastEntry(sql, { now, dry: true }) },
  { id: "2026-12-23-weak2-stance-maker-entry-history", dry: (sql, now) => runMakerEntry(sql, { now, dry: true }) },
];

/** The units a dry run's note says it read: the first "<n> units". Null when the note names none. */
export function unitsRead(note: string): number | null {
  const m = /(\d+) (?:forward )?units\b/.exec(note);
  return m ? Number(m[1]) : null;
}

async function fixture(model: string): Promise<Sql> {
  const sql = await migratedDb();
  const iso = (ms: number) => new Date(ms).toISOString();
  for (const [i, ev] of ["E1", "E2", "E3"].entries()) {
    const at = T + i * 24 * H;
    const id = `${ev}-A`;
    await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, $2, $3::timestamptz)`, [ev, `n${i}`, iso(at)]);
    await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, $3, $4, 1, $5, 'r', $6::timestamptz)`, [ev, id, `n${i}`, model, i % 2 ? "no" : "yes", iso(at + 0.1 * H)]);
    await sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size) values ('kalshi', $1, $2::timestamptz, 0.4, 0.42, 3, 4), ('kalshi', $1, $3::timestamptz, 0.5, 0.52, 3, 4)`, [id, iso(at + 0.5 * H), iso(at + 30 * H)]);
    await sql.query(`insert into bet_trades (venue, id, trade_id, at, yes_price, size, taker_side) values ('kalshi', $1, $2, $3::timestamptz, 0.39, 2, 'no')`, [id, `${id}-t`, iso(at + 2 * H)]);
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values ('kalshi', $1, $2::date, 0.5, 0.49, 0.51, 'Sports', $3::timestamptz) on conflict do nothing`, [id, iso(at + 26 * H).slice(0, 10), iso(at + 20 * 24 * H)]);
  }
  return sql;
}

test("unitsRead reads the count each dry note leads with", () => {
  assert.equal(unitsRead("dry run: history not scored; 7320 yes/no stances, 4013 units (kalshi 3000) on 900 events"), 4013);
  assert.equal(unitsRead("dry run, nothing written: dry run: history not scored yet; 2 yes/no stances, 0 units () on 0 events would be scored"), 0);
  assert.equal(unitsRead("nothing here"), null);
});

test("every scorer with a dry mode reads the fixture's rows; none writes anything", async () => {
  const sql = await fixture(MODEL);
  const now = FAST.historyBefore + 80 * H;
  for (const s of DRY_SCORERS) {
    const run = await s.dry(sql, now);
    assert.equal(unitsRead(run.note), 3, `${s.id}: ${run.note}`);
  }
  assert.equal(((await sql.query(`select count(*)::int as n from kv`)) as Array<{ n: number }>)[0].n, 0, "a dry run writes nothing");
  assert.equal(((await sql.query(`select count(*)::int as n from bet_stance_paper`)) as Array<{ n: number }>)[0].n, 0);
});

test("positive control: the bets14 slip (the model key without '#c1') makes every dry run read 0, and the harness sees it", async () => {
  const sql = await fixture(MODEL.replace(/#c1$/, ""));
  const now = FAST.historyBefore + 80 * H;
  for (const s of DRY_SCORERS) assert.equal(unitsRead((await s.dry(sql, now)).note), 0, s.id);
});
