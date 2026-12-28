// buys11: the live crowding count on made-up stores; no outside host.
//   node --experimental-strip-types --test src/lib/buys11/crowd.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { nextSession } from "../nyse-calendar.ts";
import { migratedDb } from "../test-pglite.ts";
import { mulberry } from "../ratings6/study.ts";
import { liveCrowd } from "./crowd.server.ts";

const days = ["2026-08-03"];
while (days.length < 80) days.push(nextSession(days[days.length - 1]));
const DAY = days[days.length - 1];

test("the listed names' own stored closes give the count; a name without them is left out, and nothing is written", async () => {
  const sql = await migratedDb(), R = mulberry(4);
  const trade = days.map(() => 0.04 * (R() - 0.5));
  const put = async (symbol: string, own: number, ds: readonly string[], factor = 1) => {
    let c = 50;
    for (const [i, d] of ds.entries()) { c *= 1 + trade[i] + own * (R() - 0.5); await sql`insert into closes_daily (symbol, day, close, adj_factor) values (${symbol}, ${d}::date, ${c / factor}, ${factor})`; }
  };
  const same = ["A", "B", "C", "D", "E", "F"];
  for (const s of same) await put(s, 0.002, days, s === "B" ? 0.5 : 1);
  await put("SHORT", 0.002, days.slice(-30));
  await put("OLD", 0.002, days.slice(0, -1));
  const c = (await liveCrowd(sql, DAY, [...same, "SHORT", "OLD", "NONE"]))!;
  assert.deepEqual([c.day, c.names, c.read], [DAY, 9, 6]);
  assert.ok(c.bets >= 1 && c.bets < 1.1, String(c.bets));
  assert.equal(c.sector, null);
  assert.equal(await liveCrowd(sql, DAY, same.slice(0, 4)), null);
  assert.equal(await liveCrowd(sql, DAY, [...same.slice(0, 4), "SHORT", "OLD"]), null);
});
