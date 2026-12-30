// algo22: the three judges over a made-up store: one short of the count, at it and past it, the switch, the one read, and
// that no statement selects how anything ended before a look is open. In-memory Postgres, injected clocks, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import type { OnceCell } from "../algo11/cells.ts";
import type { OnceRead } from "../algo11/once.server.ts";
import { DAY, freshStore, H, iso, spied, store, stream, type Row } from "../algo11/made-up.ts";
import { ids } from "./ids.ts";

aliasImports();
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { setJudge } = await import("../algo21/switch.server.ts");
const { keptCheapYes } = await import("./kept.server.ts");
const { betRecord } = await import("../bets.server.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const NOW = Date.parse("2027-01-10T12:00:00Z"), T0 = Date.parse("2026-12-03T10:00:00Z");
const read = async (sql: Sql, id: string, dry = false, now = NOW) => (await algo11Looks(sql, now, { only: id, dry })).entries as OnceRead[];
type Kept = { cell: OnceCell; also: Record<string, unknown> } | null;
const kept = (e: { look: unknown }) => e.look as Kept;
/** A statement that hands out how something ended, not whether it has ended. */
const readsAnswer = (q: string) => /r\.yes[,\s](?!is)|select[^;]*\byes from n\b|outcome->>'move'/.test(q);

type Mark = { venue?: string; id: string; day: string; at: string | null; price: number; ask?: number; bid?: number; closes: string; category?: string; event?: string };
async function marks(sql: Sql, ms: readonly Mark[]) {
  const rows = ms.map((m) => ({ venue: "kalshi", category: "Politics", bid: m.price - 0.01, ask: m.price + 0.01, event: m.id, ...m }));
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at, marked_at) select venue, id, day, price, bid, ask, category, closes, at from jsonb_to_recordset($1::jsonb) as x(venue text, id text, day date, price float8, bid float8, ask float8, category text, closes timestamptz, at timestamptz)`, [JSON.stringify(rows)]);
  await sql.query(`insert into bet_mark_events (venue, id, event_id) select distinct venue, id, event from jsonb_to_recordset($1::jsonb) as x(venue text, id text, event text) on conflict do nothing`, [JSON.stringify(rows)]);
}
const results = (sql: Sql, rs: ReadonlyArray<{ venue?: string; id: string; yes: boolean | null; at: string }>) =>
  sql.query(`insert into bet_results (venue, id, yes, checked_at) select venue, id, yes, at from jsonb_to_recordset($1::jsonb) as x(venue text, id text, yes boolean, at timestamptz)`, [JSON.stringify(rs.map((r) => ({ venue: "kalshi", ...r })))]);
const cheap = (i: number): Mark => ({ id: `C${String(i).padStart(4, "0")}`, day: "2026-12-03", at: iso(T0), price: 0.1, closes: iso(T0 + 2 * DAY) });
const settled = (i: number) => ({ id: `C${String(i).padStart(4, "0")}`, yes: i % 5 === 0, at: iso(T0 + 3 * DAY + i * 1000) });

test("cheap yes: 299 stays shut, 300 opens, 301 reads the same 300, once; the switch holds it back", async () => {
  const sql = await freshStore();
  await marks(sql, Array.from({ length: 310 }, (_, i) => cheap(i)));
  await results(sql, Array.from({ length: 299 }, (_, i) => settled(i)));
  await setJudge(sql, ids.cheapYes, true);
  const { spy, asked } = spied(sql);
  const [k, p] = await read(spy, ids.cheapYes);
  assert.deepEqual([k.part, p.part, k.counts.units, k.counts.graded, k.gate.open, k.look, p.counts.graded], ["kalshi", "polymarket", 310, 299, false, null, 0]);
  assert.match(k.gate.why, /^counts only until 300 settled bets \(299 so far\)$/, "no last day is invented");
  assert.ok(asked.length > 1 && !asked.some(readsAnswer), "only whether, never how");
  await setJudge(sql, ids.cheapYes, false);
  await results(sql, [settled(299), { ...settled(300), yes: true }]);
  const off = (await read(sql, ids.cheapYes))[0];
  assert.deepEqual([off.gate.open, off.look], [false, null]); assert.match(off.gate.why, /switched off/);
  await setJudge(sql, ids.cheapYes, true);
  assert.equal((await read(sql, ids.cheapYes, true))[0].look, null, "dry reads nothing");
  const a = kept((await read(sql, ids.cheapYes))[0])!;
  assert.deepEqual([a.cell.rows, a.cell.meanD, a.cell.own!.verdict], [300, 0.09, "USABLE"]);
  await sql`update bet_results set yes = false`;
  assert.deepEqual(kept((await read(sql, ids.cheapYes, false, NOW + DAY))[0])!.cell, a.cell, "kept");
  assert.equal((await keptCheapYes(sql, "kalshi"))!.bets, 300); assert.equal(await keptCheapYes(sql, "polymarket"), null);
  const page = (await betRecord(sql, "kalshi")).cheapYes;
  assert.deepEqual([page.figures, page.kept!.word], [null, "USABLE"]);
});

test("cheap yes: the last mark a full day before the close decides; late marks, voids and other prices do not", async () => {
  const sql = await freshStore();
  const at = (h: number) => iso(T0 + h * H), day = (h: number) => at(h).slice(0, 10), closes = iso(T0 + 72 * H);
  await marks(sql, [
    { id: "LATE", day: day(0), at: at(0), price: 0.1, closes }, { id: "LATE", day: day(49), at: at(49), price: 0.9, closes },
    { id: "EDGE", day: day(48), at: at(48), price: 0.2, closes }, { id: "OUT", day: day(0), at: at(0), price: 0.1, closes }, { id: "OUT", day: day(24), at: at(24), price: 0.21, closes },
    { id: "NOTIME", day: day(0), at: null, price: 0.05, closes }, { id: "NOTIME2", day: day(48), at: null, price: 0.05, closes }, { id: "VOID", day: day(0), at: at(0), price: 0.02, closes }, { id: "OLD", day: "2026-12-01", at: null, price: 0.1, closes },
  ]);
  await results(sql, ["LATE", "EDGE", "OUT", "NOTIME", "NOTIME2", "OLD"].map((id) => ({ id, yes: true, at: at(80) })).concat([{ id: "VOID", yes: null as unknown as boolean, at: at(80) }]));
  const [k] = await read(sql, ids.cheapYes);
  assert.deepEqual([k.counts.units, k.counts.graded, k.counts.note], [4, 3, "1 void"], "LATE, EDGE, NOTIME and the void");
});

function tierMarks(n: number, thinEvery: number) {
  const ms: Mark[] = [], rs: Array<{ id: string; yes: boolean; at: string }> = [], r = stream(3);
  for (let i = 0; i < n; i++) {
    const id = `E${String(i).padStart(5, "0")}`, closes = T0 + (3 + (i % 25)) * DAY, thin = i % thinEvery === 0, price = [0.2, 0.4, 0.6][i % 3];
    ms.push({ id, day: iso(T0).slice(0, 10), at: iso(T0), price, bid: price - (thin ? 0.08 : 0.01), ask: price + (thin ? 0.08 : 0.01), closes: iso(closes) });
    rs.push({ id, yes: r() < price, at: iso(closes + H) });
  }
  return { ms, rs };
}
test("thin quotes: it waits for 1,500 events and 300 thin ones, reads the shortest run that has both, once", async () => {
  const sql = await freshStore(), { ms, rs } = tierMarks(1700, 5);
  await marks(sql, ms); await results(sql, rs);
  await setJudge(sql, ids.scorecard, true);
  const { spy, asked } = spied(sql);
  const [dry] = await read(spy, ids.scorecard, true);
  assert.deepEqual([dry.counts.units, dry.counts.graded, dry.gate.open, dry.look], [1700, 1700, true, null]);
  assert.match(String(dry.counts.note), /^340 of the 300 thin/); assert.ok(!asked.some(readsAnswer));
  const k = kept((await read(sql, ids.scorecard))[0])!;
  assert.ok(k.cell.rows >= 1500 && k.cell.rows < 1700, String(k.cell.rows)); assert.equal(k.cell.own!.verdict, "DID NOT PASS");
  assert.equal((k.also.readings as unknown[]).length, 3); assert.doesNotMatch(JSON.stringify(k), /NaN|Infinity/);
  const few = await freshStore(), t = tierMarks(1700, 10);
  await marks(few, t.ms); await results(few, t.rs); await setJudge(few, ids.scorecard, true);
  const [w] = await read(few, ids.scorecard);
  assert.deepEqual([w.counts.graded, w.gate.open, w.look], [1700, false, null], "170 thin ones are too few");
  assert.equal(kept((await read(few, ids.scorecard, false, Date.parse("2027-06-30T01:00:00Z")))[0])!.cell.rows, 1700, "on the last day it reads what there is");
});
test("thin quotes: one unit an event, its earliest mark a day before the first-stored close; ten cents itself is not thin", async () => {
  const sql = await freshStore(), close = iso(T0 + 5 * DAY);
  await marks(sql, [
    { id: "A-1", event: "A", day: "2026-12-03", at: iso(T0), price: 0.5, bid: 0.45, ask: 0.55, closes: close }, { id: "A-2", event: "A", day: "2026-12-04", at: iso(T0 + DAY), price: 0.5, bid: 0.3, ask: 0.7, closes: close },
    { id: "B-1", event: "B", day: "2026-12-07", at: iso(T0 + 4 * DAY + H), price: 0.5, closes: close }, { id: "C-1", event: "C", day: "2026-12-03", at: iso(T0), price: 0.5, closes: close }, { id: "C-2", event: "C", day: "2026-12-04", at: iso(T0 + DAY), price: 0.5, closes: close },
    { id: "D-1", event: "D", day: "2026-12-03", at: null, price: 0.5, closes: close },
  ]);
  await results(sql, [{ id: "A-1", yes: true, at: close }, { id: "A-2", yes: true, at: close }, { id: "B-1", yes: true, at: close }, { id: "C-1", yes: null, at: close }, { id: "C-2", yes: true, at: close }]);
  const [e] = await read(sql, ids.scorecard);
  assert.deepEqual([e.counts.units, e.counts.graded, e.counts.note], [2, 1, "0 of the 300 thin ones it also needs; 1 void"], "a void unit is not replaced by its event's other bet");
});

const calRow = (i: number, o: { slot?: string; hit?: boolean | null; move?: number; at?: number; detail?: Record<string, unknown> } = {}): Row => ({
  kind: "c5-cal", subject: `S${String(i).padStart(4, "0")}`, slot: o.slot ?? "2027-01-05:2027-01-06:earnings", made_at: "2027-01-05T21:40:00Z", due_at: iso(Date.parse("2027-01-07T21:30:00Z") + (o.at ?? i) * 1000), quoted: 0.05,
  detail: { kind: "earnings", price: 20, share: 0.05, interval: [0.045, 0.055], topFifth: i % 5 === 0, ...o.detail }, hit: o.hit === undefined ? true : o.hit, outcome: { move: o.move ?? (i % 20 === 0 ? 0.3 : 0.24) },
});
test("the calendar: superseded rows are no events, 1,000 graded ones open it, the first 1,000 are read, once", async () => {
  const sql = await freshStore();
  const old = Array.from({ length: 400 }, (_, i) => calRow(i, { slot: "2027-01-04:2027-01-06:earnings", hit: null }));
  await store(sql, [...old, ...Array.from({ length: 999 }, (_, i) => calRow(i)), calRow(5000, { slot: "2027-01-04:2027-01-06:split" })]);
  await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ ungraded: "superseded by a later row before the event" })}::jsonb where hit is null`;
  await setJudge(sql, ids.calendar, true);
  const { spy, asked } = spied(sql);
  const [e] = await read(spy, ids.calendar);
  assert.deepEqual([e.counts.units, e.counts.graded, e.gate.open, e.look, e.counts.note], [1000, 999, false, null, "1 more had left the calendar before their day"]);
  assert.ok(!asked.some(readsAnswer));
  const { countedTallies } = await import("../algo21/counted.server.ts");
  assert.equal((await countedTallies(sql)).get(ids.calendar)!.graded, 1000, "the calendar's own count leaves the superseded rows out");
  await store(sql, [calRow(999, { at: 9000 }), calRow(1000, { at: 9001, move: 0.9 })]);
  const k = kept((await read(sql, ids.calendar))[0])!;
  assert.deepEqual([k.cell.rows, k.cell.own!["history figure, earnings"]], [1000, "PASSES"]);
  assert.equal((k.also.history as Array<{ observed: number }>)[0].observed, 0.05, "0.24 is not a move of 25%");
  await sql`update estimates set outcome = '{"move": 0.9}'::jsonb where kind = 'c5-cal'`;
  assert.deepEqual(kept((await read(sql, ids.calendar))[0])!.cell, k.cell);
});
test("the calendar's companion reads each stock's volatility third from stored closes", async () => {
  const sql = await freshStore(), r = stream(9), closes: Array<{ symbol: string; day: string; close: number }> = [];
  for (let s = 0; s < 30; s++) for (let d = 70, p = 20; d >= 1; d--) { p *= 1 + (r() - 0.5) * 0.002 * (s + 1); closes.push({ symbol: `S${String(s).padStart(4, "0")}`, day: iso(Date.parse("2027-01-06T00:00:00Z") - d * DAY).slice(0, 10), close: p }); }
  await sql.query(`insert into closes_daily (symbol, day, close, adj_factor, source) select symbol, day, close, 1, 'made-up' from jsonb_to_recordset($1::jsonb) as x(symbol text, day date, close float8)`, [JSON.stringify(closes)]);
  await store(sql, Array.from({ length: 1000 }, (_, i) => calRow(i)));
  await setJudge(sql, ids.calendar, true);
  const c = kept((await read(sql, ids.calendar))[0])!.also.equallyVolatile as { topTercile: number; noVolatility: number; note: string };
  assert.deepEqual([c.topTercile, c.noVolatility], [10, 970], c.note);
});
