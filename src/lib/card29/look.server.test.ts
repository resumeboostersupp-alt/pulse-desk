// card29 against an in-memory Postgres with every migration: off adds nothing, on adds the clock and the next look, and no row of a bet's end is named.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spied } from "../algo11/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import { fourCards } from "../card20/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { lookStatus, setLook, withLook } = await import("./look.server.ts"), { cardsView, PICTURE_KEY, SWITCH_KEY } = await import("../kpm157/store.server.ts");
const at = new Date(T0).toISOString(), view: CardsView = { at, cards: [], past: [], why: "", when: "", soFar: { cards: 0, games: 0, over: 0 } };

test("off: the picture as it came; on: the clock and the next look; off again: as before", async () => {
  const sql = await migratedDb();
  assert.equal(await withLook(sql, view, [at], T0), view);
  assert.equal((await setLook(sql, true)).on, true);
  const { look, ...rest } = await withLook(sql, view, [at], T0);
  assert.deepEqual(rest, view);
  assert.deepEqual(look, { now: at, when: "We look again at about 6:30 p.m. New York time, and then every half hour." });
  await setLook(sql, false);
  assert.equal(await withLook(sql, view, [at], T0), view);
});

test("the page's picture carries it only while it is on, and the status writes nothing and names no result", async () => {
  const sql = await migratedDb(), put = (k: string, v: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [k, JSON.stringify(v)]);
  assert.deepEqual([(await lookStatus(sql, T0)).cardsOn, (await lookStatus(sql, T0)).says], [false, null]);
  await put(SWITCH_KEY, { on: true });
  await put(PICTURE_KEY, { v: 1, at, cards: [fourCards().hockey], past: [], next: null, counts: { at, checked: {}, cards: {}, none: {}, closed: {}, buys: {}, leans: 0, written: {}, notWritten: 0, programsDiffer: 0, note: "" }, soFar: { cards: 1, games: 1, over: 0 } });
  const fresh = { query: sql.query.bind(sql) } as typeof sql, off = await cardsView(fresh, T0);
  assert.ok(off && !("look" in off) && off.cards.length === 1);
  await setLook(sql, true);
  const { spy, asked } = spied({ query: sql.query.bind(sql) } as typeof sql), status = await lookStatus(spy, T0);
  assert.deepEqual([status.on, status.open, status.toLeave], [true, 1, 0]);
  assert.match(JSON.stringify(status.says), /Pay up to 54¢\. Practice, buy nothing: \$3\.11/);
  assert.ok(asked.length > 0);
  for (const q of asked) assert.doesNotMatch(String(q), /bet_results|\binsert\b|\bupdate\b|\bdelete\b/i);
});
