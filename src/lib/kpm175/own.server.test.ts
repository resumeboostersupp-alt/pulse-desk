// kpm175: requests to Kalshi counted by who asked and by route, before (switch off) and after (on), in an ordinary half hour with our own
// live check in it, on a visitor's page load, and after a refusal. In-memory Postgres, a made-up exchange, a made-up clock: no real
// request, and nothing hangs on the hour or on how fast the machine is.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import type { AnswerSpec } from "../stored-answer.server.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("../stored-answer.server.ts"), guard = await import("../bets-guard.ts"), { callerOf, setCallerSource } = await import("../net-meter.ts");
const { askerOf, callerName, fromOwnCheck, goodForCheck, isOwnCheck, OWN_CHECK_BOARDS, OWN_CHECK_COOKIE, OWN_CHECK_MAX_MS } = await import("./check.ts");
const { ownChecksOn, setOwnChecks, whoAsks } = await import("./own.server.ts"), { pathShape, PLANS } = await import("../exchange-pacer.ts");
const O = await import("../odds.functions.ts"), { weatherAnswer } = await import("../weather.functions.ts"), { kalshiExchangeAnswer } = await import("../bets-board.functions.ts");
const HOST = "api.elections.kalshi.com", MIN = 60_000, HOUR = 60 * MIN, iso = (t: number) => new Date(t).toISOString();

// The pace has its own tests: here nothing waits for a turn, and the boards' own time limits (10 and 20 s) do not hold the file open.
Object.assign(PLANS[HOST], { ratePerSec: 10_000, shares: { lists: 10_000, grading: 10_000, live: 10_000, trades: 10_000, other: 10_000 } });
const timer = globalThis.setTimeout;
globalThis.setTimeout = ((f: () => void, ms?: number, ...rest: unknown[]) => { const t = timer(f, ms, ...rest); if ((ms ?? 0) >= 9000) (t as unknown as { unref(): void }).unref(); return t; }) as unknown as typeof setTimeout;

/** The player-props board needs a season of NFL games; this stands for it: the same limits, one list a stat through the same reader. */
const props: AnswerSpec<{ readAt: string }> = { name: "props", refreshMs: 10 * MIN, priced: true, compute: async () => { for (const s of ["A", "B", "C", "D"]) await O.kalshi(`/markets?limit=1000&series_ticker=${s}&status=open`); return { readAt: iso(Date.now()) }; } };
const BOARDS = [weatherAnswer, O.economyAnswer, O.politicsAnswer, props, kalshiExchangeAnswer] as unknown as Array<AnswerSpec<unknown>>;

type Asked = { who: string; path: string };
const market = (ticker: string) => ({ ticker, event_ticker: "E", status: "active", title: "Qzx", yes_sub_title: ticker, yes_bid_dollars: "0.40", yes_ask_dollars: "0.44", volume_24h_fp: "5", close_time: iso(Date.now() + 48 * HOUR), strike_type: "greater", floor_strike: 50 });
/** Runs `run` against the made-up exchange. */
async function withExchange(run: (asked: Asked[], say: (status: number) => void) => Promise<void>): Promise<Asked[]> {
  const real = globalThis.fetch, asked: Asked[] = [];
  let status = 200;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (/polymarket/.test(url.hostname)) return Response.json([]);
    if (url.hostname !== HOST) return new Response("{}", { status: 404 });
    guard.forgetTurns(); // the same question within 15 s of real time is a new one on the made-up clock
    asked.push({ who, path: pathShape(url.href) });
    if (status !== 200) return new Response("{}", { status });
    const q = url.searchParams, names = q.get("tickers")?.split(","), series = q.get("series_ticker"), page = Number(q.get("cursor") ?? 0);
    if (names) return Response.json({ markets: names.map(market) });
    if (url.pathname.endsWith("/events") && series) return Response.json({ events: [{ event_ticker: `${series}-27JAN15`, series_ticker: series, title: "Qzx", markets: [market(`${series}-27JAN15-A`), market(`${series}-27JAN15-B`)] }] });
    if (url.pathname.endsWith("/events")) return Response.json({ cursor: String(page + 1), events: [{ event_ticker: `POL${page}`, title: "Qzx", category: "Politics", mutually_exclusive: true, markets: [market(`POL${page}-A`), market(`POL${page}-B`)] }] });
    if (url.pathname.includes("/markets")) return Response.json({ markets: [market(`${q.get("event_ticker")}-A`), market(`${q.get("event_ticker")}-B`)] });
    return Response.json({ exchange_active: true, trading_active: true, schedule: {}, announcements: [] });
  }) as typeof fetch;
  setCallerSource(() => who);
  try { await run(asked, (s) => (status = s)); } finally { globalThis.fetch = real; setCallerSource(null); }
  return asked;
}
let who = "", sql: Sql;
const PAGE = callerOf("https://site.invalid/_serverFn/efbb9c3a635e00"), CHECK = callerName(PAGE, `a=b; ${OWN_CHECK_COOKIE}=1`), LANE = "jobs:lane=bets";
const T0 = Date.UTC(2026, 11, 31, 6, 0);
async function fresh(on: boolean): Promise<void> {
  sql = await migratedDb();
  (globalThis as Record<string, unknown>).__testSql__ = sql;
  S.resetStoredAnswers();
  guard.forgetRefusals();
  guard.forgetTurns();
  if (on) await setOwnChecks(sql, true);
}
type Got = { state: string; at: number | null; data: unknown };
/** One page load: every board is read, as the desk does, and what was put off until after the answer is done. */
async function load(as: string, at: number, build = "b1", boards = BOARDS): Promise<Got[]> {
  who = as;
  const later: Promise<unknown>[] = [], out: Got[] = [];
  for (const spec of boards) out.push(await S.storedAnswerWithState(spec, { sql, build, clock: () => at, defer: (p) => void later.push(p) }));
  await Promise.all(later);
  return out;
}
async function lane(at: number, boards = BOARDS) {
  who = LANE;
  for (const spec of boards) await S.warmAnswer(spec, { sql, build: "b1", clock: () => at, earlyMs: 2 * MIN });
}
const tally = (asked: Asked[], as: string) => { const out: Record<string, number> = {}; for (const a of asked) if (a.who === as) out[a.path] = (out[a.path] ?? 0) + 1; return out; };
const total = (asked: Asked[], as?: string) => asked.filter((a) => !as || a.who === as).length;

/** Without the weather board, whose forecast readers keep their own pace. */
const QUICK = BOARDS.filter((b) => b.name !== "weather");
/** The lane at minute 3, our check from minute 5 to 25 with a load every two minutes, a visitor at minutes 9 and 26. */
async function halfHour(on: boolean) {
  await fresh(on);
  const visitor: Got[][] = [], check: Got[][] = [];
  const asked = await withExchange(async () => {
    await lane(T0 + 3 * MIN);
    for (let m = 5; m <= 25; m += 2) {
      check.push(await load(CHECK, T0 + m * MIN));
      if (m === 9) visitor.push(await load(PAGE, T0 + 9 * MIN + 1));
    }
    visitor.push(await load(PAGE, T0 + 26 * MIN));
    await lane(T0 + 33 * MIN);
  });
  return { asked, visitor, check };
}

test("an ordinary half hour: our own check asks Kalshi nothing, no route is asked more in all, and every list is as full as before", async () => {
  const before = await halfHour(false), after = await halfHour(true);
  assert.ok(total(before.asked, CHECK) >= 20, `the check asked ${total(before.asked, CHECK)} times before`);
  assert.equal(before.asked.filter((a) => a.who === CHECK && a.path === "/events?cursor&status").length % 5, 0, "the politics walk is six requests, five of them with a place in the list");
  assert.equal(total(after.asked, CHECK), 0);
  assert.ok(total(after.asked) < total(before.asked), `${total(before.asked)} before, ${total(after.asked)} after`);
  // A visitor or the lane may now make the read that our check happened to make for them: never more than the whole half hour had, by route.
  const routes = new Set([...before.asked, ...after.asked].map((a) => a.path));
  for (const path of routes) assert.ok(after.asked.filter((a) => a.path === path).length <= before.asked.filter((a) => a.path === path).length, path);
  after.check.flat().forEach((g, i) => {
    const b = before.check.flat()[i];
    assert.equal(JSON.stringify(g.data).length > 2, JSON.stringify(b.data).length > 2);
    assert.ok([T0 + 3 * MIN, T0 + 9 * MIN + 1].includes(g.at!), "the copy keeps the time the lane or a visitor read it, not the time it was shown");
  });
});

test("a visitor's load is the same with the switch on or off: same answers, same requests, no older price", async () => {
  const seen: unknown[] = [];
  for (const on of [false, true]) {
    await fresh(on);
    const asked = await withExchange(async () => {
      await lane(T0);
      for (const m of [2, 7, 12, 40]) for (const [i, g] of (await load(PAGE, T0 + m * MIN)).entries()) {
        seen.push([on, m, i, g.state, g.at]);
        if (BOARDS[i].priced) assert.ok(T0 + m * MIN - g.at! < BOARDS[i].refreshMs, `${BOARDS[i].name} at minute ${m}`);
      }
    });
    seen.push([on, "requests", tally(asked, PAGE)]);
  }
  const half = seen.length / 2, strip = (x: unknown[]) => x.map((r) => (r as unknown[]).slice(1));
  assert.deepEqual(strip(seen.slice(half)), strip(seen.slice(0, half)));
});

test("after a refusal nobody asks until the pause is over, switch on or off, and our check still gets the whole lists", async () => {
  for (const on of [false, true]) {
    await fresh(on);
    let refusedAt = 0;
    const asked = await withExchange(async (all, say) => {
      await lane(T0, QUICK);
      say(429);
      await load(PAGE, T0 + 6 * MIN, "b1", [O.politicsAnswer as unknown as AnswerSpec<unknown>]);
      refusedAt = all.length;
      say(200);
      for (const m of [7, 8, 9]) for (const g of await load(CHECK, T0 + m * MIN, "b1", QUICK)) if (on) assert.equal(g.at, T0);
      await load(PAGE, T0 + 9 * MIN, "b1", QUICK);
    });
    assert.equal(asked.length, refusedAt, "one request met the refusal and none followed it");
    assert.ok(guard.refusedSince(HOST) != null);
    assert.equal(guard.pausesNow()[HOST].until - guard.pausesNow()[HOST].at, guard.COOL_MS);
  }
});

test("a new build is tried once by our check; an old, partial or missing copy is read as a visitor's load reads it", async () => {
  await fresh(true);
  await withExchange(async (asked) => {
    await lane(T0, QUICK);
    await load(CHECK, T0 + 5 * MIN, "b2", QUICK);
    const once = total(asked, CHECK);
    assert.ok(once > 0, "a copy of the earlier build is read again");
    await load(CHECK, T0 + 7 * MIN, "b2", QUICK);
    await load(CHECK, T0 + 20 * MIN, "b2", QUICK);
    assert.equal(total(asked, CHECK), once, "and only once");
  });
  const spec = { name: "politics", refreshMs: 10 * MIN };
  assert.equal(goodForCheck(spec, { refreshMs: 10 * MIN }, OWN_CHECK_MAX_MS - 1, false), true);
  assert.equal(goodForCheck(spec, { refreshMs: 10 * MIN }, OWN_CHECK_MAX_MS, false), false, "45 minutes is the limit");
  assert.equal(goodForCheck(spec, { refreshMs: MIN }, 2 * MIN, false), false, "a copy with a part missing");
  assert.equal(goodForCheck(spec, {}, 2 * MIN, false), false);
  assert.equal(goodForCheck(spec, { refreshMs: 10 * MIN }, 2 * MIN, true), false, "another build");
  assert.equal(goodForCheck({ ...spec, name: "bet-picks-kalshi" }, { refreshMs: 10 * MIN }, 2 * MIN, false), false, "boards with BUYs are left alone");
  assert.deepEqual([...OWN_CHECK_BOARDS].sort(), BOARDS.map((b) => b.name).sort());
});

test("the mark: only our cookie, only on a page load", async () => {
  assert.equal(CHECK, `${PAGE} check`);
  assert.equal(callerName("jobs:lane=bets", `${OWN_CHECK_COOKIE}=1`), "jobs:lane=bets");
  for (const c of [null, "", `${OWN_CHECK_COOKIE}=0`, `x${OWN_CHECK_COOKIE}=1`, `y=${OWN_CHECK_COOKIE}=1`]) assert.equal(isOwnCheck(c), false, String(c));
  assert.deepEqual(["page", PAGE, CHECK, "page check", "tick", "unknown", ""].map(askerOf), ["visitor", "visitor", "check", "check", "job", "not known", "not known"]);
  setCallerSource(() => CHECK);
  assert.equal(fromOwnCheck(), true);
  setCallerSource(() => PAGE);
  assert.equal(fromOwnCheck(), false);
  setCallerSource(null);
  assert.equal(fromOwnCheck(), false);
});

test("the counts: by day and by who asked, refusals from the log; reading them asks nobody and writes nothing", async () => {
  await fresh(false);
  const now = T0 + 10 * HOUR, hour = (h: number) => iso(now - h * HOUR);
  await sql.query("insert into api_tally_callers (hour, host, caller, requests, refusals) values ($1,$3,'page fn aa check',5,0), ($1,$3,'page fn aa',7,1), ($1,$3,'jobs:lane=bets',100,0), ($2,$3,'page fn aa',9,0), ($1,'other.invalid','page fn aa',50,0)", [hour(1), hour(30), HOST]);
  await sql.query("insert into kv (key, value, at) values ('exchange-refusal-log', $1::jsonb, now())", [JSON.stringify([{ at: hour(1), host: HOST, path: "/x", route: "page fn aa check" }, { at: hour(2), host: HOST, path: "/x", route: "page fn aa" }, { at: hour(500), host: HOST, path: "/x", route: "tick" }])]);
  const before = JSON.stringify(await sql.query("select key, value from kv order by key"));
  const w = await whoAsks(sql, now);
  assert.equal(w.switch.on, false);
  assert.equal(w.checksToldApartSince, hour(1));
  assert.deepEqual(w.days.map((d) => [d.whole, d.check, d.visitor, d.job]), [
    [false, { requests: 5, refusals: 1 }, { requests: 7, refusals: 1 }, { requests: 100, refusals: 0 }],
    [true, { requests: 0, refusals: 0 }, { requests: 9, refusals: 0 }, { requests: 0, refusals: 0 }],
  ]);
  assert.deepEqual(w.network.hosts[0].callersDay[0], { caller: "jobs:lane=bets", requests: 100, refusals: 0 });
  assert.equal(JSON.stringify(await sql.query("select key, value from kv order by key")), before);
  assert.equal(await ownChecksOn(sql), false);
  assert.equal((await setOwnChecks(sql, true)).on, true);
  assert.equal(await ownChecksOn(sql), true);
  assert.equal((await setOwnChecks(sql, false)).on, false);
  assert.equal(await ownChecksOn(sql), false);
});
