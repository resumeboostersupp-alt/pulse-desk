// weak46: a server that has just started finds the coins' and futures' stored prices whatever the minute. Fake database,
// fake edge, injected clocks; no request leaves the machine.
import test from "node:test";
import assert from "node:assert/strict";
import { fileOf } from "../../../scripts/day-bases-file.mjs";
import { aliasImports, DB_STUB } from "../test-pglite.ts";
import { keepIntoWindow, RELEASE_COPY_PATH } from "./stored-prices.ts";
import { tickWindowOpen } from "../tick-window.ts";

aliasImports({ "@/lib/db": DB_STUB });
const coins = await import("../e2e3/coin-day-base.server.ts");
const futures = await import("../futures-session-prev.server.ts");
const { Route } = await import("../../routes/api/quotes.ts");

const MIN = 60_000, H = 60 * MIN;
const INSIDE = Date.parse("2026-12-28T19:31:00Z"), OUTSIDE = Date.parse("2026-12-28T19:18:00Z");
const ORIGIN = "https://site.example";
const dayBack = (now: number) => ({ "XMR-USD": [[now - 24 * H, 300]] });
const prevs = { "GC=F": { session: "2026-12-28", prev: 4000, at: OUTSIDE - H } };
const reset = () => { coins.resetCoinSamplesForTests(); futures.resetSessionPrevsForTests(); };
type Answer = () => Response | Promise<Response>;
/** The site's own address: the edge's answer, and the release's file. */
function site(edge: Answer, file: Answer) {
  const asked: string[] = [];
  const f = (async (u: string | URL | Request, init?: RequestInit) => {
    const path = String(u).slice(ORIGIN.length);
    asked.push(path);
    assert.equal(init?.redirect, "manual");
    return path === RELEASE_COPY_PATH ? file() : edge();
  }) as typeof fetch;
  return { f, asked };
}
const none = () => new Response(null, { status: 204 });
const kv = (rows: unknown, seen: { reads: number } = { reads: 0 }, ms = 0) => async () => (async (q: TemplateStringsArray) => {
  if (!q.join("?").includes("select value")) return [];
  seen.reads++;
  await new Promise((r) => setTimeout(r, ms));
  return [{ value: { rows } }];
}) as never;

test("between windows on a new release: the edge holds nothing and the release's own file answers for both", async () => {
  reset();
  const s = site(none, () => Response.json({ v: 1, at: OUTSIDE - 5 * MIN, coins: dayBack(OUTSIDE), futures: prevs }));
  await coins.readEdgeSamples(ORIGIN, OUTSIDE, s.f);
  await futures.readEdgeSessionPrevs(ORIGIN, OUTSIDE, s.f);
  assert.equal(coins.heldCoinSamples()["XMR-USD"]?.length, 1);
  assert.equal(futures.heldSessionPrevs()["GC=F"]?.prev, 4000);
  assert.equal(s.asked.filter((p) => p === RELEASE_COPY_PATH).length, 1, "the file is asked for once a server");
  reset();
});

test("the edge's copy comes first; a missing file is asked for once, a failed ask again; a sign-in redirect is not followed", async () => {
  reset();
  const hit = site(() => Response.json({ rows: dayBack(OUTSIDE) }), () => { throw new Error("not asked"); });
  await coins.readEdgeSamples(ORIGIN, OUTSIDE, hit.f);
  assert.deepEqual([hit.asked.length, coins.heldCoinSamples()["XMR-USD"]?.length], [1, 1]);
  reset();
  const gone = site(none, () => new Response("", { status: 404 }));
  for (const i of [0, 1, 2]) await coins.readEdgeSamples(ORIGIN, OUTSIDE + i * MIN, gone.f);
  assert.equal(gone.asked.filter((p) => p === RELEASE_COPY_PATH).length, 1);
  reset();
  const down = site(() => { throw new Error("timed out"); }, () => { throw new Error("timed out"); });
  for (const i of [0, 1]) await coins.readEdgeSamples(ORIGIN, OUTSIDE + i * MIN, down.f);
  assert.equal(down.asked.filter((p) => p === RELEASE_COPY_PATH).length, 2);
  reset();
  const signIn = site(() => new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } }), () => { throw new Error("not asked"); });
  await coins.readEdgeSamples(ORIGIN, OUTSIDE, signIn.f);
  assert.deepEqual([signIn.asked.length, Object.keys(coins.heldCoinSamples()).length], [1, 0]);
  reset();
});

test("two asks in one moment inside the window: both wait for the one read (one of them was told nothing is held)", async () => {
  reset();
  const seen = { reads: 0 }, sqlOf = kv(dayBack(INSIDE), seen, 20);
  const both = await Promise.all([coins.coinEdgeAnswer(INSIDE, { sqlOf }), coins.coinEdgeAnswer(INSIDE + 5, { sqlOf })]);
  assert.deepEqual([both.every((a) => a != null), seen.reads], [true, 1]);
  const f = { reads: 0 }, fSql = kv(prevs, f, 20);
  const two = await Promise.all([futures.futuresEdgeAnswer(INSIDE, { sqlOf: fSql }), futures.futuresEdgeAnswer(INSIDE + 5, { sqlOf: fSql })]);
  assert.deepEqual([two.every((a) => a != null), f.reads], [true, 1]);
  reset();
});

test("nothing held is null, a store that does not answer is an error", async () => {
  reset();
  const down = async () => { throw new Error("down"); };
  assert.equal(await coins.coinEdgeAnswer(OUTSIDE, { sqlOf: down }), null);
  assert.equal(await futures.futuresEdgeAnswer(OUTSIDE, { sqlOf: down }), null);
  await assert.rejects(coins.coinEdgeAnswer(INSIDE, { sqlOf: down }));
  await assert.rejects(futures.futuresEdgeAnswer(INSIDE, { sqlOf: down }));
  reset();
});

test("the address: 204 and never kept when nothing is held, 503 when the store fails, else kept until a window opens", async (t) => {
  const was = process.env.REALTIME_FAST_LANE;
  process.env.REALTIME_FAST_LANE = "on";
  t.after(() => { reset(); t.mock.timers.reset(); if (was == null) delete process.env.REALTIME_FAST_LANE; else process.env.REALTIME_FAST_LANE = was; });
  const get = (Route.options as unknown as { server: { handlers: { GET: (c: { request: Request }) => Promise<Response> } } }).server.handlers.GET;
  const ask = (q: string) => get({ request: new Request(`${ORIGIN}/api/quotes?${q}=1`) });
  t.mock.timers.enable({ apis: ["Date"], now: OUTSIDE });
  for (const q of ["coinbases", "futurebases"]) {
    reset();
    const r = await ask(q);
    assert.deepEqual([r.status, r.headers.get("cache-control")], [204, "no-store"], q);
  }
  t.mock.timers.setTime(INSIDE);
  for (const [q, rows] of [["coinbases", dayBack(INSIDE)], ["futurebases", prevs]] as const) {
    reset();
    (globalThis as Record<string, unknown>).__testSql__ = await kv(rows)();
    const ok = await ask(q);
    assert.equal(ok.status, 200, q);
    assert.match(ok.headers.get("cdn-cache-control") ?? "", /s-maxage=\d{4,5}\b/);
    reset();
    (globalThis as Record<string, unknown>).__testSql__ = async () => { throw new Error("down"); };
    assert.equal((await ask(q)).status, 503, q);
  }
});

test("a kept copy always runs out while the database's window is open, never later than asked by over half a minute", () => {
  for (let m = 0; m < 60; m++) for (const keep of [futures.FUTURES_EDGE_KEEP_S, coins.COIN_EDGE_KEEP_S]) {
    const now = Date.parse("2026-12-28T19:00:00Z") + m * MIN + 17_000, s = keepIntoWindow(now, keep), end = now + s * 1000;
    assert.ok(tickWindowOpen(new Date(end)) && new Date(end).getUTCMinutes() % 30 < 1, `${m}: ${new Date(end).toISOString()}`);
    assert.ok(s <= keep + 30 && s > keep - 1800, `${m}: ${s}`);
  }
});

test("one sample every half hour whoever visits: Kraken is asked only when no server has sampled this half hour", async () => {
  reset();
  const store: { rows: Record<string, Array<[number, number]>> } = { rows: { "XMR-USD": [[INSIDE - H, 300]], "KAS-USD": [[INSIDE - H, 0.1]] } };
  const sqlOf = async () => (async (q: TemplateStringsArray, ...v: unknown[]) => {
    if (q.join("?").includes("select value")) return [{ value: store }];
    store.rows = JSON.parse(String(v[1])).rows;
    return [];
  }) as never;
  let asked = 0;
  const read = async () => (asked++, new Map([["XMR-USD", { price: 310 }], ["KAS-USD", { price: 0.11 }]]));
  assert.equal(await coins.keepCoinSamples(OUTSIDE, read, { sqlOf }), false, "never outside the window");
  assert.equal(await coins.keepCoinSamples(INSIDE, read, { sqlOf }), true);
  assert.deepEqual(store.rows["XMR-USD"].map(([, p]) => p), [300, 310]);
  coins.resetCoinSamplesForTests();
  assert.equal(await coins.keepCoinSamples(INSIDE + 2 * MIN, read, { sqlOf }), false, "another server, the same half hour");
  assert.equal(asked, 1);
  coins.resetCoinSamplesForTests();
  assert.equal(await coins.keepCoinSamples(INSIDE + 30 * MIN, async () => { throw new Error("refused"); }, { sqlOf }), false);
  assert.equal(await coins.keepCoinSamples(INSIDE + 31 * MIN, read, { sqlOf: async () => { throw new Error("down"); } }), false);
  assert.equal(asked, 1, "a store that cannot be read is not a missing sample");
  // A day of nudges with nobody on the board leaves every moment of the next day a price from a day before.
  coins.resetCoinSamplesForTests();
  store.rows = {};
  for (let i = 0; i < 48; i++) { coins.resetCoinSamplesForTests(); await coins.keepCoinSamples(INSIDE + i * 30 * MIN, read, { sqlOf }); }
  const { coversDay } = await import("../e2e3/coin-day-base.ts");
  for (let m = 0; m < 60; m += 5) assert.ok(coversDay(store.rows, INSIDE + 24 * H + m * MIN), String(m));
  reset();
});

test("the release's file: the two stored rows as they are, nothing when neither holds a figure", () => {
  const rows = [{ key: "coin-day-samples:v1", value: { at: 1, rows: dayBack(INSIDE) } }, { key: "futures-session-prev:v1", value: JSON.stringify({ at: 1, rows: prevs }) }];
  assert.deepEqual(fileOf(rows, 5), { v: 1, at: 5, coins: dayBack(INSIDE), futures: prevs });
  assert.equal(fileOf([{ key: "coin-day-samples:v1", value: { rows: {} } }, { key: "other", value: { rows: { a: 1 } } }], 5), null);
  assert.deepEqual([coins.COIN_SAMPLES_KEY, futures.SESSION_PREV_KEY], ["coin-day-samples:v1", "futures-session-prev:v1"]);
});
