// card33 against an in-memory Postgres with every migration: off adds nothing and reads no rule, on adds the words and the rules, and neither reads a result or writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spied } from "../algo11/made-up.ts";
import { fourCards } from "../card20/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { endsStatus, setEnds, withEnds } = await import("./ends.server.ts"), { cardsView, PICTURE_KEY, SWITCH_KEY } = await import("../kpm157/store.server.ts");
const at = new Date(T0).toISOString(), card = fourCards().hockey, view: CardsView = { at, cards: [card], past: [], why: "", when: "", soFar: { cards: 1, games: 1, over: 0 } };

test("off: the picture as it came and no rule read; on: the words and the rules; off again: as before", async () => {
  const sql = await migratedDb(), s = spied(sql);
  assert.equal(await withEnds(s.spy, view), view);
  assert.equal(s.asked.some((q) => /bet_rules/.test(String(q))), false);
  await setEnds(sql, true);
  const { ends, rules, ...rest } = await withEnds(sql, view);
  assert.deepEqual([ends, rest], [true, view]);
  assert.match(rules![`${card.venue}|${card.id}`], /We hold no rule from Kalshi/);
  const had = { ...view, rules: { a: "kept" } };
  assert.deepEqual((await withEnds(sql, had)).rules, { a: "kept" }, "rules already read are not read again");
  await setEnds(sql, false);
  assert.equal(await withEnds(sql, view), view);
});

test("the page's picture carries it only while on; the status reads no result and writes nothing", async () => {
  const sql = await migratedDb(), put = (k: string, v: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [k, JSON.stringify(v)]);
  assert.deepEqual([(await endsStatus(sql, T0)).cardsOn, (await endsStatus(sql, T0)).says], [false, []]);
  await put(SWITCH_KEY, { on: true });
  await put(PICTURE_KEY, { v: 1, at, cards: [card], past: [], next: null, counts: { at, checked: {}, cards: {}, none: {}, closed: {}, buys: {}, leans: 0, written: {}, notWritten: 0, programsDiffer: 0, note: "" }, soFar: { cards: 1, games: 1, over: 0 } });
  const fresh = () => ({ query: sql.query.bind(sql) }) as typeof sql, off = await cardsView(fresh(), T0);
  assert.ok(off && !("ends" in off) && off.cards.length === 1);
  await setEnds(sql, true);
  assert.equal((await cardsView(fresh(), T0))!.ends, true);
  const { spy, asked } = spied(fresh()), status = await endsStatus(spy, T0);
  assert.deepEqual([status.on, status.states], [true, { "PRACTICE ONLY": 1 }]);
  assert.match(JSON.stringify(status.says), /What happens next/);
  assert.ok(asked.length > 0);
  for (const q of asked) assert.doesNotMatch(String(q), /bet_results|\binsert\b|\bupdate\b|\bdelete\b/i);
});
