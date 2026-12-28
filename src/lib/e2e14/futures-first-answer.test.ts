// e2e14 item 1: a future's day change on a server that has just started. The whole path, wideBoard as
// /api/quotes?board=futures calls it, with a fake database, fake outside hosts and a fake edge. The prices, the daily bars'
// wrong closes and the right ones are real: the Futures list after the 2026-12-24 session (Christmas next day), read back
// from the live check's saved reports (research/e2e14/audit.md). The clock is fixed: no date here can pass.
//   node --experimental-strip-types --test src/lib/e2e14/futures-first-answer.test.ts
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });

const ORIGIN = "https://site.example";
const PRINTED = Date.parse("2026-12-24T18:44:00Z");
const HOLIDAY_IN = Date.parse("2026-12-25T15:03:00Z"); // Christmas, inside the database window
const HOLIDAY_OUT = Date.parse("2026-12-25T15:20:00Z");
const SUNDAY_OPEN = Date.parse("2026-12-27T23:20:00Z"); // 18:20 ET: the new session has begun, outside the window
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** symbol: the price, the day's right change, and the change the board showed from the daily bars. */
const REAL: Record<string, [price: number, right: number, bars: number]> = {
  "BZ=F": [87.94, -0.0026, -0.0299],
  "ALI=F": [2624.5, -0.0042, -0.0478],
  "CB=F": [142, 0.0179, 0.084],
  "MGC=F": [3651.5, 0.0078, 0.0122],
  "GC=F": [3651.5, 0.0078, 0.0078],
};
const rightPrev = (s: string) => REAL[s][0] / (1 + REAL[s][1]);
const KEPT = Object.fromEntries(Object.keys(REAL).map((s) => [s, { session: "2026-12-24", prev: rightPrev(s), at: PRINTED - 3_600_000 }]));

type World = { now: number; edge?: "hit" | "miss"; dbMs?: number; edgeMs?: number; outsideMs?: number; store?: boolean; kept?: typeof KEPT; trading?: Record<string, [price: number, prev: number]> };

async function fresh(w: World, asks = 1) {
  const store = await import("../futures-session-prev.server.ts");
  store.resetSessionPrevsForTests();
  mock.timers.enable({ apis: ["Date"], now: w.now });
  const seen = { db: 0, edge: 0, yahoo: 0 };
  const rows = w.kept ?? KEPT;
  const sql = Object.assign(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const reads = strings.join("?").includes("select value") && values.includes("futures-session-prev:v1");
      if (reads) seen.db++;
      await sleep(w.dbMs ?? 1);
      return reads ? [{ value: { rows } }] : [];
    },
    { query: async () => [] },
  );
  (globalThis as Record<string, unknown>).__testSql__ = sql;
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin === ORIGIN) {
      seen.edge++;
      await sleep(w.edgeMs ?? 1);
      return w.edge === "hit" ? Response.json({ rows }) : Response.json({ error: "none" }, { status: 503 });
    }
    await sleep(w.outsideMs ?? 100);
    if (!url.pathname.includes("/spark")) return new Response("", { status: 404 });
    seen.yahoo++;
    const daily = url.searchParams.get("interval") === "1d";
    const result = (url.searchParams.get("symbols") ?? "").split(",").filter((s) => REAL[s]).map((symbol) => {
      const [price, , bars] = REAL[symbol];
      if (daily) return { symbol, response: [{ timestamp: [Date.parse("2026-12-23T05:00:00Z") / 1000, Date.parse("2026-12-24T05:00:00Z") / 1000], indicators: { quote: [{ close: [price / (1 + bars), price] }] } }] };
      const live = w.trading?.[symbol];
      // After its session Yahoo's previous close is that session's own last trade: about 0%.
      return { symbol, response: [{ meta: live ? { regularMarketPrice: live[0], chartPreviousClose: live[1], regularMarketTime: w.now / 1000 - 600 } : { regularMarketPrice: price, chartPreviousClose: price, regularMarketTime: PRINTED / 1000 } }] };
    });
    return Response.json({ spark: { result } });
  }) as typeof fetch;
  try {
    const { wideBoard } = (await import(`../market.functions.ts?fresh=${Math.random()}`)) as typeof import("../market.functions.ts");
    const out = [];
    for (let i = 0; i < asks; i++) {
      const t0 = performance.now();
      const board = await wideBoard("futures", { fast: true, store: w.store, origin: ORIGIN });
      out.push({ ms: performance.now() - t0, yahoo: seen.yahoo, of: (s: string) => board.find((r) => r.feed === s)! });
      await sleep(Math.max(w.dbMs ?? 0, w.edgeMs ?? 0) + 20);
    }
    return { out, seen, store };
  } finally {
    globalThis.fetch = real;
    mock.timers.reset();
    store.resetSessionPrevsForTests();
  }
}

type Out = Awaited<ReturnType<typeof fresh>>["out"][number];
const allRight = (o: Out) => {
  for (const s of Object.keys(REAL)) {
    assert.equal(o.of(s).sinceLastTrade, undefined, s);
    assert.ok(Math.abs(o.of(s).change - REAL[s][1]) < 1e-9, `${s} ${o.of(s).change}, right ${REAL[s][1]}`);
  }
};
/** Not one row with a day change nobody can vouch for. */
const allMarked = (o: Out) => {
  for (const s of Object.keys(REAL)) assert.equal(o.of(s).sinceLastTrade, true, `${s} ${o.of(s).change} unmarked`);
};

test("a holiday, inside the window: a new server's FIRST answer has every right change (main: Brent -2.99%, butter +8.40%)", async () => {
  const { out, seen } = await fresh({ now: HOLIDAY_IN, edge: "miss" });
  allRight(out[0]);
  assert.ok(seen.db >= 1);
});

test("outside the window: the first answer takes the edge's copy, the database is not touched", async () => {
  const { out, seen } = await fresh({ now: HOLIDAY_OUT, edge: "hit" });
  allRight(out[0]);
  assert.deepEqual([seen.db, seen.edge], [0, 1]);
});

test("nothing kept anywhere: every finished row says its day change is not known", async () => {
  const { out, seen } = await fresh({ now: HOLIDAY_OUT, edge: "miss" });
  allMarked(out[0]);
  assert.equal(seen.db, 0);
});

test("the answer never waits: slow copies leave it marked, and the board kept for the next viewer is right once they are in", async () => {
  const { out } = await fresh({ now: HOLIDAY_IN, edge: "hit", dbMs: 1500, edgeMs: 1500, outsideMs: 5 }, 2);
  allMarked(out[0]);
  assert.ok(out[0].ms < 1300, `the first answer took ${out[0].ms} ms`);
  allRight(out[1]);
  assert.equal(out[1].yahoo, out[0].yahoo, "corrected without a second outside read");
});

test("Sunday's open: contracts trading again are against Yahoo's settlement; one that has not printed keeps Thursday's day", async () => {
  // Gold trades again and its kept entry is already Monday's; Brent has not printed since Thursday.
  const kept = { ...KEPT, "GC=F": { session: "2026-12-28", prev: 3651.5, at: SUNDAY_OPEN - 900_000 } };
  const { out } = await fresh({ now: SUNDAY_OPEN, edge: "hit", kept, trading: { "GC=F": [3660, 3651.5] } });
  assert.ok(Math.abs(out[0].of("GC=F").change - (3660 / 3651.5 - 1)) < 1e-9);
  assert.equal(out[0].of("GC=F").sinceLastTrade, undefined);
  assert.ok(Math.abs(out[0].of("BZ=F").change - REAL["BZ=F"][1]) < 1e-9);
});

test("a contract roll: micro gold takes gold's settlement when only gold's was kept, never its own rolled bars", async () => {
  const { out } = await fresh({ now: HOLIDAY_OUT, edge: "hit", kept: { "GC=F": KEPT["GC=F"] } as typeof KEPT });
  assert.ok(Math.abs(out[0].of("MGC=F").change - 0.0078) < 1e-9, String(out[0].of("MGC=F").change));
  assert.equal(out[0].of("BZ=F").sinceLastTrade, true);
});

test("the market-hours refresh (store: false) leaves the database alone", async () => {
  const { seen } = await fresh({ now: HOLIDAY_IN, store: false, edge: "miss" });
  assert.equal(seen.db, 0);
});

test("the Live poll: a finished future with no known settlement gives no base (main: Yahoo's own, read as 0.00% on the day)", async () => {
  const { pollFuturesBase } = await import("../futures-prior.ts");
  const q = { id: "BZ=F", price: 87.94, prevClose: 87.94, asOf: PRINTED };
  assert.equal(pollFuturesBase(q, {}, HOLIDAY_OUT).base, null);
  assert.equal(pollFuturesBase(q, KEPT, HOLIDAY_OUT).base, rightPrev("BZ=F"));
});

test("what the edge may keep: the stored row only, never one server's partial memory", async () => {
  const s = await import("../futures-session-prev.server.ts");
  s.resetSessionPrevsForTests();
  try {
    s.noteSessionPrevs([["GC=F", KEPT["GC=F"]]], HOLIDAY_OUT);
    assert.equal(await s.futuresEdgeAnswer(HOLIDAY_OUT, { sqlOf: async () => { throw new Error("asleep"); } }), null);
    const sql = (async () => [{ value: { rows: KEPT } }]) as never;
    assert.equal(Object.keys((await s.futuresEdgeAnswer(HOLIDAY_IN, { sqlOf: async () => sql }))!.rows).length, 5);
    // A copy filled in one window (ten minutes of every thirty) runs out in a later one.
    assert.equal(s.FUTURES_EDGE_KEEP_S % 1800, 0);
  } finally {
    s.resetSessionPrevsForTests();
  }
});

test("a merge that failed is tried again on the next read; one that never settles does not hold back the next", async () => {
  const s = await import("../futures-session-prev.server.ts");
  const sql = (async (q: TemplateStringsArray) => (q.join("?").includes("select value") ? [{ value: { rows: KEPT } }] : [])) as never;
  for (const broken of [async () => { throw new Error("down"); }, () => new Promise<never>(() => {})]) {
    s.resetSessionPrevsForTests();
    void s.syncSessionPrevs(HOLIDAY_IN, { db: true, sqlOf: broken });
    await sleep(5);
    await s.syncSessionPrevs(HOLIDAY_IN + 2 * 60_000, { db: true, sqlOf: async () => sql });
    assert.equal(Object.keys(s.heldSessionPrevs()).length, 5);
  }
  s.resetSessionPrevsForTests();
});

test("rows with no known day change do not lead a list, count as up or down, or make a false roll", async () => {
  const { bookLead } = await import("../markets-lead.ts");
  const { breadthOf } = await import("../kpi.ts");
  const { withBoardBasis } = await import("../tab-extras.ts");
  const row = { id: "BZ=F", symbol: "BZ=F", name: "Brent", price: 87.94, change: 0.0001, asOf: PRINTED, sinceLastTrade: true as const };
  assert.equal(bookLead([row]).counted, 0);
  assert.equal(breadthOf([row]).up, 0);
  const changes: import("../tab-extras.ts").Changes = { price: 87.94, lastAt: PRINTED, d1: -0.0299, w1: 0.01, m1: 0.02, y1: 0.03, lo52: 60, hi52: 95, place52: 0.8, closes: 250 };
  const [shown] = withBoardBasis([{ id: "BZ=F", changes }], [row]);
  assert.deepEqual([shown.changes.d1, shown.changes.d1Unknown, shown.changes.w1], [null, true, 0.01]);
});
