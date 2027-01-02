// The explosive-moves forward collector and loader against an in-memory Postgres (PGLite) and fake hosts. No network.
//
//   node --experimental-strip-types --test src/lib/explosive-forward.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { CRYPTO_REFUSAL_KEY, DAYS_KEY, DAY_PREFIX, H8_KEY, REFUSAL_KEY, STAGE_KEY, collectExplosiveForward, loadExplosiveForward, windowAt, type DayRecord, type Fetcher } from "./explosive-forward.server.ts";
import { abnormal, calendarSymbols, crowdedOn, dealerCallShare, firstBars, otmCallVolume, rvol5, watchList } from "./explosive-forward.ts";
import { previousSession } from "./nyse-calendar.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const D = "2026-12-07";
const sessionsTo = (day: string, n: number) => {
  const out = [day];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const json = (v: unknown, status = 200, type = "application/json") => new Response(JSON.stringify(v), { status, headers: { "content-type": type } });

/** Daily chart: 120 sessions to D at +-1% wiggle, D closing `jump` above the day before. */
function daily(jump: number) {
  const days = sessionsTo(D, 120);
  const close: number[] = [];
  days.forEach((_, i) => close.push(i === 0 ? 10 : close[i - 1] * (i === days.length - 1 ? 1 + jump : i % 2 ? 1.01 : 0.99)));
  return {
    chart: { result: [{ timestamp: days.map((d) => Date.parse(`${d}T21:00:00Z`) / 1000), indicators: { quote: [{ open: close.map((c, i) => (i === days.length - 1 ? close[i - 1] * 1.06 : c)), high: close, low: close, close, volume: close.map(() => 1_000_000) }] } }] },
  };
}

/** Five-minute chart: 21 sessions; the 09:30 bar trades 1,000 a session, D's trades `firstVol`. */
function five(firstVol: number, firstClose = 10.5, firstOpen = 11) {
  const ts: number[] = [];
  const vol: number[] = [];
  const close: number[] = [];
  const open: number[] = [];
  for (const d of sessionsTo(D, 21)) {
    for (const [hhmm, v, c] of [["14:30", d === D ? firstVol : 1000, d === D ? firstClose : 10], ["14:35", 500, 10], ["20:55", 500, 10]] as const) {
      ts.push(Date.parse(`${d}T${hhmm}:00Z`) / 1000);
      vol.push(v);
      close.push(c);
      open.push(d === D && hhmm === "14:30" ? firstOpen : 10);
    }
  }
  return { chart: { result: [{ timestamp: ts, indicators: { quote: [{ open, close, volume: vol }] } }] } };
}

function fakeHosts(opts: { yahooStatus?: number; jump?: number } = {}): { fetch: Fetcher; urls: string[] } {
  const urls: string[] = [];
  const fetch: Fetcher = async (url) => {
    urls.push(url);
    if (url.includes("query1.finance.yahoo.com")) {
      if (opts.yahooStatus) return json({}, opts.yahooStatus);
      if (url.includes("interval=5m")) return json(five(url.includes("/AAA?") ? 6000 : 900));
      return json(daily(url.includes("/AAA?") ? (opts.jump ?? 0.3) : 0.001));
    }
    if (url.includes("api.nasdaq.com")) return json({ data: { rows: [{ symbol: "AAA" }] } });
    if (url.includes("futures.kraken.com")) {
      const start = Date.parse("2025-11-01T00:00:00Z") / 1000;
      const ts = Array.from({ length: 400 }, (_, i) => start + i * 86400);
      return json({ result: { timestamp: ts, data: ts.map((_, i) => ["1", "1", "1", String(1000 * (i % 2 ? 1.01 : 0.99))]) } });
    }
    if (url.includes("www.deribit.com")) {
      const end = Date.parse("2026-12-07T23:00:00Z");
      const rows = Array.from({ length: 9 * 24 }, (_, k) => ({ timestamp: end - k * 3600_000, interest_8h: 0.0002, index_price: 90000 }));
      return json({ result: rows });
    }
    return json({}, 404);
  };
  return { fetch, urls };
}

async function seedShortInterest(sql: Sql) {
  const set = async (k: string, v: unknown) => sql`insert into kv (key, value) values (${k}, ${JSON.stringify(v)}::jsonb)`;
  await set("short-interest-index", { dates: [{ date: "2026-11-13", firstSeen: "2026-11-24T22:00:00Z", complete: true }], probes: {} });
  await set("short-interest:2026-11-13", { AAA: [5e6, null, 300000, 9, 0, ""], BBB: [4e6, null, 200000, 6, 0, ""], CCC: [1e6, null, 500000, 2, 0, ""], DDD: [1e6, null, 50000, 20, 0, ""] });
}

test("pure pieces", () => {
  const rows = watchList([{ symbol: "A", daysToCover: 9, adv: 2e5 }, { symbol: "B", daysToCover: 4, adv: 2e5 }, { symbol: "C", daysToCover: 12, adv: 5e4 }, { symbol: "Z", daysToCover: 30, adv: 9e5 }], new Set(["A", "B", "C"]));
  assert.deepEqual(rows, [{ symbol: "A", dtc: 9 }]);
  assert.deepEqual(calendarSymbols({ data: { rows: [{ symbol: "BRK.B" }, { symbol: "aapl" }] } }), ["BRK-B", "AAPL"]);
  assert.deepEqual(calendarSymbols({ data: { rows: null } }), []);
  assert.equal(calendarSymbols({}), null);
  const fb = firstBars(five(5000));
  assert.equal(fb.get(D)?.firstVolume, 5000);
  assert.equal(rvol5(fb, D), 5);
  const chain = { spot: 100, contracts: [
    { expiry: "2026-12-18", type: "C" as const, strike: 115, volume: 700, openInterest: null, iv: 0.5 },
    { expiry: "2026-12-18", type: "C" as const, strike: 105, volume: 900, openInterest: null, iv: 0.5 },
    { expiry: "2027-03-19", type: "C" as const, strike: 120, volume: 800, openInterest: null, iv: 0.5 },
    { expiry: "2026-12-18", type: "P" as const, strike: 80, volume: 999, openInterest: null, iv: 0.5 },
  ] };
  assert.equal(otmCallVolume(chain, D), 700);
  assert.equal(dealerCallShare(chain, 1e6, D), null, "no open interest: not computed");
  assert.equal(abnormal(900, [100, 120, 90, 110, 100, 95, 105, 100, 98, 102]), true);
  assert.equal(abnormal(400, [100, 120, 90, 110, 100, 95, 105, 100, 98, 102]), false, "under 500 contracts");
  assert.equal(abnormal(900, [100, 120]), null);
  const hours = Array.from({ length: 168 }, (_, k): [number, number, number] => [Date.parse(`${D}T23:00:00Z`) - k * 3600_000, 0.0002, 1]);
  assert.equal(crowdedOn(hours, D), true);
  assert.equal(windowAt(Date.parse(`${D}T20:00:00Z`)), null);
  assert.equal(windowAt(Date.parse(`${D}T22:00:00Z`))?.day, D);
});

test("a session is read after the close, written once, and tallied", async () => {
  const sql = await memoryDb();
  await seedShortInterest(sql);
  const { fetch, urls } = fakeHosts();
  const now = new Date(`${D}T22:00:00Z`);
  const note = await collectExplosiveForward(sql, { now, budgetMs: 20_000, deps: { fetch, pauseMs: 0, keep: new Set(["AAA", "BBB", "CCC", "DDD"]), chain: null } });
  assert.match(note, /stocks: 2026-12-07 written, 2 stocks/);
  assert.match(note, /coins: 2026-12-06 written|coins start/);
  const rec = (await sql<{ value: DayRecord }>`select value from kv where key = ${DAY_PREFIX + D}`)[0].value;
  const aaa = rec.rows.find((r) => r.s === "AAA");
  assert.ok(aaa);
  assert.equal(aaa.catalyst, true);
  assert.equal(aaa.ex, true);
  assert.ok(aaa.rvol5 != null && aaa.rvol5 > 2);
  assert.ok(aaa.gap != null && aaa.gap > 0.05);
  assert.equal(rec.rows.find((r) => r.s === "BBB")?.catalyst, false);
  assert.ok(!urls.some((u) => u.includes("/CCC?") || u.includes("/DDD?")), "CCC (DTC 2) and DDD (thin) are not on the list");
  // Written once.
  const again = await collectExplosiveForward(sql, { now: new Date(`${D}T23:00:00Z`), deps: { fetch, pauseMs: 0, keep: new Set(["AAA", "BBB"]), chain: null } });
  assert.match(again, /already written/);
  const view = await loadExplosiveForward(sql, now);
  assert.equal(view.sessions, 1);
  const h2 = view.tallies.find((t) => t.id.includes("-h2-"));
  assert.equal(h2?.firings, 1);
  assert.equal(h2?.hits, 1);
  assert.equal(h2?.state, "filling in");
  assert.equal(view.tallies.find((t) => t.id.includes("-h4-"))?.state, "not collecting");
  assert.deepEqual((await sql<{ value: string[] }>`select value from kv where key = ${DAYS_KEY}`)[0].value, [D]);
  assert.equal((await sql`select 1 from kv where key = ${STAGE_KEY}`).length, 0);
});

test("a refusal pauses the host for a day and nothing else is asked", async () => {
  const sql = await memoryDb();
  await seedShortInterest(sql);
  const { fetch, urls } = fakeHosts({ yahooStatus: 429 });
  const note = await collectExplosiveForward(sql, { now: new Date(`${D}T22:00:00Z`), deps: { fetch, pauseMs: 0, keep: new Set(["AAA", "BBB"]), chain: null } });
  assert.match(note, /stocks stopped/);
  assert.equal(urls.filter((u) => u.includes("yahoo")).length, 1);
  assert.equal((await sql`select 1 from kv where key = ${REFUSAL_KEY}`).length, 1);
  const later = await collectExplosiveForward(sql, { now: new Date(`${D}T23:00:00Z`), deps: { fetch, pauseMs: 0, keep: new Set(["AAA", "BBB"]), chain: null } });
  assert.match(later, /paused for a day/);
  assert.equal(urls.filter((u) => u.includes("yahoo")).length, 1);
});

test("coins: a day is written once after 00:30 UTC; a refusal pauses both hosts", async () => {
  const sql = await memoryDb();
  const { fetch } = fakeHosts();
  const now = new Date("2026-12-08T01:00:00Z");
  const note = await collectExplosiveForward(sql, { now, deps: { fetch, pauseMs: 0, keep: new Set(), chain: null } });
  assert.match(note, /coins: 2026-12-07 written/);
  const store = (await sql<{ value: { days: Record<string, Record<string, { crowded: boolean | null }>> } }>`select value from kv where key = ${H8_KEY}`)[0].value;
  assert.equal(store.days["2026-12-07"].BTC.crowded, true);
  const sql2 = await memoryDb();
  const refusing: Fetcher = async (url) => (url.includes("kraken") ? json({}, 403) : json({}));
  const n2 = await collectExplosiveForward(sql2, { now, deps: { fetch: refusing, pauseMs: 0, keep: new Set(), chain: null } });
  assert.match(n2, /coins stopped/);
  assert.equal((await sql2`select 1 from kv where key = ${CRYPTO_REFUSAL_KEY}`).length, 1);
});

test("the option chains are read before the prices, whose window is longer", async () => {
  const sql = await memoryDb();
  await seedShortInterest(sql);
  const { fetch, urls } = fakeHosts();
  const chain = async (s: string) => {
    urls.push(`chain ${s}`);
    return { spot: 100, contracts: [{ expiry: "2026-12-18", type: "C" as const, strike: 115, volume: 700, openInterest: null, iv: 0.5 }] };
  };
  await collectExplosiveForward(sql, { now: new Date(`${D}T22:00:00Z`), budgetMs: 20_000, deps: { fetch, pauseMs: 0, keep: new Set(["AAA", "BBB", "CCC", "DDD"]), chain } });
  const chains = urls.filter((u) => u.startsWith("chain "));
  assert.deepEqual([...chains].sort(), ["chain AAA", "chain BBB"]);
  assert.ok(urls.findIndex((u) => u.includes("/AAA?")) > urls.lastIndexOf(chains[1]));
  const rec = (await sql<{ value: DayRecord }>`select value from kv where key = ${DAY_PREFIX + D}`)[0].value;
  assert.equal(rec.chains.AAA?.otm, 700);
});
