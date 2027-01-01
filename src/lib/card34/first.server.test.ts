// card34 against an in-memory Postgres with every migration: off adds nothing, on adds one mark, and the status reads no result and writes nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spied } from "../algo11/made-up.ts";
import { fourCards } from "../card20/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { firstStatus, setFirst, withFirst } = await import("./first.server.ts"), { cardsView, PICTURE_KEY, SWITCH_KEY } = await import("../kpm157/store.server.ts");
const at = new Date(T0).toISOString(), view: CardsView = { at, cards: [], past: [], why: "", when: "", soFar: { cards: 0, games: 0, over: 0 } };

test("off: the picture as it came; on: the one mark; off again: as before; the page's own picture follows", async () => {
  const sql = await migratedDb(), put = (k: string, v: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [k, JSON.stringify(v)]);
  assert.equal(await withFirst(sql, view), view);
  assert.deepEqual([(await firstStatus(sql, T0)).cardsOn, (await firstStatus(sql, T0)).cards], [false, 0]);
  await put(SWITCH_KEY, { on: true });
  await put(PICTURE_KEY, { v: 1, at, cards: [fourCards().hockey], past: [], next: null, counts: { at, checked: {}, cards: {}, none: {}, closed: {}, buys: {}, leans: 0, written: {}, notWritten: 0, programsDiffer: 0, note: "" }, soFar: { cards: 1, games: 1, over: 0 } });
  const fresh = () => ({ query: sql.query.bind(sql) }) as typeof sql, off = await cardsView(fresh(), T0);
  assert.ok(off && !("first" in off) && off.cards.length === 1);
  await setFirst(sql, true);
  assert.deepEqual(await withFirst(sql, view), { ...view, first: true });
  assert.deepEqual(await cardsView(fresh(), T0), { ...off, first: true });
  const { spy, asked } = spied(fresh()), status = await firstStatus(spy, T0);
  assert.deepEqual([status.on, status.cardsOn, status.cards, status.says.length], [true, true, 1, 3]);
  assert.ok(asked.length > 0);
  for (const q of asked) assert.doesNotMatch(String(q), /bet_results|\binsert\b|\bupdate\b|\bdelete\b/i);
  await setFirst(sql, false);
  assert.equal(await withFirst(sql, view), view);
});
