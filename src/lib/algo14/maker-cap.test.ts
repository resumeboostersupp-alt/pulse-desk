// algo14: the Kalshi 91-99c paper orders' daily cap takes the lowest hashes over the whole day, from its first new day on.
// Made-up lists of two series, in-memory Postgres, no network.
import { migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Sql } from "../db.ts";
import { MAKER_RULE, makerLine, makerStatus, shownStatus, type GradedOrder } from "../bets13/maker.ts";
import { CAP_SINCE_KEY, SAMPLE_KEY, runMakerJob, type MakerDeps } from "../bets13/maker.server.ts";

const H = 3600_000;
const T = Date.parse("2026-12-29T19:05:00Z"); // 14:05 New York
const SERIES = ["KXHIGHCHI", "KXHIGHNY"];
const tickers = (series: string, day: string) => Array.from({ length: 250 }, (_, i) => `${series}-${day}-B${i}`);
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
const lowest = (names: string[], day: string) => [...names].sort((a, b) => (sha1(`${a}|${day}`) < sha1(`${b}|${day}`) ? -1 : 1)).slice(0, MAKER_RULE.capPerDay).sort();

async function setUp() {
  const sql = await migratedDb();
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, bid, ask, closes_at) select 'kalshi', s || '-X-B', s || '-X', 'high', 'B', 0.95, 0.96, to_timestamp($2 / 1000.0) from unnest($1::text[]) as s`, [SERIES, T + 400 * H]);
  const at = { now: T, down: new Set<string>(), asked: [] as string[] };
  const deps: MakerDeps = {
    now: () => at.now, loadRefusals: async () => undefined, saveRefusals: async () => undefined,
    get: async (url) => {
      at.asked.push(url);
      const series = /series_ticker=(\w+)/.exec(url)?.[1];
      if (!series) return { status: 200, body: {} };
      if (at.down.has(series)) return { status: 500, body: null };
      return { status: 200, body: { cursor: "", markets: tickers(series, "D").map((ticker) => ({ ticker, event_ticker: `${series}-D`, yes_bid_dollars: "0.9500", close_time: new Date(at.now + 200 * H).toISOString(), status: "active" })) } };
    },
  };
  return { sql, at, deps };
}
const written = async (sql: Sql, day: string) => ((await sql.query(`select ticker from maker_orders where ny_day = $1::date order by ticker`, [day])) as Array<{ ticker: string }>).map((r) => r.ticker);
const all = SERIES.flatMap((s) => tickers(s, "D"));

test("500 qualify in two series: the 300 lowest hashes of the whole day are written, not the first series' 250 and 50 more", async () => {
  const { sql, deps } = await setUp();
  const run = await runMakerJob(sql, {}, deps);
  assert.equal(run.ok, true, run.note);
  assert.equal(run.wrote, 300);
  const got = await written(sql, "2026-12-29");
  assert.deepEqual([...got].sort(), lowest(all, "2026-12-29"));
  assert.ok(got.filter((t) => t.startsWith("KXHIGHCHI")).length < 200);
  assert.deepEqual(run.cap, { wholeDaySince: "2026-12-29", daysBefore: 0, ordersBefore: 0 });
  const dry = await runMakerJob(sql, { dry: true }, deps);
  assert.deepEqual([dry.sample?.orders, dry.sample?.capped, dry.sample?.waiting, dry.sample?.complete], [300, 200, 0, true]);
});

test("one series unread: nothing is written until it answers or the day ends; then with the read's own time, and the day is not filled later", async () => {
  const { sql, at, deps } = await setUp();
  at.down.add("KXHIGHNY");
  await runMakerJob(sql, {}, deps);
  assert.equal((await written(sql, "2026-12-29")).length, 0);
  assert.equal((await runMakerJob(sql, { dry: true }, deps)).sample?.waiting, 250);
  at.now = T + 12 * H; // 02:05 New York on 12-30
  at.asked.length = 0;
  const next = await runMakerJob(sql, {}, deps);
  assert.equal(next.wrote, 250);
  assert.deepEqual([...(await written(sql, "2026-12-29"))].sort(), [...tickers("KXHIGHCHI", "D")].sort());
  assert.ok(!at.asked.some((u) => u.includes("series_ticker=") || u.includes("/trades")), "the ended day is not read again, and no trade is read");
  const [p] = (await sql.query(`select extract(epoch from min(placed_at)) * 1000 as a, extract(epoch from max(placed_at)) * 1000 as b from maker_orders`)) as Array<{ a: number; b: number }>;
  assert.deepEqual([Number(p.a), Number(p.b)], [T, T]);
  await runMakerJob(sql, {}, deps);
  assert.equal((await written(sql, "2026-12-29")).length, 250);
});

test("a day begun the old way ends the old way and keeps its orders; the new cap is marked from the next day", async () => {
  const { sql, at, deps } = await setUp();
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [SAMPLE_KEY, JSON.stringify({ day: "2026-12-29", done: [], missed: SERIES, capped: 0, orders: 0, complete: false })]);
  await runMakerJob(sql, {}, deps);
  const old = await written(sql, "2026-12-29");
  assert.equal(old.filter((t) => t.startsWith("KXHIGHCHI")).length, 250);
  assert.equal(old.length, 300);
  assert.equal(((await sql.query(`select 1 from kv where key = $1`, [CAP_SINCE_KEY])) as unknown[]).length, 0);
  at.now = T + 24 * H;
  const run = await runMakerJob(sql, {}, deps);
  assert.deepEqual(run.cap, { wholeDaySince: "2026-12-30", daysBefore: 1, ordersBefore: 300 });
  assert.deepEqual(await written(sql, "2026-12-29"), old);
  assert.deepEqual([...(await written(sql, "2026-12-30"))].sort(), lowest(all, "2026-12-30"));
});

test("while the test runs its address and its log line show counts, never the result", () => {
  const o: GradedOrder = { ticker: "KXHIGHNY-D-B1", event: "KXHIGHNY-D", series: "KXHIGHNY", category: "weather", nyDay: "2026-12-29", price: 0.95, placedAt: T, closeAt: T + 30 * H, tape: "done", throughAt: T + H, atAt: T + H, yes: false, schedule: { day: "2026-12-29", feeType: "quadratic", multiplier: 1 } };
  const s = makerStatus([o], T + 40 * H);
  assert.equal(s.through.mean, -95);
  const shown = shownStatus(s);
  assert.deepEqual([shown.filledThrough, shown.through.mean, shown.atPrice.mean, shown.roundedFee.mean, shown.wrong.n], [1, null, null, null, 0]);
  assert.doesNotMatch(makerLine(s), /95¢|-95/);
  const judged = makerStatus([o], Date.parse("2027-12-31T00:00:00Z"));
  assert.equal(shownStatus(judged), judged);
  assert.match(makerLine(judged), /TOO FEW TO TELL/);
});
