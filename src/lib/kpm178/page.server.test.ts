// kpm178: the same hours played twice, switch off and on: visitors, the half-hourly run, refusals by Kalshi and a time without Polymarket.
// The record must get the same answers, no half hour may ask Kalshi more, and no page may show an older price. In-memory Postgres, made-up
// exchanges and a made-up clock: no real request, and nothing hangs on the hour or on how fast the machine is.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import type { Politics } from "../odds.functions.ts";
import type { Sql } from "../db.ts";

aliasImports({ "@/lib/db": DB_STUB });
const S = await import("../stored-answer.server.ts"), O = await import("../odds.functions.ts"), P = await import("./page.server.ts"), guard = await import("../bets-guard.ts"), { PLANS } = await import("../exchange-pacer.ts");
const HOST = "api.elections.kalshi.com", MIN = 60_000, HALF = 30 * MIN, T0 = Date.UTC(2027, 0, 5, 6, 0), iso = (t: number) => new Date(t).toISOString();

// The pace has its own tests: here nothing waits for a turn, and the board's own time limits (10 and 20 s) do not hold the file open.
Object.assign(PLANS[HOST], { ratePerSec: 10_000, shares: { lists: 10_000, grading: 10_000, live: 10_000, trades: 10_000, other: 10_000 } });
const timer = globalThis.setTimeout;
globalThis.setTimeout = ((f: () => void, ms?: number, ...rest: unknown[]) => { const t = timer(f, ms, ...rest); if ((ms ?? 0) >= 9000) (t as unknown as { unref(): void }).unref(); return t; }) as unknown as typeof setTimeout;
const realFetch = globalThis.fetch;
afterEach(() => { mock.timers.reset(); globalThis.fetch = realFetch; });

/** Made-up numbers that are the same each time. */
const noise = (...xs: number[]) => { let h = 2166136261; for (const x of xs) h = Math.imul(h ^ (x | 0), 16777619); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const PAIR = 17, NAMES = ["Alma Adams", "Bruno Brown", "Carla Green", "Dario Gray"];
/** Thirty politics questions of four contracts; the price tells the minute it was asked, and which twelve are busiest changes every half hour. */
const market = (q: number, k: number, now: number) => ({
  ticker: `POL${q}-${k}`, status: "active", title: "Qzx", yes_sub_title: NAMES[k], close_time: iso(T0 + 20 * 24 * 60 * MIN), rules_primary: "Qzx.",
  yes_bid_dollars: (0.2 + 0.1 * k + ((now / MIN) % 50) / 1000).toFixed(3), yes_ask_dollars: (0.22 + 0.1 * k + ((now / MIN) % 50) / 1000).toFixed(3), volume_24h_fp: String(Math.round(1000 * noise(q, Math.floor(now / HALF)) + (q < 6 ? 5000 : 0))),
});
const listed = (q: number, now: number) => ({ event_ticker: `POL${q}`, title: q === PAIR ? "Zebra lemon council winner" : `Qzx ${q}`, category: "Politics", mutually_exclusive: true, markets: [0, 1, 2, 3].map((k) => market(q, k, now)) });
type Ask = { at: number; path: "walk" | "names"; status: number };
type World = { kalshi?: (now: number, nth: number) => number; poly?: (now: number) => boolean; gone?: ReadonlySet<string> };
function exchanges(world: World): Ask[] {
  const asked: Ask[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input)), now = Date.now();
    if (url.hostname === "gamma-api.polymarket.com" && url.searchParams.get("tag_slug") === "politics") {
      if (world.poly && !world.poly(now)) return new Response("{}", { status: 500 });
      return Response.json([{ slug: "zebra", title: "Zebra lemon council winner", volume24hr: 9, markets: NAMES.map((n, k) => ({ groupItemTitle: n, bestBid: 0.2 + 0.1 * k, bestAsk: 0.22 + 0.1 * k })) }]);
    }
    if (url.hostname !== HOST) return new Response("{}", { status: 404 });
    guard.forgetTurns(); // the same question within 15 s of real time is a new one on the made-up clock
    const names = url.searchParams.get("tickers")?.split(","), page = Number(url.searchParams.get("cursor") ?? 0), status = world.kalshi?.(now, asked.length) ?? 200;
    asked.push({ at: now, path: names ? "names" : "walk", status });
    if (status !== 200) return new Response("{}", { status });
    if (names) return Response.json({ markets: names.filter((n) => !world.gone?.has(n)).map((n) => { const [q = "", k = ""] = n.slice(3).split("-"); return market(Number(q), Number(k), now); }) });
    return Response.json({ cursor: String(page + 1), events: [0, 1, 2, 3, 4].map((i) => listed(page * 5 + i, now)) });
  }) as typeof fetch;
  return asked;
}

let sql: Sql;
const db = migratedDb();
async function fresh(on: boolean): Promise<void> {
  mock.timers.reset();
  sql = await db;
  await sql.query("delete from kv");
  (globalThis as Record<string, unknown>).__testSql__ = sql;
  S.resetStoredAnswers();
  guard.forgetRefusals();
  guard.forgetTurns();
  mock.timers.enable({ apis: ["Date"], now: T0 - HALF });
  await P.setByName(sql, on);
}
const later: Promise<unknown>[] = [], deps = () => ({ sql, build: "b1", defer: (p: Promise<unknown>) => void later.push(p) });
async function at<T>(t: number, run: () => Promise<T>): Promise<T> {
  mock.timers.setTime(t);
  const out = await run();
  await Promise.all(later.splice(0));
  return out;
}
const page = (t: number) => at(t, () => O.politicsForPage(deps()));
const warm = (t: number) => at(t, () => S.warmAnswer(O.politicsAnswer, { ...deps(), earlyMs: 2 * MIN }));
const record = (t: number) => at(t, () => O.politicsForRecord(deps()));
const shown = (p: Politics) => p.kalshi.map((f) => f.id);

/** `hours` played from T0: in each half hour the run warms the answer and the record reads it some minutes later; visitors come when they come. */
async function play(on: boolean, seed: number, halves: number, world: World) {
  await fresh(on);
  const asked = exchanges(world), records: Politics[] = [], pages: Array<{ t: number; got: Politics }> = [];
  type Step = { t: number; as: "warm" | "record" | "page" };
  const steps: Step[] = [];
  for (let h = 0; h < halves; h += 1) {
    const start = T0 + h * HALF, run = Math.floor(noise(seed, h, 1) * 5 * 60) * 1000;
    if (noise(seed, h, 2) > 0.1) steps.push({ t: start + run, as: "warm" }, { t: start + run + Math.floor((1 + noise(seed, h, 3) * 6) * 60) * 1000, as: "record" });
    for (let i = 0; i < 9; i += 1) steps.push({ t: start + Math.floor(noise(seed, h, 10 + i) * 1800) * 1000 + 500, as: "page" });
  }
  for (const s of steps.sort((a, b) => a.t - b.t)) {
    if (s.as === "warm") await warm(s.t);
    else if (s.as === "record") records.push(await record(s.t));
    else pages.push({ t: s.t, got: await page(s.t) });
  }
  return { asked, records, pages, status: await P.byNameStatus(sql) };
}
const byHalf = (asked: readonly Ask[]) => asked.reduce<Record<number, number>>((a, x) => { const h = Math.floor((x.at - T0) / HALF); return { ...a, [h]: (a[h] ?? 0) + 1 }; }, {});

/** Off against on, for one made-up morning. Gives the totals. */
async function compare(seed: number, halves: number, world: World) {
  const off = await play(false, seed, halves, world), on = await play(true, seed, halves, world);
  assert.equal(JSON.stringify(on.records), JSON.stringify(off.records), "the record gets the same questions, prices and times, letter for letter");
  const a = byHalf(off.asked), b = byHalf(on.asked);
  for (let h = 0; h < halves; h += 1) assert.ok((b[h] ?? 0) <= (a[h] ?? 0), `half hour ${h}: ${a[h] ?? 0} before, ${b[h] ?? 0} after`);
  on.pages.forEach((p, i) => {
    const was = off.pages[i]!;
    assert.equal(p.t, was.t);
    // An answer that lacks Polymarket may keep Kalshi's part for up to five minutes, and is itself given out for one more.
    const alone = p.got.failed?.length === 1 && p.got.failed[0] === "Polymarket";
    if (alone) assert.ok(p.t - Date.parse(p.got.readAt!) < 6 * MIN + 1000, "Kalshi's part stands in for a short time only");
    else assert.ok(Date.parse(p.got.readAt!) >= Date.parse(was.got.readAt!), `at ${iso(p.t)} no older than before`);
    assert.ok(p.got.kalshi.length >= was.got.kalshi.length, "no list is emptier");
    assert.equal(p.got.matches.length >= was.got.matches.length, true, "no pair is lost");
  });
  assert.equal(off.asked.some((x) => x.path === "names"), false, "switched off, nothing is asked by name");
  assert.deepEqual(off.status.pageReadsByDay, {});
  assert.equal(off.status.stored.length, 0, "switched off, nothing is kept");
  return { off: off.asked.length, on: on.asked.length, names: on.asked.filter((x) => x.path === "names").length, did: on.status.pageReadsByDay };
}

test("ordinary mornings: the record is the same, no half hour asks more, and in all fewer requests are sent", async () => {
  let off = 0, on = 0, names = 0;
  for (const seed of [1, 2]) { const r = await compare(seed, 5, {}); off += r.off; on += r.on; names += r.names; }
  assert.ok(names > 0 && on < off, `${off} before, ${on} after, ${names} of them by name`);
});

test("a page load at the edge of the quiet minutes, then the next run: the record and both half hours are as before", async () => {
  // Polymarket is away for the second round, so that answers of one minute's life are met too.
  for (const poly of [true, false]) for (const m of [17.9, 19.9, 20.1, 25, 28.9, 29.1, 29.8]) {
    const run = async (on: boolean) => {
      await fresh(on);
      const asked = exchanges({ poly: () => poly });
      await warm(T0 + MIN);
      await record(T0 + 3 * MIN);
      await page(T0 + (m - 0.7) * MIN);
      await page(T0 + m * MIN);
      // The warm-up can fail to come about; the record then takes any stored answer that is still young enough.
      const next = await record(T0 + 30 * MIN + 10_000);
      return { next: JSON.stringify(next), asked: byHalf(asked) };
    };
    const off = await run(false), on = await run(true);
    assert.equal(on.next, off.next, `a load at minute ${m}`);
    for (const h of [0, 1]) assert.ok((on.asked[h] ?? 0) <= (off.asked[h] ?? 0), `a load at minute ${m}, half hour ${h}`);
  }
});

test("with refusals: the same, and nobody asks during a pause", async () => {
  // Kalshi refuses whatever comes in the first minutes of some half hours, then in the middle of others.
  const refuses = (now: number) => { const into = (now - T0) % HALF, h = Math.floor((now - T0) / HALF); return (h % 3 === 1 && into > 9 * MIN && into < 12 * MIN) || (h % 3 === 2 && into < 2 * MIN) ? 429 : 200; };
  for (const seed of [3, 4]) await compare(seed, 5, { kalshi: refuses });
});

test("while Polymarket does not answer: the same, and Kalshi is asked far less", async () => {
  const poly = (now: number) => now < T0 + 20 * MIN || now > T0 + 100 * MIN;
  const r = await compare(5, 5, { poly });
  assert.ok(r.on < r.off, `${r.off} before, ${r.on} after`);
  assert.ok(Object.values(r.did).some((d) => (d.stoodIn ?? 0) > 0), "Kalshi's part stood in");
});

test("a request by name that is refused ends that read: no walk after it, and the rest of the list stays away until the pause is over", async () => {
  await fresh(true);
  let refuse = false;
  const asked = exchanges({ kalshi: () => (refuse ? 429 : 200) });
  await warm(T0 + MIN);
  await record(T0 + 4 * MIN);
  const before = asked.length;
  refuse = true;
  const kept = await page(T0 + 7 * MIN), gone = await page(T0 + 8 * MIN + 1);
  assert.equal(kept.kalshi.length, 12, "the visitor who met the refusal still got the stored answer");
  assert.deepEqual(gone.failed, ["Kalshi"]);
  assert.deepEqual(asked.slice(before).map((a) => [a.path, a.status]), [["names", 429]]);
  assert.equal(Object.values((await P.byNameStatus(sql)).pageReadsByDay)[0]?.byNameFailed! >= 1, true);
  // kpm182: one failure is Kalshi's no; every page load after it, a minute apart, is our own pause and sent nothing.
  await page(T0 + 9 * MIN + 2);
  const day = Object.values((await P.byNameStatus(sql)).pageReadsByDay)[0];
  assert.equal(day?.failedWhy?.["Kalshi refused"], 1);
  assert.equal(day?.failedWhy?.["our own pause, nothing sent"], day!.byNameFailed! - 1);
  assert.ok(day!.byNameFailed! >= 2);
  assert.equal(asked.length, before + 1);
});

test("a read by name shows the last walk's questions at the prices of that moment, the pair of both exchanges too", async () => {
  await fresh(true);
  const asked = exchanges({});
  await warm(T0 + MIN);
  const walked = await record(T0 + 4 * MIN), n = asked.length;
  await page(T0 + 12 * MIN); // older than ten minutes: read at once
  const now = await page(T0 + 12 * MIN + 1);
  assert.equal(asked.slice(n).every((a) => a.path === "names"), true);
  assert.equal(asked.length - n, 1, "about fifty contracts fit in one request");
  assert.deepEqual(shown(now).sort(), shown(walked).sort());
  assert.equal(now.readAt, iso(T0 + 12 * MIN));
  const mid = (0.2 + 0.22 + 0.2 + (2 * ((T0 / MIN + 12) % 50)) / 1000) / 2 + 0.2;
  for (const f of [...now.kalshi, ...now.matches.map((m) => m.kalshi)]) assert.ok(Math.abs(f.outcomes[0]!.p - mid) < 0.002, `${f.id} ${f.outcomes[0]!.p} against ${mid}`);
  assert.deepEqual(now.matches.map((m) => m.kalshi.id), [`POL${PAIR}`]);
  assert.equal(now.matches[0]!.kalshi.storedAt, undefined);
  const [own] = (await sql.query("select value from kv where key = 'page:politics'")) as Array<{ value: { data: Politics } | string }>;
  const kept = typeof own!.value === "string" ? (JSON.parse(own!.value) as { data: Politics }) : own!.value;
  assert.equal(kept.data.readAt, walked.readAt, "the answer the record reads is still the walk's");
});

test("a contract that does not come back: its question is left out and the next read walks the list again", async () => {
  await fresh(true);
  const gone = new Set<string>(), asked = exchanges({ gone });
  await warm(T0 + MIN);
  await record(T0 + 2 * MIN);
  gone.add("POL1-2");
  await page(T0 + 11 * MIN + 1);
  const now = await page(T0 + 11 * MIN + 2);
  assert.equal(shown(now).includes("POL1"), false);
  assert.ok(now.kalshi.length >= 11, "the question of the pair may take the free place");
  const n = asked.length;
  await page(T0 + 17 * MIN);
  assert.deepEqual(asked.slice(n).map((a) => a.path), Array(6).fill("walk"));
});

test("switching off takes away what was kept; the counts stay, with an end of nine days", async () => {
  await fresh(true);
  exchanges({});
  await warm(T0 + MIN);
  await record(T0 + 2 * MIN);
  for (let d = 0; d < 11; d += 1) await page(T0 + d * 24 * 60 * MIN + 15 * MIN);
  const s = await P.byNameStatus(sql);
  assert.equal(s.switch.on, true);
  assert.equal(Object.keys(s.pageReadsByDay).length, 9);
  assert.ok(s.lastWalk && s.lastWalk.pages === 6 && s.lastWalk.questions >= 12);
  assert.ok(s.stored.find((r) => r.key === P.WALK_KEY)!.letters < 20_000);
  await P.setByName(sql, false);
  assert.deepEqual((await P.byNameStatus(sql)).stored.map((r) => r.key), [P.COUNT_KEY]);
});
