// card45 and card46 against an in-memory Postgres with every migration: the switch, no question outside the awake minutes, no result read and
// nothing written; and the cards' picture is the same whichever of its reads answers first, in fewer waits one after another.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spied } from "../algo11/made-up.ts";
import { fourCards } from "../card20/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { forgetLine, lineAnswer, lineStatus, setLine } = await import("./line.server.ts"), { PICTURE_KEY, readView, SWITCH_KEY } = await import("../kpm157/store.server.ts");
const { COIN_PICTURE_KEY, COIN_SWITCH_KEY } = await import("../card1/coins.server.ts");
type Sql = Awaited<ReturnType<typeof migratedDb>>;
const MIN = 60_000, HALF = 30 * MIN, at = new Date(T0).toISOString(), soFar = { cards: 1, games: 1, over: 0 };
const fresh = (sql: Sql) => ({ query: sql.query.bind(sql) }) as Sql;
async function filled(): Promise<Sql> {
  const sql = await migratedDb(), put = (k: string, v: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [k, JSON.stringify(v)]);
  const four = fourCards();
  for (const k of [SWITCH_KEY, COIN_SWITCH_KEY, "card15-know", "card18-winter", "card20-easy", "card29-look", "card33-ends", "card34-first", "card44-find"]) await put(k, { on: true });
  await put(PICTURE_KEY, { v: 1, at, cards: [four.hockey], past: [], next: null, counts: { at, checked: {}, cards: {}, none: {}, closed: {}, buys: {}, leans: 0, written: {}, notWritten: 0, programsDiffer: 0, note: "" }, soFar });
  await put(COIN_PICTURE_KEY, { v: 1, at, cards: [four.coin], past: [], counts: { at, listed: 1, checked: 1, cards: 1, none: {}, coinPriceMinutes: {}, written: 1, notWritten: 0, programsDiffer: 0, note: "" }, soFar });
  return sql;
}

test("off: no line, and the page's picture has no mark; on: the open cards; no result is read and nothing written", async () => {
  const sql = await filled();
  forgetLine();
  assert.ok(!("line" in (await readView(sql, T0))!));
  const off = spied(fresh(sql));
  assert.deepEqual(await lineAnswer(async () => off.spy, T0, true), { on: false, now: at, cards: [] });
  assert.equal(off.asked.length, 1, "off costs one small read");
  await setLine(sql, true);
  assert.equal((await readView(sql, T0))!.line, true);
  const { spy, asked } = spied(fresh(sql)), a = await lineAnswer(async () => spy, T0, true), s = await lineStatus(spy, T0);
  assert.ok(a.on && a.cards!.length === 2);
  assert.deepEqual([s.on, s.open], [true, 2]);
  assert.match(s.says!, /^A practice bet card is open: .* 1 more card is open\.$/);
  assert.ok(asked.length > 5);
  for (const q of asked) assert.doesNotMatch(String(q), /bet_results|\binsert\b|\bupdate\b|\bdelete\b/i);
});

test("outside the awake minutes a question never reaches the database, unless the page has just been opened", async () => {
  const sql = await filled(), half = Math.floor(T0 / HALF) * HALF + 48 * HALF;
  await setLine(sql, true);
  let n = 0;
  const of = async () => { n++; return fresh(sql); };
  assert.deepEqual((await lineAnswer(of, half + 20 * MIN, false)).cards, null);
  assert.equal(n, 0);
  await lineAnswer(of, half + 9 * MIN, false); assert.equal(n, 1);
  assert.notEqual((await lineAnswer(of, half + 20 * MIN, false)).cards, null, "what this server still holds"); assert.equal(n, 1);
  await lineAnswer(of, half + 21 * MIN, true); assert.equal(n, 2);
  assert.equal((await lineAnswer(of, half + 56 * MIN, false)).cards, null, "held for half an hour at most"); assert.equal(n, 2);
});

test("the picture is the same in whatever order its reads answer, and a failed part leaves the others", async () => {
  const sql = await filled();
  await setLine(sql, true);
  const whole = await readView(fresh(sql), T0);
  assert.deepEqual(["know", "winter", "easy", "look", "ends", "first", "find", "line"].filter((k) => !(k in whole!)), []);
  for (const turn of [1, 2, 3]) {
    // Answers are handed back in a mixed order: every question waits for a number of empty turns that depends on its text alone.
    const mixed = { query: async (q: string, p?: unknown[]) => { const r = await sql.query(q, p); for (let i = (q.length * turn + JSON.stringify(p ?? []).length * 7) % 23; i > 0; i--) await new Promise((ok) => setImmediate(ok)); return r; } } as Sql;
    assert.deepEqual(await readView(mixed, T0), whole);
  }
  const broken = { query: async (q: string, p?: unknown[]) => { if (JSON.stringify(p ?? []).includes(COIN_PICTURE_KEY)) throw new Error("no answer"); return sql.query(q, p); } } as Sql, rest = await readView(broken, T0);
  assert.deepEqual([rest!.cards.length, rest!.line, rest!.find], [1, true, true]);
});
