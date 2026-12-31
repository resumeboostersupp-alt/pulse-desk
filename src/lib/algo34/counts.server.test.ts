// algo34: the count route on an in-memory Postgres with every migration, made-up rows only. What it must never do is tested first:
// read a later price of a BUY of ours, read a result, write anything. Times are set from an injected clock. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { freshStore, spied } from "../algo11/made-up.ts";

aliasImports();
const { CONTROL_LATER_SQL, OWN_LATER_SQL, priceAfterCounts } = await import("./counts.server.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const H = 3600_000, NOW = Date.parse("2027-01-20T17:05:00Z"), iso = (t: number) => new Date(t).toISOString();
type Snap = [string, number, number];
const list = (sql: Sql, id: string, event: string, category: string, closes: number, venue = "kalshi") => sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, closes_at, seen_at) values ($1, $2, $3, $4, '', $5, 0.5, $6, now())`, [venue, id, event, `Who wins ${event}`, category, iso(closes)]);
const snap = async (sql: Sql, rows: Snap[], venue = "kalshi") => { for (const [id, at, p] of rows) await sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask) values ($1, $2, $3, $4, $5, $6)`, [venue, id, iso(at), p, p - 0.01, p + 0.01]); };
const show = (sql: Sql, r: { what: string; kind: string; id: string; unit: string; at: number; closes?: number; starts?: number | null; subject?: string; venue?: string }) =>
  sql.query(`insert into bet_shown (what, venue, id, side, kind, rule, day, first_at, last_at, unit, subject, closes_at, starts_at, price, fee) values ($1, $2, $3, 'yes', $4, '', ($5::timestamptz)::date, $5, $5, $6, $7, $8, $9, 0.41, 0.02)`, [r.what, r.venue ?? "kalshi", r.id, r.kind, iso(r.at), r.unit, r.subject ?? "", r.closes ? iso(r.closes) : null, r.starts ? iso(r.starts) : null]);

/** A lean shown 27 hours ago with three like it beside, moving by 1, 3 and 5 cents in a day. */
async function seeded(): Promise<{ sql: Sql; t: number }> {
  const sql = await freshStore(), t = NOW - 27 * H, far = NOW + 900 * H;
  for (const [id, ev] of [["KXA-1", "KXA"], ["KXB-1", "KXB"], ["KXC-1", "KXC"], ["KXD-1", "KXD"], ["KXA-2", "KXA"]]) await list(sql, id, ev, "Politics", far);
  await snap(sql, [["KXA-1", t - 0.2 * H, 0.4], ["KXB-1", t - 0.2 * H, 0.4], ["KXC-1", t - 0.2 * H, 0.41], ["KXD-1", t - 0.2 * H, 0.42], ["KXA-2", t - 0.2 * H, 0.4]]);
  await snap(sql, [["KXA-1", t + 24 * H, 0.93], ["KXB-1", t + 24 * H, 0.41], ["KXC-1", t + 24 * H, 0.44], ["KXD-1", t + 24 * H, 0.47], ["KXA-2", t + 24 * H, 0.9]]);
  await show(sql, { what: "lean", kind: "best-outside-view", id: "KXA-1", unit: "best|kalshi|KXA", at: t, closes: far });
  return { sql, t };
}
const kind = (r: Awaited<ReturnType<typeof priceAfterCounts>>, k: string) => (r as Extract<typeof r, { ok: true }>).kinds.find((x) => x.kind === k)!;

test("never a later price of ours, never a result, never a write", async () => {
  const { sql } = await seeded(), { spy, asked } = spied(sql);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'KXA-1', true, now())`);
  const args: unknown[][] = [], keep = Object.assign(spy, { query: ((f) => (q: string, v?: unknown[]) => (args.push([q, v]), f(q, v)))(spy.query) }) as unknown as Sql;
  const r = await priceAfterCounts(keep, NOW);
  assert.equal(r.ok, true);
  assert.ok(asked.every((q) => !/bet_results|outcome->|\bhit\b|insert |update |delete |got_price/i.test(q)), asked.find((q) => /bet_results|insert /i.test(q)));
  assert.match(OWN_LATER_SQL, /^select s\.venue, s\.id, s\.at from/);
  const later = args.filter(([q]) => q === CONTROL_LATER_SQL);
  assert.equal(later.length, 2, "one hour and one day");
  for (const [, v] of later) assert.deepEqual([...(v as string[][])[1]].sort(), ["KXB-1", "KXC-1", "KXD-1"], "nor of another bet on our question");
  // Whatever our own later price is, the answer is the same.
  await sql.query(`update bet_snaps set price = 0.02, bid = 0.01, ask = 0.03 where id like 'KXA-%' and at > $1`, [iso(NOW - 10 * H)]);
  assert.deepEqual(await priceAfterCounts(sql, NOW), r);
});

test("one lean: a case, a stored later price, three controls, and how far they lay apart", async () => {
  const { sql, t } = await seeded(), r = await priceAfterCounts(sql, NOW), k = kind(r, "leans");
  assert.deepEqual([k.cases, k.newInLast7Days, k.newADay, k.wait, k.decision], [1, 1, 0.14, "one day", "NOT READ YET"]);
  assert.deepEqual([k.laterPrice.oneDay, k.laterPrice.oneHour], [{ over: 1, cut: {}, stored: 1, notStored: 0 }, { over: 1, cut: {}, stored: 0, notStored: 1 }]);
  assert.deepEqual(k.controls.oneDay, { cases: 1, noFirstPrice: 0, under2: 0, with2: 1 });
  assert.deepEqual([k.spread, r.ok && r.groups], [{ showings: 1, aControl: 2, aCase: 2.3 }, [{ kind: "leans", wait: "day", unit: "best|kalshi|KXA", shownAt: iso(t), n: 3, sumSq: 8 }]]);
  assert.equal(k.daysNeeded.measured!["2 cents"], Math.ceil((3.74 * 2 * Math.sqrt(4 / 3) / 2) ** 2 * 7));
});

test("a price at or after the end is cut by time, for ours and for a control, and is counted", async () => {
  const { sql, t } = await seeded();
  // One control's question ends 24.5 hours after the showing: its price a day later is inside the last hour.
  await sql.query(`update bets set closes_at = $1 where id = 'KXB-1'`, [iso(t + 24.5 * H)]);
  await sql.query(`update bets set closes_at = $1 where id in ('KXA-1', 'KXC-1', 'KXD-1')`, [iso(t + 48 * H)]);
  await sql.query(`update bet_shown set closes_at = $1`, [iso(t + 48 * H)]);
  const r = await priceAfterCounts(sql, NOW);
  assert.ok(r.ok);
  assert.deepEqual([r.groups[0].n, r.controlsLeftOut.oneDay.noLaterPrice], [2, 1]);
  // Ours: a hockey card whose game began half an hour after a price stored 50 minutes on, and one shown during its game.
  const s = NOW - 3 * H;
  await show(sql, { what: "card", kind: "nhl-spread-before", id: "77", unit: "g1", at: s, starts: s + 0.9 * H, closes: s + 4 * H, subject: "Sports", venue: "polymarket" });
  await show(sql, { what: "card", kind: "nhl-winner-live", id: "78", unit: "g2", at: s, starts: s - H, closes: s + 4 * H, subject: "Sports", venue: "polymarket" });
  await show(sql, { what: "card", kind: "nhl-spread-before", id: "79", unit: "g3", at: s, starts: null, closes: s + 4 * H, subject: "Sports", venue: "polymarket" });
  await snap(sql, [["77", s + H, 0.99], ["78", s + H, 0.99], ["79", s + H, 0.5]], "polymarket");
  const at = async () => kind(await priceAfterCounts(sql, NOW), "hockey").laterPrice.oneHour;
  assert.deepEqual(await at(), { over: 3, cut: { "ends too soon": 1, "start not known": 1 }, stored: 0, notStored: 1 }, "a price after the start is no price");
  await snap(sql, [["77", s + 0.8 * H, 0.5]], "polymarket");
  assert.equal((await at()).stored, 1);
});

test("a control that may have been decided is left out and counted; one without a listing too", async () => {
  const { sql, t } = await seeded();
  await sql.query(`update bet_snaps set bid = 0.98, ask = 1 where id = 'KXD-1' and at > $1`, [iso(t + H)]);
  await snap(sql, [["GONE-1", t, 0.4]]);
  const r = await priceAfterCounts(sql, NOW);
  assert.ok(r.ok);
  assert.deepEqual([r.groups[0].n, r.controlsLeftOut.oneDay.maybeDecided, r.controlsLeftOut.oneDay.listingGone], [2, 1, 1]);
});

test("kpm171: a bet that has left the list since can be compared with only while that switch is on; ours never is", async () => {
  const { sql, t } = await seeded(), { CONTROLS_SWITCH } = await import("../kpm171/gone.server.ts");
  // KXD-1 and another bet on our own question leave the list after the showing; both are in the log.
  await sql.query(`delete from bets where id in ('KXD-1', 'KXA-2')`);
  for (const [id, ev] of [["KXD-1", "KXD"], ["KXA-2", "KXA"]]) await sql.query(`insert into listings_gone (venue, id, event_id, subject, closes_at, seen_at, left_at, door) values ('kalshi', $1, $2, 'Politics', $3, $4, $4, 'event read again')`, [id, ev, iso(NOW + 900 * H), iso(t + 25 * H)]);
  const off = await priceAfterCounts(sql, NOW);
  assert.ok(off.ok);
  assert.deepEqual([off.groups[0].n, off.controlsLeftOut.oneDay.listingGone, off.listingsRead.oneDay, off.goneButKnownFromTheLog.oneDay], [2, 2, 5, 0]);
  await sql.query(`insert into kv (key, value, at) values ($1, '{"on":true}'::jsonb, now())`, [CONTROLS_SWITCH]);
  const on = await priceAfterCounts(sql, NOW);
  assert.ok(on.ok);
  assert.deepEqual([on.groups[0], on.controlsLeftOut.oneDay.listingGone, on.goneButKnownFromTheLog.oneDay], [{ kind: "leans", wait: "day", unit: "best|kalshi|KXA", shownAt: iso(t), n: 3, sumSq: 8 }, 0, 2], "the same as if it had stayed; the bet on our own question is not taken");
});

test("Best bets' first 20 count from their own record; pairs and unnamed kinds stand apart; a repeat is no new case", async () => {
  const { sql, t } = await seeded();
  const best = (day: string, reason: string, id: string, at: number) => sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ('best-bet', $1, $2, $3, $4, $5::jsonb)`, [`best:${reason}:${id}`, day, iso(at), iso(NOW + 900 * H), JSON.stringify({ v: 1, reason, legs: [{ venue: "kalshi", id, side: "yes" }], closesAt: iso(NOW + 900 * H) })]);
  await best("2027-01-15", "outside-view", "KXA-2", t - 100 * H);
  await best("2027-01-16", "outside-view", "KXA-2", t - 76 * H);
  await best("2027-01-16", "outside-view", "KXOLD-9", t - 76 * H);
  await best("2027-01-16", "lock-in", "KXB-1", t - 76 * H);
  await show(sql, { what: "buy", kind: "cross", id: "KXC-1", unit: "q|x", at: t });
  await show(sql, { what: "card", kind: "nfl2-winner", id: "KXZ-1", unit: "z", at: t });
  const r = await priceAfterCounts(sql, NOW);
  assert.ok(r.ok);
  const k = kind(r, "leans");
  assert.deepEqual([k.cases, k.firstShown], [2, iso(t - 100 * H)], "the question of yesterday's lean was first shown days before");
  assert.deepEqual([r.notAsked, r.notNamed], [{ "buy cross": 1, "lean best-lock-in": 1 }, { "card nfl2-winner": 1 }]);
  assert.equal(r.groups.length, 0, "it is no new showing, so nothing is compared");
});

test("an empty store answers with noughts, and no figure is missing or endless", async () => {
  const r = await priceAfterCounts(await freshStore(), NOW);
  assert.ok(r.ok);
  assert.deepEqual(r.kinds.map((k) => [k.cases, k.daysNeeded.measured, k.daysNeeded.ifMovesAre7Cents!["2 cents"], k.decision]), Array.from({ length: 7 }, () => [0, null, null, "NOT READ YET"]));
  assert.doesNotMatch(JSON.stringify(r), /NaN|Infinity/);
});
