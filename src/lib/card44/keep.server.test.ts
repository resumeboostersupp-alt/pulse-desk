// card44 against an in-memory Postgres with every migration, all rows made up: off means nothing; a card opens as it was first shown
// whatever our words or its price do later; cards taken back or of before the switch stay in the list; no statement names a result,
// and turning every stored ending round changes nothing; on a kind's own day the record is the judge's own answer, and not before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spied } from "../algo11/made-up.ts";
import { fourCards } from "../card20/made-up.ts";
import type { Sql } from "../db.ts";
import type { Card } from "../kpm157/card.ts";
import { T0 } from "../kpm157/made-up.ts";
import { cardRow } from "../kpm157/shown.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { closedCard } from "../kpm157/words.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { PastPage } from "./keep.server.ts";

aliasImports();
const keep = await import("./keep.server.ts"), rec = await import("./record.server.ts"), { sectionsOf } = await import("./more.ts");
const store = await import("../kpm157/store.server.ts"), { readOnce } = await import("../algo11/once.server.ts"), { cardJudges } = await import("../kpm157/judge.server.ts");
const MIN = 60_000, iso = (t: number) => new Date(t).toISOString();
const four = fourCards(), so = { cards: 1, games: 1, over: 0 };
const viewOf = (cards: Card[], past: Card[] = [], o: Partial<CardsView> = {}): CardsView => ({ at: iso(T0), cards, past, why: "", when: "", soFar: so, coinsSoFar: so, nbaSoFar: so, wxSoFar: so, ...o });
const GROUP = { hockey: "main", nba: "nba", coin: "coins", weather: "weather" } as const;
const write = async (sql: Sql, now = T0) => { for (const [k, c] of Object.entries(four) as Array<[keyof typeof four, Card]>) await store.writeShown(sql, [cardRow(c, closedCard(c))], now + Object.keys(four).indexOf(k) * 1000, 200, GROUP[k]); };
const all = { group: null, day: null, after: null };
const RESULT = /bet_results|\byes\b|final_home|final_away|got_price|got_at|settle/i;

test("off: nothing is copied, kept or handed out, and the page's picture is as it came", async () => {
  const sql = await migratedDb(), view = viewOf([four.hockey]);
  await write(sql);
  assert.deepEqual(await keep.keepCards(sql, T0, view), { on: false, copied: 0, withMore: 0, turns: 0 });
  assert.deepEqual([await keep.pastPage(sql, all, T0), await rec.recordView(sql, T0), await keep.withFind(sql, view)], [null, null, view]);
  assert.equal(((await sql.query("select 1 from card_kept")) as unknown[]).length, 0);
  // Keeping alone shows nothing; showing turns keeping on; hiding goes on keeping.
  await keep.setKeep(sql, true);
  assert.equal(await keep.pastPage(sql, all, T0), null);
  await keep.setFind(sql, true);
  assert.deepEqual(await keep.withFind(sql, view), { ...view, find: true });
  await keep.setFind(sql, false);
  assert.equal((await keep.keepCards(sql, T0, view)).on, true);
});

test("each card opens as it was first shown; later prices, words and states stand beside it; nothing written is ever changed", async () => {
  const sql = await migratedDb(), cards = Object.values(four);
  await write(sql);
  await keep.setFind(sql, true);
  const v0 = viewOf(cards, [], { easy: true, ends: true });
  assert.deepEqual(await keep.keepCards(sql, T0 + 5 * MIN, v0), { on: true, copied: 4, withMore: 4, turns: 0 });
  const first = (await keep.pastPage(sql, all, T0))!;
  assert.deepEqual(first.rows.map((r) => r.kind), ["wx-high", "coin-day", "nba-winner", "nhl-spread-before"], "the newest first");
  for (const r of first.rows) {
    const c = cards.find((x) => x.kind === r.kind)!, w = closedCard(c);
    assert.deepEqual([r.first.state, r.first.note, r.first.what, r.first.pay, r.first.amount, r.first.why], [w.state, w.note, w.what, w.pay, w.amount, w.why]);
    assert.deepEqual([r.first.price, r.first.limit, r.first.shares, r.first.cost, r.first.win, r.first.part], [c.price, c.limit, c.practice.shares, c.practice.cost, c.practice.win, c.part]);
    assert.deepEqual(r.more, { exact: true, on: ["easy", "ends"], parts: sectionsOf(c, v0, Date.parse(r.firstAt)) });
  }
  const moved: Card = { ...four.hockey, price: 0.52, priceAt: iso(T0 + 30 * MIN), firstAt: iso(T0) }, back: Card = { ...moved, price: 0.7, state: "PASS", stateWhy: "The price is now too high." };
  // The switches are others by now, so our words are others too.
  assert.deepEqual(await keep.keepCards(sql, T0 + 35 * MIN, viewOf([moved])), { on: true, copied: 0, withMore: 0, turns: 1 });
  assert.equal((await keep.keepCards(sql, T0 + 35 * MIN, viewOf([moved]))).turns, 0, "the same look twice adds nothing");
  await keep.keepCards(sql, T0 + 65 * MIN, viewOf([], [back]));
  await keep.keepCards(sql, T0 + 300 * MIN, viewOf([], [{ ...back, state: "DONE", stateWhy: "The pick was right." }]));
  const later = (await keep.pastPage(sql, all, T0))!, h = later.rows.find((r) => r.kind === "nhl-spread-before")!;
  assert.deepEqual(later.rows.map(({ turns: _, ...r }) => r), first.rows.map(({ turns: _, ...r }) => r), "not a letter of the first showing moved");
  assert.deepEqual(h.turns, [{ at: iso(T0 + 35 * MIN), is: "open", price: 0.52, limit: 0.54 }, { at: iso(T0 + 65 * MIN), is: "back", why: "The price is now too high." }, { at: iso(T0 + 300 * MIN), is: "over" }]);
  assert.doesNotMatch(JSON.stringify(later), /was right|was wrong|0\.7\b/);
});

test("a card of before the switch is in the list with its four lines, and says that the rest was not kept; a later look is marked as later", async () => {
  const sql = await migratedDb();
  await write(sql);
  await keep.setFind(sql, true);
  await keep.keepCards(sql, T0 + 600 * MIN, viewOf([], [{ ...four.coin, price: 0.51, priceAt: iso(T0 + 25 * MIN), state: "PASS", stateWhy: "The price we hold is too old." }]));
  const rows = (await keep.pastPage(sql, all, T0))!.rows, of = (k: string) => rows.find((r) => r.kind === k)!;
  assert.equal(rows.length, 4);
  assert.equal(of("nba-winner").more, null);
  assert.equal(of("nba-winner").first.what, closedCard(four.nba).what);
  assert.equal(of("coin-day").more?.exact, false);
  assert.ok(of("coin-day").more!.parts.length > 0);
  assert.equal(of("coin-day").turns[0].is, "back");
});

test("by kind, by New York day, and page by page without a card twice or left out", async () => {
  const sql = await migratedDb();
  await keep.setFind(sql, true);
  // 23 cards, three of them in the same moment.
  for (let i = 0; i < 23; i++) { const c: Card = { ...four.hockey, id: `M${String(i).padStart(2, "0")}`, eventKey: `g${i}` }; await store.writeShown(sql, [cardRow(c, closedCard(c))], T0 + Math.floor(i / 3) * 3600_000, 200); }
  await store.writeShown(sql, [cardRow(four.nba, closedCard(four.nba))], T0, 200, "nba");
  await keep.keepCards(sql, T0, viewOf([]));
  const seen: string[] = [];
  let after: { at: string; key: string } | null = null, pages = 0;
  for (;;) {
    const p: PastPage = (await keep.pastPage(sql, { ...all, after }, T0))!;
    pages++;
    seen.push(...p.rows.map((r) => r.id));
    if (!p.more) break;
    const l = p.rows.at(-1)!;
    after = { at: l.firstAt, key: `${l.venue}|${l.id}|${l.side}|${l.kind}` };
  }
  assert.deepEqual([pages, seen.length, new Set(seen).size], [3, 24, 24]);
  assert.deepEqual((await keep.pastPage(sql, { ...all, group: "nba" }, T0))!.rows.map((r) => r.id), [four.nba.id]);
  // T0 is 6 p.m. on January 10 in New York, so from the sixth hour on it is the 11th.
  const on = async (day: string) => (await keep.pastPage(sql, { ...all, day, group: "hockey" }, T0))!;
  assert.deepEqual([(await on("2030-01-11")).rows.length, (await on("2030-01-10")).more, (await on("2030-01-09")).rows.length], [5, true, 0]);
  assert.deepEqual((await keep.cardCounts(sql)).nba, { cards: 1, late: 1 }, "a card after the last day of its test is counted as that");
});

/** Made-up hockey games of the spring of 2027: enough for one part, each card won or lost as `won` says. */
async function spring(sql: Sql, won: (i: number) => boolean) {
  for (let i = 0; i < 24; i++) {
    const day = new Date(Date.UTC(2027, 2, 1 + i)).toISOString().slice(0, 10), end = `${day}T23:00:00.000Z`, c: Card = { ...four.hockey, id: `S${i}`, eventKey: `s${i}`, eventDay: day, startsAt: `${day}T20:00:00.000Z`, endsAt: end };
    await store.writeShown(sql, [cardRow(c, closedCard(c))], Date.parse(`${day}T18:00:00Z`), 200);
    await sql.query("insert into bet_results (venue, id, yes, checked_at) values ('kalshi', $1, $2, $3::timestamptz) on conflict (venue, id) do update set yes = excluded.yes", [c.id, won(i), `${day}T23:30:00Z`]);
  }
  await keep.keepCards(sql, Date.parse("2027-04-01T12:00:00Z"), viewOf([]));
}

test("before the day no statement names a result and every ending turned round changes nothing; on the day the record is the judge's own", async () => {
  const sql = await migratedDb(), before = Date.parse("2027-06-30T23:59:00Z"), day = Date.parse("2027-07-01T12:00:00Z");
  await keep.setFind(sql, true);
  await spring(sql, (i) => i % 2 === 0);
  const { spy, asked } = spied(sql);
  const look = async () => JSON.stringify([await rec.recordView(spy, before), await keep.pastPage(spy, all, before), await keep.keepStatus(spy)]);
  const was = await look();
  await keep.keepCards(spy, before, viewOf([four.hockey]));
  assert.ok(asked.length > 8);
  for (const q of asked) { assert.doesNotMatch(q, RESULT, q); assert.doesNotMatch(q, /update bet_shown|delete/); }
  assert.ok(!asked.some((q) => /select key, value from kv/.test(q)), "no judge's answer is asked for before the day");
  await sql.query("update bet_results set yes = not yes");
  assert.equal(await look(), was);
  await sql.query("update bet_results set yes = not yes");
  const line = async (now: number) => (await rec.recordView(sql, now))!.find((l) => l.id === "hockey")!;
  assert.deepEqual(await line(before), { id: "hockey", name: "Hockey", on: "2027-07-01", cards: 24, late: 0, due: false, said: null });
  // The day has come, and the judge has not read yet: still no sum.
  assert.deepEqual([(await line(day)).due, (await line(day)).said], [true, null]);
  const judges = cardJudges(sql, day).filter((e) => e.date === "2027-07-01"), looks = await readOnce(sql, judges, day);
  const own = looks.find((l) => l.part === "spread-before")!.look!, curve = (own.also as { everyCard: { end: number; oneDollarOnEach: number; worstFall: number } }).everyCard, said = (await line(day)).said!;
  assert.deepEqual([said.end, said.oneDollar, said.worstFall, said.counted, said.left, said.readOn], [curve.end, curve.oneDollarOnEach, curve.worstFall, 24, 0, "2027-07-01"]);
  assert.equal(said.end, Math.round((100 + 12 * four.hockey.practice.win - 12 * four.hockey.practice.cost) * 100) / 100);
  assert.deepEqual(said.parts.map((p) => [p.verdict, p.counted, p.came]), [["too few", 24, 0.5], ["too few", 0, null], ["too few", 0, null], ["too few", 0, null]]);
  // The other kinds still wait, and a later turn of a stored ending moves nothing: the judge reads once.
  assert.ok((await rec.recordView(sql, day))!.filter((l) => l.id !== "hockey").every((l) => l.said === null && !l.due));
  await sql.query("update bet_results set yes = not yes");
  assert.deepEqual((await line(day)).said, said);
});

test("one part of a kind not written yet: no sum for the kind", async () => {
  const sql = await migratedDb(), day = Date.parse("2027-07-01T12:00:00Z");
  await keep.setFind(sql, true);
  await spring(sql, () => true);
  await readOnce(sql, cardJudges(sql, day).filter((e) => e.date === "2027-07-01" && e.part !== "long-shot"), day);
  assert.equal((await rec.recordView(sql, day))!.find((l) => l.id === "hockey")!.said, null);
});
