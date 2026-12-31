// kpm166: keeping, matching, writing once, the judge and the board, in an in-memory Postgres with every migration applied. No network.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { readLooks } from "../algo7/looks.server.ts";
import { FORWARD, RULE } from "./ids.ts";
import { lineCell, lineJudge, type LineRow } from "./judge.server.ts";
import type { GameLine } from "./lines.ts";
import { gameLines, keepLines, KEPT, lineKalshiIds, lineStatus, runLineStep, setLineSwitch, shownGameLines } from "./lines.server.ts";
import { lineWords, type KeptLines } from "./show.ts";

aliasImports();
const MIN = 60_000, HOUR = 60 * MIN, NOW = Date.parse("2027-01-12T20:00:00Z"), iso = (t: number) => new Date(t).toISOString();
const START = "2027-01-13T00:10:00.000Z";
const line = (over: Partial<GameLine> = {}): GameLine => ({ source: "the-odds-api", game: "g1", sport: "basketball", league: "NBA", names: "pro", women: false, home: "Boston Celtics", away: "Chicago Bulls", start: START, books: 8, p: [0.62, null, 0.38], low: [0.59, null, 0.35], high: [0.65, null, 0.41], said: iso(NOW - 10 * MIN), read: iso(NOW - 8 * MIN), ...over });
type B = { venue?: string; id: string; event: string; outcome: string; bid?: number | null; ask?: number | null; seen?: number; rule: string; closes?: string; game?: string };
const K = (side: string, team: string, over: Partial<B> = {}): B => ({ id: `KXNBAGAME-27JAN12CHIBOS-${side}`, event: "Chicago vs Boston (CHI vs BOS (Jan 12))", outcome: team, rule: `If ${team} wins the Chicago vs Boston Pro Basketball game originally scheduled for Jan 12, 2027, then the market resolves to Yes.`, ...over });
const P: B = { venue: "polymarket", id: "501", event: "Bulls vs. Celtics", outcome: "Bulls", bid: 0.37, ask: 0.39, rule: 'This market will resolve to "Bulls" if Bulls wins the game.', closes: "2027-01-19T00:10:00.000Z", game: START };
async function bets(sql: Sql, list: B[]) {
  for (const b of list) {
    const venue = b.venue ?? "kalshi";
    await sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, closes_at, seen_at) values ($1, $2, 'E', $3, $4, 'Sports', 0.5, $5, $6, 9000, 9000, $7, $8)", [venue, b.id, b.event, b.outcome, b.bid === undefined ? 0.5 : b.bid, b.ask === undefined ? 0.52 : b.ask, b.closes ?? "2027-01-15T00:00:00Z", iso(b.seen ?? NOW - 6 * MIN)]);
    await sql.query("insert into bet_rules (venue, id, rule, terms) values ($1, $2, $3, $4::jsonb)", [venue, b.id, b.rule, JSON.stringify(b.game ? { v: 1, game: b.game } : { v: 1 })]);
  }
}
async function ready(list: B[] = [K("BOS", "Boston"), K("CHI", "Chicago"), P], lines = [line()]) {
  const sql = await migratedDb();
  await setLineSwitch(sql, "record", true);
  await bets(sql, list);
  await keepLines(sql, NOW, lines);
  return sql;
}
const marks = (sql: Sql) => sql.query<Record<string, any>>("select * from game_line_marks order by venue, id");

test("off: nothing is kept, matched, written or shown", async () => {
  const sql = await migratedDb();
  assert.equal(await keepLines(sql, NOW, [line()]), 0);
  assert.equal((await runLineStep(sql, NOW)).on, false);
  assert.equal(await shownGameLines(sql, NOW), null);
  assert.deepEqual(await lineKalshiIds(sql, NOW), []);
  assert.equal((await sql.query("select 1 from game_lines")).length, 0);
  assert.equal((await setLineSwitch(sql, "everything", true)).ok, false);
});

test("one row a game: a newer list writes over it, an older one does not, a game that has begun is not kept, old rows go", async () => {
  const sql = await ready([]);
  assert.equal(await keepLines(sql, NOW, [line()]), 0, "the same list again");
  assert.equal(await keepLines(sql, NOW, [line({ read: iso(NOW), books: 9 }), line({ game: "g2", start: iso(NOW - MIN) })]), 1);
  assert.equal(await keepLines(sql, NOW, [line({ read: iso(NOW - HOUR), books: 4 })]), 0);
  const [r] = await sql.query<any>("select books, p from game_lines");
  assert.deepEqual([r.books, r.p], [9, [0.62, null, 0.38]]);
  await keepLines(sql, Date.parse(START) + 3 * 24 * HOUR + MIN, []);
  assert.equal((await sql.query("select 1 from game_lines")).length, 0);
});

test("a run: both exchanges' questions get the line of their own side, and one row each, once", async () => {
  const sql = await ready(), r = await runLineStep(sql, NOW);
  assert.deepEqual([r.lines, r.matched, r.written, r.flags], [1, 3, 3, 2], r.note);
  const m = await marks(sql);
  assert.deepEqual(m.map((x) => [x.id.slice(-3), x.p, x.side, x.early]), [["BOS", 0.62, "yes", false], ["CHI", 0.38, "no", false], ["501", 0.38, null, false]]);
  assert.equal((await runLineStep(sql, NOW + 5 * MIN)).written, 0);
  const s = await lineStatus(sql, NOW) as any;
  assert.deepEqual(s.last.gates.kalshi, { questions: 2, onAList: 2, beforeStart: 2, lineUnderHour: 2, twoSided: 2, together: 2, gapAnyAge: 2, gapTogether: 2 });
  assert.deepEqual([s.last.lists["the-odds-api NBA"].withQuestion, s.last.leagues.NBA], [1, 1]);
  assert.equal((await gameLines(sql, NOW)).size, 3);
  assert.deepEqual((await lineKalshiIds(sql, NOW)).length, 2);
});

test("line and price over 60 minutes apart, an old price or one side missing: a gap is counted, no row is written, and the miss is counted later", async () => {
  const sql = await ready([K("BOS", "Boston", { seen: NOW - 80 * MIN }), K("CHI", "Chicago", { bid: null })]);
  const r = await runLineStep(sql, NOW), g = ((await lineStatus(sql, NOW)) as any).last.gates.kalshi;
  assert.deepEqual([r.written, g.gapAnyAge, g.gapTogether, g.together], [0, 1, 0, 0]);
  // A newer re-read of the price stands, and closes the distance.
  const at = iso(NOW - 2 * MIN);
  assert.equal((await runLineStep(sql, NOW, new Map([["kalshi|KXNBAGAME-27JAN12CHIBOS-BOS", { at, price: 0.51, bid: 0.5, ask: 0.52, bidSize: 9000, askSize: 9000 }]]))).written, 1);
  await runLineStep(sql, Date.parse(START) - 30 * MIN);
  const v = (await sql.query<{ value: KeptLines }>("select value from kv where key = $1", [KEPT]))[0].value;
  assert.deepEqual([v.missed, Object.keys(v.rows).length], [1, 0], "within the hour of the start no line stands");
});

test("games before the first day are written and marked, never judged", async () => {
  const early = Date.parse("2027-01-05T20:00:00Z"), sql = await migratedDb();
  await setLineSwitch(sql, "record", true);
  await bets(sql, [{ ...K("BOS", "Boston", { seen: early - MIN }), id: "KXNBAGAME-27JAN05CHIBOS-BOS", event: "Chicago vs Boston (CHI vs BOS (Jan 5))", rule: "If Boston wins the Chicago vs Boston Pro Basketball game originally scheduled for Jan 5, 2027, then the market resolves to Yes." }]);
  await keepLines(sql, early, [line({ start: "2027-01-06T00:10:00.000Z", said: iso(early - MIN), read: iso(early - MIN) })]);
  await runLineStep(sql, early);
  assert.equal((await marks(sql))[0].early, true);
  assert.equal((await readLooks(sql, [lineJudge(sql)], NOW)).entries[0].counts.units, 0);
});

test("both writers stop at their ceilings", async () => {
  const sql = await ready();
  await sql.query(`insert into game_line_marks (venue, id, at, version, source, sport, books, said, starts_at, early, p, low, high, bid, ask, quote_at) select 'kalshi', 'F' || n, now(), 'x', 'bovada', 'soccer', 1, now(), now(), true, 0.5, 0, 1, 0.4, 0.5, now() from generate_series(1, ${RULE.ceiling}) n`);
  const r = await runLineStep(sql, NOW);
  assert.ok(r.full && r.written === 0 && /CEILING/.test(r.note));
  const s = await lineStatus(sql, NOW) as any;
  assert.ok(s.megabytes.marks < 12, `${s.megabytes.marks} MB`);
  await sql.query(`insert into game_lines select 'bovada', 'F' || n, 'soccer', null, 'club', false, 'a', 'b', $1::timestamptz, 1, '{0.4,0.3,0.3}', '{0.4,0.3,0.3}', '{0.4,0.3,0.3}', now(), now() from generate_series(1, ${RULE.lineCeiling}) n`, [START]);
  assert.equal(await keepLines(sql, NOW, [line({ game: "new" }), line({ read: iso(NOW) })]), 1, "a game already kept is still brought up to date");
});

test("the judge: counts alone before the day; the bars on the day", async () => {
  const sql = await migratedDb(), sent: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => { sent.push(s.join("?")); return (sql as any)(s, ...v); }, { query: (t: string, v?: unknown[]) => { sent.push(t); return sql.query(t, v as any); } }) as unknown as Sql;
  const day = Date.parse(`${FORWARD.sequential.checkpoints[0].date}T06:00:00Z`);
  const e = (await readLooks(spy, [lineJudge(spy)], day - 24 * HOUR)).entries[0];
  assert.equal(e.look, null);
  assert.ok(sent.every((t) => !/r\.yes\s*(,|from)/.test(t.replace(/\s+/g, " "))), "how a question ended is not selected");
  const row = (d: number, k: number, yes: boolean): LineRow => ({ venue: "kalshi", id: `${d}-${k}`, day: iso(Date.parse("2027-01-08T00:00:00Z") + d * 24 * HOUR).slice(0, 10), source: "the-odds-api", sport: "basketball", p: 0.6, mid: 0.5, side: "yes", cost: 0.5, yes });
  const many = Array.from({ length: 100 }, (_, d) => [0, 1, 2, 3].map((k) => row(d, k, k < 3 - (d % 2)))).flat();
  assert.equal(lineCell(many).barsOk, true);
  assert.equal(lineCell(many.slice(0, 100)).barsOk, false, "too few");
});

test("on the board: the sentence stands beside the call and what a record reads is as before; with calling on, the outside kind of BUY", async () => {
  const { boardVerdicts, displayBoard, recordVerdicts } = await import("../bets-board.server.ts"), { verdictContext } = await import("../bet-verdict.server.ts");
  const at = Date.now(), start = at + 6 * HOUR;
  const put = async (on: object) => {
    const sql = await migratedDb();
    await sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, bid_size, ask_size, volume_day, closes_at, url, exclusive, seen_at, match_key) values ('polymarket', '501', 'E', 'Bulls vs. Celtics', 'Bulls', 'Sports', 0.51, 0.5, 0.52, 9000, 9000, 9000, $1, '', false, now(), '')", [iso(start)]);
    const kept: KeptLines = { at: iso(at), version: RULE.version, rows: { "polymarket|501": [0.62, 0.59, 0.65, 8, "the-odds-api", at - 10 * MIN, start] }, gates: {}, unsure: {}, left: {}, lists: {}, leagues: {}, waiting: [], missed: 0 };
    await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()), ('kpm166-switch', $3::jsonb, now())", [KEPT, JSON.stringify(kept), JSON.stringify(on)]);
    const s = await displayBoard(sql, at), ctx = await verdictContext(sql, at);
    return { shown: boardVerdicts(s, ctx, at).get("polymarket|501")!, plain: recordVerdicts(s, ctx, at).get("polymarket|501")!, ctx };
  };
  const show = await put({ record: true, show: true }), { line: l, ...rest } = show.shown;
  assert.equal(lineWords(l!, at), "Bookmakers say about 6 in 10 (read 10 minutes ago).");
  assert.deepEqual(rest, show.plain, "nothing else differs");
  const call = await put({ record: true, show: true, call: true });
  assert.deepEqual([call.shown.call, call.shown.kind, call.shown.ruleId], ["BUY YES", "fair", FORWARD.id]);
  assert.equal(call.plain.call, "NO BET", "the running records do not see it");
  assert.equal(call.ctx.refs.size, 0);
  const off = await put({ record: true });
  assert.deepEqual([off.shown.line, off.ctx.gameLines], [undefined, null]);
});

test("closed questions with a row are asked for how they ended, in the same queue", async () => {
  const { gradeBets } = await import("../bets.server.ts"), sql = await migratedDb(), sent: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (sql as any)(s, ...v), { query: (t: string, v?: unknown[]) => { sent.push(t); return sql.query(t, v as any); } }) as unknown as Sql;
  await gradeBets(spy, Date.now() + 1000);
  assert.ok(sent.some((t) => t.includes("from game_line_marks where closes_at")));
});
