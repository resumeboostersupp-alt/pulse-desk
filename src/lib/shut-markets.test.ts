// kpm2-b (2026-12-30): markets an exchange has said are not trading, and what a price on the tabs is.
//   node --experimental-strip-types --test src/lib/shut-markets.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "./test-tsx.ts";
import type { Sql } from "./db.ts";

tsxImports();
const { migratedDb } = await import("./test-pglite.ts");
const { asShutStore, lockShut, nextShut, openPicks, partShut, shutCounts, shutNow, shutWords, whyShut } = await import("./shut-markets.ts");
const { noteShut, readShut, shutIds } = await import("./shut-markets.server.ts");
const { displayBoard, eventView, marketBoard, visitorBoard } = await import("./bets-board.server.ts");
const { searchQuestions } = await import("./bets.server.ts");
const { basisShort, bookState, buyNow, buyWords, chanceBasis, chanceOf, chanceText } = await import("./price-words.ts");
const { quoteOf } = await import("./bets.ts");
const { Question } = await import("../components/bets.tsx");
const { NotTradingFold } = await import("../components/bet-board.tsx");

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const draw = (c: unknown, props: Record<string, unknown>) => wordsOf(renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props)));

test("the reason is the exchange's own, and an unknown word is not guessed at", () => {
  assert.equal(whyShut("kalshi", { status: "inactive" }), "paused");
  for (const s of ["closed", "determined", "disputed", "amended"]) assert.equal(whyShut("kalshi", { status: s }), "waiting", s);
  assert.equal(whyShut("kalshi", { status: "finalized" }), "settled");
  assert.equal(whyShut("kalshi", { status: "some new word" }), "not trading");
  assert.equal(whyShut("polymarket", { closed: true }), "ended");
  assert.equal(shutWords("kalshi", "waiting"), "closed, waiting for its result");
  assert.equal(shutCounts([{ why: "paused" }, { why: "waiting" }, { why: "waiting" }]), "2 waiting for a result, 1 paused");
});

test("an answer holds only until the market is next seen trading", () => {
  const store = nextShut({}, { "kalshi|A": "paused", "kalshi|B": "waiting" }, [], NOW - 30 * 60_000);
  assert.equal(shutNow(store, { venue: "kalshi", id: "A", seenAt: ago(120) })?.why, "paused");
  assert.equal(shutNow(store, { venue: "kalshi", id: "A", seenAt: ago(5) }), null, "read as trading since: it is back");
  assert.equal(shutNow(store, { venue: "polymarket", id: "A", seenAt: ago(120) }), null);
  assert.deepEqual(Object.keys(nextShut(store, {}, ["kalshi|A"], NOW)), ["kalshi|B"], "a quote clears it");
  assert.deepEqual(nextShut(store, {}, [], NOW + 80 * 3600_000), {}, "old answers go");
  assert.deepEqual(asShutStore({ x: { at: "nonsense", why: "paused" }, y: { at: ago(1), why: "made up" } }), {});
  assert.equal(partShut([{ venue: "kalshi", id: "A", seenAt: ago(120) }, { venue: "kalshi", id: "C", seenAt: ago(120) }], store).open.length, 1);
});

test("a lock-in set with a leg that stopped trading after the check is not a set one can buy", () => {
  const set = { legs: [{ event: "Who wins?" }, { event: "Who wins?" }], labels: ["Alice", "Bob"], checkedAt: ago(60) };
  const off = (outcome: string, min: number) => [{ event: "Who wins?", outcome, saidAt: ago(min) }];
  assert.equal(lockShut(set, off("Bob", 20)), true);
  assert.equal(lockShut(set, off("Carol", 20)), false);
  assert.equal(lockShut(set, off("Bob", 90)), false, "the check is newer than the answer");
});

test("Best bets: a bet with a leg not trading leaves the list, and the kept picture is not changed", () => {
  const leg = (id: string) => ({ venue: "kalshi", id, quoteAt: ago(100) });
  const view = { bets: { candidates: 2, rows: [{ venue: "kalshi", id: "A", band: "A", quoteAt: ago(100) }, { venue: "kalshi", id: "C", band: "A", quoteAt: ago(100) }] }, best: { rows: [{ key: "1", leg: leg("C"), second: leg("A"), other: null }, { key: "2", leg: leg("C"), second: null, other: null }] } };
  const before = JSON.stringify(view);
  const seen = openPicks(view, { "kalshi|A": { at: ago(10), why: "settled" } });
  assert.deepEqual(seen.bets.rows.map((r) => r.id), ["C"]);
  assert.equal(seen.bets.candidates, 1);
  assert.deepEqual(seen.best?.notTrading, ["1"]);
  assert.equal(JSON.stringify(view), before);
});

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const add = (id: string, event: string, outcome: string, vol: number, exclusive = false) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, seen_at) values ('kalshi', $1, $2, $3, $4, 'Sports', 0.5, 0.49, 0.51, $5, $5, now() + interval '2 days', 'https://x', $6, '', '', now() - interval '2 hours')`,
      [id, id.split("-")[0], event, outcome, vol, exclusive],
    );
  await add("OVER-1", "Did the game end?", "Yes", 900000);
  await add("LIVE-1", "Will it rain?", "Yes", 5000);
  await add("F-A", "Who wins the seat?", "Alice", 700, true);
  await add("F-B", "Who wins the seat?", "Bob", 700, true);
  await noteShut(sql, { "kalshi|OVER-1": "settled", "kalshi|F-B": "paused" }, []);
  return sql;
}

test("a finished market leaves the board and the open questions, is named apart, and comes back when read again", async () => {
  const sql = await seeded();
  const b = await marketBoard(sql, { venue: "kalshi" });
  assert.ok(!b.rows.some((r) => r.id === "OVER-1" || r.id === "F-B"));
  for (const list of Object.values(b.lead)) if (Array.isArray(list)) assert.ok(!list.some((r) => r.id === "OVER-1"));
  assert.equal(b.notTrading?.n, 2);
  assert.deepEqual([b.notTrading?.rows[0].id, b.notTrading?.rows[0].why], ["OVER-1", "settled"]);
  assert.match(draw(NotTradingFold, { venue: "kalshi", off: b.notTrading }), /Not trading now: 2 markets/);
  const ids = await shutIds(sql);
  assert.deepEqual([...ids.kalshi].sort(), ["F-B", "OVER-1"]);
  const list = await searchQuestions(sql, { venue: "kalshi" }, { notTrading: ids });
  assert.ok(!list.rows.some((r) => r.key.includes("OVER")));
  assert.ok((await searchQuestions(sql, { venue: "kalshi", q: "game end" }, { notTrading: ids })).rows.length === 1, "a search still finds it");
  assert.ok((await searchQuestions(sql, { venue: "kalshi" })).rows.some((r) => r.key.includes("OVER")), "the collector's own callers read what they always read");
  const ev = await eventView(sql, "kalshi", "F");
  assert.equal(ev?.outcomes.find((o) => o.id === "F-B")?.shut, "paused");
  assert.equal(ev?.sum, null, "a field with a market nobody can trade has no sum to buy");
  await sql.query(`update bets set seen_at = now() + interval '1 second' where id = 'OVER-1'`);
  const later = NOW + 30 * 60_000;
  const back = await visitorBoard(sql, later);
  assert.ok(back.rows.some((r) => r.id === "OVER-1"), "read as trading again: back by itself");
});

test("the recorders of registered tests still read every row", async () => {
  const sql = await seeded();
  assert.ok((await displayBoard(sql)).rows.some((r) => r.id === "OVER-1"));
  assert.ok(!(await visitorBoard(sql)).rows.some((r) => r.id === "OVER-1"));
  assert.equal(Object.keys(await readShut(sql)).length, 2);
});

test("Questions: a row not trading says why, and carries no verdict", () => {
  const row = { venue: "kalshi", key: "b:A", title: "Did it end?", url: "https://x", closesAt: null, volumeDay: 1, volume: 1, outcomes: 1, exclusive: false, category: "", sure: null, move: null, top: [{ id: "A", outcome: "Did it end?", other: "", price: 0.9, bid: 0.89, ask: 0.91, change: null, at: ago(100) }], verdict: { call: "BUY YES", reason: "an edge", edges: [], flags: [], kind: null, record: null } };
  const words = draw(Question, { row, rank: 1, open: false, onToggle: () => {}, watched: false, onWatch: () => {}, stored: false, shut: true, shutWhy: "waiting" });
  assert.match(words, /closed, waiting for its result/);
  assert.match(words, /last price/);
  assert.doesNotMatch(words, /BUY YES|an edge/);
});

test("what a price is: hand-worked books", () => {
  // [bid, ask, last, state, chance, what it is, Yes costs, No costs]
  const cases: Array<[number | null, number | null, number | null, string, number | null, string | null, number | null, number | null]> = [
    [0.44, 0.46, 0.3, "two-sided", 0.45, "middle", 0.46, 0.56],
    [0.2, 0.6, 0.35, "wide", 0.35, "last trade", 0.6, 0.8],
    [null, 0.05, 0.87, "no buyers", 0.05, "offer", 0.05, null],
    [0.93, null, 0.95, "no sellers", 0.95, "last trade", null, 0.07],
    [null, null, 0.5, "empty", 0.5, "last trade", null, null],
    [null, null, null, "empty", null, null, null, null],
    [0.6, 0.4, null, "crossed", null, null, null, null],
  ];
  for (const [bid, ask, last, state, price, basis, yes, no] of cases) {
    const got = quoteOf(bid, ask, last);
    if (price == null) assert.equal(got, null);
    else assert.ok(Math.abs((got as number) - price) < 1e-9, `${bid}/${ask}/${last}: ${got}`);
    assert.equal(bookState(bid, ask), state);
    assert.equal(chanceBasis({ price: got, bid, ask }), basis);
    const cost = buyNow(bid, ask);
    assert.equal(cost.yes, yes);
    if (no == null) assert.equal(cost.no, null);
    else assert.ok(Math.abs((cost.no as number) - no) < 1e-9);
  }
  assert.equal(buyWords(0.44, 0.46), "Yes costs 46¢, No 56¢");
  assert.equal(buyWords(null, 0.05), "Yes costs 5.0¢, nobody is selling No");
  assert.equal(buyWords(0.93, null), "nobody is selling Yes, No costs 7.0¢");
  assert.equal(buyWords(null, null), "nobody is selling either side");
  assert.equal(chanceText({ price: 0.45, bid: 0.44, ask: 0.46 }), "45% Yes");
  assert.equal(chanceText({ price: 0.35, bid: 0.2, ask: 0.6 }), "35% Yes, last trade");
  assert.equal(chanceText({ price: null, bid: null, ask: null }), "no price");
  assert.equal(chanceOf(0.994), "99.4%");
  assert.match(basisShort({ price: 0.05, bid: null, ask: 0.05 }), /only offer/);
});
