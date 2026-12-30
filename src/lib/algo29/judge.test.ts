// algo29: the judge of the two forward records, on made-up rows. In-memory Postgres with every migration applied.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { finishOnce } from "../algo11/cells.ts";
import { readOnce } from "../algo11/once.server.ts";
import { BEFORE_FORWARD, FORWARD } from "./ids.ts";
import { accuracyCell, beforeCell, buyCell, buyResults, gains, plainGains, scoreJudges, tenths, type ChanceRow } from "./judge.server.ts";

const day = (i: number) => new Date(Date.parse("2027-01-09T12:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
/** Game i: the home side wins two in three. `p`: our chance of it. */
const row = (i: number, over: Partial<ChanceRow> = {}): ChanceRow => { const won = i % 3 !== 0; return { venue: "kalshi", id: `G${i}`, at: `${day(i % 60)}T23:05:00.000Z`, game: `NHL|${day(i % 60)}|A${i}|H${i}`, kind: "winner", side: "home", line: 0, p: won ? 0.75 + (i % 5) / 100 : 0.3, p_before: 0.5, p_pace: won ? 0.62 : 0.4, buy_side: won ? "yes" : "no", cost: 0.8 + (i % 4) / 100, fee: 0.01, final_home: won ? 3 : 1, final_away: 2, ...over }; };
const many = (n: number, over: (i: number) => Partial<ChanceRow> = () => ({})) => Array.from({ length: n }, (_, i) => row(i, over(i)));
const said = (c: Parameters<typeof finishOnce>[0]) => finishOnce(c, []).verdict;

test("one game is one case however many rows it has, and a tied winner bet has no answer", () => {
  const twice = [row(1), row(1, { id: "other", p: 0.5 }), row(2, { final_home: 2, final_away: 2 })], g = gains(twice);
  assert.equal(g.before.length, 1);
  assert.ok(Math.abs(g.before[0].d - (Math.log(row(1).p / 0.5) + 0) / 2) < 1e-12);
});
test("accuracy: both opponents must be beaten, on enough games", () => {
  assert.equal(said(accuracyCell(many(240), 200)), "verdict: PASSES");
  assert.equal(said(accuracyCell(many(150), 200)), "verdict: TOO FEW TO TELL");
  assert.equal(said(accuracyCell(many(240, (i) => ({ p_pace: i % 3 ? 0.9 : 0.1 })), 200)), "verdict: DID NOT PASS", "the pace was better");
});
test("BUYs: only the first of each bet and side counts, after its cost and fee", () => {
  const list = [row(1, { at: "2027-01-10T23:35:00.000Z", cost: 0.1 }), row(1, { cost: 0.8 }), row(4, { buy_side: null }), row(3, { cost: 0.8 })];
  assert.deepEqual(buyResults(list).map((x) => Math.round(x.d * 100)), [19, 19], "a No that came true pays too");
  assert.equal(said(buyCell(many(240))), "verdict: PASSES");
  assert.equal(said(buyCell(many(90))), "verdict: TOO FEW TO TELL");
  assert.equal(said(buyCell(many(240, () => ({ cost: 0.999, fee: 0.02 })))), "verdict: DID NOT PASS");
  assert.equal(tenths(many(30)).reduce((a, t) => a + t.rows, 0), 30);
});

test("before the start: the last row of each bet against the plain share of past games", () => {
  const ahead = (i: number, over: Partial<ChanceRow> = {}) => row(i, { p_plain: 0.5, ...over });
  assert.equal(said(beforeCell(Array.from({ length: 240 }, (_, i) => ahead(i)), 200)), "verdict: PASSES");
  assert.equal(said(beforeCell(Array.from({ length: 240 }, (_, i) => ahead(i, { p_plain: i % 3 ? 0.95 : 0.05 })), 200)), "verdict: DID NOT PASS");
  assert.equal(plainGains([ahead(1, { at: "2027-01-10T22:35:00.000Z", p: 0.5 }), ahead(1, { at: "2027-01-10T22:05:00.000Z", p: 0.9 })])[0].d, 0, "only the last row counts");
});

test("the look: counts only before the day, read once and kept on it; early games and later ones never count", async () => {
  const sql = await migratedDb();
  const put = (r: ChanceRow, early = false) => sql.query(`insert into score_chances (venue, id, at, version, league, game, starts_at, early, phase, kind, side, line, played, home, away, source, score_at, p, p_before, p_pace, buy_side, cost, fee, final_home, final_away) values ($1,$2,$3,'score-v1','NHL',$4,$3,$5,'during',$6,$7,$8,30,1,1,'nhl',$3,$9,$10,$11,$12,$13,$14,$15,$16)`, [r.venue, r.id, r.at, r.game, early, r.kind, r.side, r.line, r.p, r.p_before, r.p_pace, r.buy_side, r.cost, r.fee, r.final_home, r.final_away]);
  for (const r of many(210)) await put(r);
  await put(row(900), true);
  await put(row(901, { game: "NHL|2027-04-21|X|Y" }));
  const judges = scoreJudges(sql, 0).filter((j) => j.id === FORWARD.NHL.id);
  const before = await readOnce(sql, judges, Date.parse("2027-04-30T12:00:00Z"));
  assert.deepEqual(before.map((x) => [x.part, x.counts.units, x.counts.graded, x.gate.open, x.look]), [["accuracy", 210, 210, false, null], ["buys", 210, 210, false, null]]);
  assert.deepEqual((await readOnce(sql, scoreJudges(sql, 0).filter((j) => j.id === BEFORE_FORWARD.NHL), Date.parse("2027-04-30T12:00:00Z"))).map((x) => x.counts.units), [0, 0], "rows with the score are no rows from before the start");
  const due = await readOnce(sql, scoreJudges(sql, 0), Date.parse("2027-05-01T12:00:00Z"));
  assert.deepEqual(due.filter((x) => x.registerId === FORWARD.NHL.id).map((x) => said(x.look!.cell)), ["verdict: PASSES", "verdict: PASSES"]);
  assert.deepEqual(due.filter((x) => x.registerId === FORWARD.NFL.id).map((x) => x.look), [null, null]);
  await sql.query("update score_chances set final_home = 0");
  const again = await readOnce(sql, judges, Date.parse("2027-06-01T12:00:00Z"));
  assert.equal(said(again[0].look!.cell), "verdict: PASSES", "the first reading stands");
});
