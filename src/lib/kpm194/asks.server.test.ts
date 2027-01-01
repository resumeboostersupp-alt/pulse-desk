// kpm194 (register 2027-01-01-kpm194-board-asks-once) against an in-memory Postgres and a made-up Kalshi: the half-hourly run's own board,
// read with the switch off and on. The cards the daily record is written from must be the same; only the number of requests may differ.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

aliasImports({ "@/lib/db": DB_STUB });
const market = await import("../market.functions.ts"), S = await import("./asks.server.ts"), guard = await import("../bets-guard.ts"), { PLANS } = await import("../exchange-pacer.ts");
const HOST = "api.elections.kalshi.com", MIN = 60_000, T0 = Date.UTC(2027, 0, 5, 6, 8), SERIES = ["KXFEDDECISION", "KXCPIYOY", "KXU3", "KXAAAGASW", "KXRAINLAXM", "KXRAINPVDM", "KXGTEMP"];
// The pace has its own tests: here nothing waits for a turn.
Object.assign(PLANS[HOST]!, { ratePerSec: 10_000, shares: { lists: 10_000, grading: 10_000, live: 10_000, trades: 10_000, other: 10_000 } });
const realFetch = globalThis.fetch;
afterEach(() => { mock.timers.reset(); globalThis.fetch = realFetch; guard.forgetRefusals(); guard.forgetTurns(); });

const eventOf = (s: string, k: number) => `${s}-27${["JAN", "FEB"][k]}`;
const contract = (event: string, k: number) => ({ ticker: `${event}-T${k}`, event_ticker: event, title: `**${event}**?`, yes_sub_title: `Above ${k}.5`, close_time: event.includes("JAN") ? "2027-01-31T20:00:00Z" : "2027-02-28T20:00:00Z", yes_bid_dollars: (0.8 - 0.1 * k + (Date.now() % 7) / 1000).toFixed(3), yes_ask_dollars: (0.82 - 0.1 * k + (Date.now() % 7) / 1000).toFixed(3), volume_fp: "10" });
function kalshi(refuse = Infinity): string[] {
  const log: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const u = new URL(String(input instanceof Request ? input.url : input)), q = u.searchParams;
    if (u.hostname === "api.weather.gov") return Response.json(u.pathname.startsWith("/points") ? { properties: { forecastGridData: "https://api.weather.gov/grid" } } : { properties: { quantitativePrecipitation: { values: [{ validTime: "2027-01-06T00:00:00+00:00/PT6H", value: 5 }] } } });
    if (u.hostname !== HOST) return new Response("{}", { status: 404 });
    log.push(`${u.pathname.split("/").at(-1)} ${q.get("series_ticker") ?? q.get("event_ticker")}`);
    if (log.length >= refuse) return new Response("{}", { status: 429 });
    if (u.pathname.endsWith("/events")) return Response.json({ events: [1, 0].map((k) => ({ event_ticker: eventOf(q.get("series_ticker")!, k) })) });
    return Response.json({ markets: (q.get("event_ticker") ?? "").split(",").filter(Boolean).flatMap((e) => [0, 1, 2, 3, 4].map((k) => contract(e, k))) });
  }) as typeof fetch;
  return log;
}
const db = migratedDb();
async function board(sql: Sql, at: number, refuse?: number) {
  (globalThis as Record<string, unknown>).__testSql__ = sql;
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: at });
  guard.forgetTurns(); // the made-up clock may step back
  const log = kalshi(refuse), got = await market.buildBoardRead({ climate: "no-temps" });
  return { log, cards: got.cards.filter((c) => c.group !== "PredictIt"), unread: got.unread };
}

test("the run's cards are the same with the switch off and on, and sixteen requests become three", async () => {
  const sql = await db;
  const off = [await board(sql, T0), await board(sql, T0 + 30 * MIN)];
  assert.deepEqual(off.map((x) => x.log.length), [16, 16]);
  assert.deepEqual(off[0]!.cards.map((c) => c.group).sort(), ["Climate", "Climate", "Climate", "Fuel", "Inflation", "Jobs", "Rates"]);
  assert.equal((await sql.query(`select 1 from kv where key = $1`, [S.ASKS_KEY])).length, 0, "off, nothing is kept");
  await S.setAsks(sql, true);
  const on = [await board(sql, T0), await board(sql, T0 + 30 * MIN)];
  assert.deepEqual(on.map((x) => x.cards), off.map((x) => x.cards));
  assert.deepEqual(on.map((x) => x.log.length), [16, 3]);
  const joined = on[1]!.log.find((l) => l.includes(","))!;
  assert.deepEqual(joined.replace("markets ", "").split(",").sort(), SERIES.map((s) => eventOf(s, 0)).sort());
  const st = await S.asksStatus(sql);
  assert.deepEqual([st.on, st.severalNames, st.notReadLastRun, st.days["2027-01-05"]], [true, "yes", [], { runs: 2, sent: 15, before: 28, part: 0 }]);
  await S.setAsks(sql, false);
  assert.equal((await sql.query(`select 1 from kv where key = $1`, [S.ASKS_KEY])).length, 0);
  assert.equal((await board(sql, T0 + 60 * MIN)).log.length, 16);
});

test("a refusal: nothing is sent after it, the groups not read are named, and the next run has what was kept", async () => {
  const sql = await db;
  await S.setAsks(sql, true);
  await board(sql, T0);
  const cut = await board(sql, T0 + 30 * MIN, 1);
  assert.equal(cut.log.length, 1);
  assert.deepEqual(cut.cards, []);
  assert.deepEqual([...cut.unread].sort(), ["Fuel", "Inflation", "Jobs", "NBA", "NFL", "Rates"]);
  const st = await S.asksStatus(sql);
  assert.equal(st.notReadLastRun.length, 7);
  assert.ok(Object.values(st.kept).every((k) => k.checked === new Date(T0).toISOString()));
  guard.forgetRefusals();
  assert.equal((await board(sql, T0 + 60 * MIN)).log.length, 3);
  await S.setAsks(sql, false);
});

test("only other steps' requests keep their pace: a request stands back inside the step alone, and a refusal met while it does is obeyed", async () => {
  const url = `https://${HOST}/trade-api/v2/markets?x=1`, waits: number[] = [], timer = globalThis.setTimeout;
  globalThis.setTimeout = ((f: () => void, ms?: number) => { waits.push(ms ?? 0); return timer(f, 0); }) as unknown as typeof setTimeout;
  try {
    await guard.hostTurn(url);
    assert.ok(waits.every((w) => w < 250), `${waits}`);
    const sql = await db;
    await S.setAsks(sql, true);
    await sql.query(`delete from kv where key = $1`, [S.ASKS_KEY]);
    await S.inStep(async () => {
      for (const now of [T0, T0 + MIN]) await board(sql, now);
      waits.length = 0;
      assert.equal(await guard.hostTurn(url), true);
      // The clock stands still: the two games' requests and this one, a quarter of a second each.
      assert.ok(waits.includes(750), `${waits}`);
      const turn = guard.hostTurn(url);
      guard.noteRefusal(HOST);
      assert.equal(await turn, false);
    });
    await S.setAsks(sql, false);
  } finally {
    globalThis.setTimeout = timer;
  }
});

test("where the requests go: the lane's steps from the stored rows", async () => {
  const sql = await db, hosts = (n: number, r = 0) => JSON.stringify({ [HOST]: { requests: n, refusals: r }, "other.example": { requests: 9, refusals: 0 } });
  for (const [job, lane, n, r] of [["crowd", "bets", 30, 1], ["bets", "bets", 50, 0], ["scan", "stocks", 7, 0], ["lane:bets", "bets", 80, 0]] as const) await sql.query(`insert into job_runs (job, slot, lane, status, hosts) values ($1, now(), $2, 'ok', $3::jsonb)`, [job, lane, hosts(n, r)]);
  const st = await S.asksStatus(sql);
  assert.deepEqual([st.requests, st.steps], [80, [{ step: "bets", runs: 1, requests: 50, most: 50, refusals: 0 }, { step: "crowd", runs: 1, requests: 30, most: 30, refusals: 1 }]]);
});
