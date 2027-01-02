// kpm195 against an in-memory Postgres with every migration: the count follows the boards' BUYs and Best bets as shown, a
// planted fault in a stored rule or sentence is counted, and no word of it names a bet, reads an ending or writes a row.
//   node --experimental-strip-types --test src/lib/kpm195/trace.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { putWholeRules } from "../test-whole-rules.ts";
import { buildBest } from "../best-bets.server.ts";
import type { Sql } from "../db.ts";

aliasImports();
const { buysTraced, CANNOT, KEPT_BY_BOARDS } = await import("./trace.server.ts");
const NOW = Date.now(), DAY = 86400_000, iso = (ms: number) => new Date(NOW + ms).toISOString(), close = iso(30 * DAY);
const kv = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const bet = (sql: Sql, venue: string, id: string, event: string, outcome: string, bid: number, ask: number, key = "") =>
  sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
    values ($1, $2, $3, $4, $5, 'Economics', $6, $7, $8, 5000, 5000, $9, '', $10, $11, 'AP', 900, 900, false, $12)`, [venue, id, `E-${id}`, event, outcome, (bid + ask) / 2, bid, ask, close, key, venue === "kalshi" ? 0.07 : 0, iso(-120_000)]);
const rule = (sql: Sql, venue: string, id: string, text: string) => sql.query(`insert into bet_rules (venue, id, rule) values ($1, $2, $3) on conflict (venue, id) do update set rule = excluded.rule, terms = null`, [venue, id, text]);
const ref = (id: string, p: number) => ({ venue: "kalshi", id, family: "fed", chance: p, p, low: p - 0.02, high: p + 0.02, asOf: iso(-600_000), at: iso(-600_000), sources: ["made up"] });

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  // One bet on both exchanges for under $1 with both fees, its rules saying the same.
  await bet(sql, "kalshi", "WIN-K", "Who wins the made-up race?", "Ann Lee", 0.28, 0.3, "race | ann");
  await bet(sql, "polymarket", "win-p", "Who wins the made-up race?", "Ann Lee", 0.5, 0.52, "race | ann");
  await putWholeRules(sql, "Ann Lee", "WIN-K", "win-p");
  await bet(sql, "kalshi", "RATE-K", "Made-up rate after the June meeting?", "Above 3%", 0.48, 0.5);
  await rule(sql, "kalshi", "RATE-K", "If the made-up rate is above 3% after the June meeting, then the market resolves to Yes.");
  await kv(sql, "bet-models-live", { at: iso(-300_000), records: [], refs: [ref("RATE-K", 0.66)], crowds: [], cross: [], flags: [], watch: [], counts: [], note: "" });
  await kv(sql, "top-picks-view", { v: 1, best: await buildBest(sql, [], NOW) });
  return sql;
}

test("every BUY and row is followed; a planted wrong rule is counted under its own name; nothing is written or named", async () => {
  const sql = await seeded();
  // on and after a test's look day the board step itself keeps that test's verdict; the trace writes nothing
  const sizes = async () => JSON.stringify(await sql.query(`select (select string_agg(key, ',' order by key) from kv where key <> all($1) and key not like 'verdict-kept:%') as kv, (select count(*) from bets)::int as bets, (select count(*) from estimates)::int as est, (select count(*) from bet_rules)::int as rules`, [KEPT_BY_BOARDS]));
  const before = await sizes(), r = await buysTraced(sql, NOW);
  assert.equal(await sizes(), before);
  assert.deepEqual(r.read, { boards: true, best: true, rules: true });
  assert.ok(r.looked >= 2, JSON.stringify(r));
  assert.ok(Object.keys(r.byKind).some((k) => k.startsWith("board ")), JSON.stringify(r.byKind));
  assert.ok(Object.keys(r.byKind).some((k) => k.startsWith("best ")), JSON.stringify(r.byKind));
  assert.deepEqual(r.faults, {}, JSON.stringify(r));
  assert.equal(r.clean, r.looked);
  assert.equal(r.cannot, CANNOT);
  for (const name of ["Ann Lee", "made-up race", "WIN-K", "RATE-K"]) assert.ok(!JSON.stringify(r).includes(name), name);
  assert.deepEqual([r.rows, r.noLean], [[], 0]);
  // The same rows with the rule of one bet swapped for another person's.
  await rule(sql, "kalshi", "WIN-K", "If Bob Ray wins in 2027, then the market resolves to Yes. If several names share the win, each of them resolves to Yes. If no winner is announced by December 31, 2027, the market resolves to No.");
  const bad = await buysTraced(sql, NOW);
  assert.ok((bad.faults.who?.buys ?? 0) >= 1, JSON.stringify(bad));
  assert.ok(bad.clean < bad.looked);
  // kpm197: which row, which figure, and the two values; the counts beside them still name nothing.
  const row = bad.rows.find((x) => x.id === "WIN-K")!, { rows, ...counts } = bad;
  assert.deepEqual([row.name, row.faults[0].fault, row.faults[0].figure, row.faults[0].said], ["Who wins the made-up race?: Ann Lee", "who", "who it is about", "Who wins the made-up race?: Ann Lee"]);
  assert.match(row.faults[0].held, /^If Bob Ray wins in 2027/);
  assert.equal(rows.length, bad.looked - bad.clean);
  assert.ok(!JSON.stringify(counts).includes("Ann Lee"));
});

test("an empty database reads as nothing to follow, not as a fault", async () => {
  const r = await buysTraced(await migratedDb(), NOW);
  assert.deepEqual([r.looked, r.clean, r.faults], [0, 0, {}]);
});

test("the route is a plain read inside the database window, and this file's reader names no table of endings", () => {
  const jobs = readFileSync(new URL("../../routes/api/jobs.ts", import.meta.url), "utf8"), at = jobs.indexOf('modeArg === "buys-traced"');
  assert.match(jobs.slice(at, at + 700), /tickWindowOpen/);
  const src = readFileSync(new URL("./trace.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /bet_shown|estimates|insert |update |delete |fetch\(/);
});
