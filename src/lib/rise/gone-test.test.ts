// rise2-d: the twenty names, how an answer is judged, and the route's stops, on a stub: no request leaves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, isSession } from "../nyse-calendar.ts";
import { setMarketstackMode, readState } from "../marketstack.server.ts";
import { migratedDb } from "../test-pglite.ts";
import * as G from "./gone-test.ts";
import { costOfAll, goneTest } from "./gone-test.server.ts";

const by = (s: string) => G.GONE.find((x) => x.symbol === s) as G.Gone;
const SHUT = ["2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"];
const series = (from: string, to: string, price: (d: string) => number) => { const out: G.Row[] = []; for (let d = from; d <= to; d = addDays(d, 1)) if (isSession(d) && !SHUT.includes(d)) out.push({ day: d, close: price(d) }); return out; };
const facts = (rows: G.Row[], more: Partial<G.Facts> = {}): G.Facts => ({ rows, total: rows.length, first: rows[0]?.day ?? null, name: null, exchange: "XNYS", currency: "USD", status: 200, ...more });

test("twenty different names over 2012 to 2025, none asked for a day of 2023 or 2024", () => {
  assert.equal(new Set(G.GONE.map((x) => x.symbol)).size, 20);
  for (const w of ["bought", "bankrupt", "low price"]) assert.ok(G.GONE.filter((x) => x.why === w).length >= 4, w);
  for (const x of G.GONE) { const w = G.windowOf(x); assert.ok(isSession(x.last), x.symbol); assert.ok(w.to < "2023-01-01" || w.from >= "2025-01-01", x.symbol); }
  assert.ok(G.GONE.filter((x) => x.later).length >= 4);
});

test("a full history that ends at the price paid passes; one that stops early, ends elsewhere or is another company does not", () => {
  const x = by("HNZ"), rows = series(x.from, x.last, () => 72.4), full = G.judge(x, facts(rows, { name: "H.J. Heinz Company" }));
  assert.deepEqual([full.full, full.lastOff, full.lastWeeks, full.endPrice, full.missingRecent], [true, 0, true, "ends within 2% of the price paid", 0]);
  const early = G.judge(x, facts(rows.slice(0, -30)));
  assert.deepEqual([early.full, early.lastWeeks, early.lastOff], [false, false, -30], "thirty sessions early");
  assert.equal(G.judge(x, facts(series(x.from, x.last, () => 60))).full, false);
  assert.equal(G.judge(x, facts(rows, { name: "Some Other Fund" })).full, false);
  assert.equal(G.judge(x, facts(rows.filter((_, i) => i % 10))).full, false, "a tenth of the days missing");
  assert.ok(!JSON.stringify(full).includes("72.4"), "no price leaves");
});

test("a bankrupt company's fall is looked for; rows of a later company are counted apart; nothing is nothing", () => {
  const x = by("RSH"), rows = series(x.from, x.last, (d) => (d > "2014-12-01" ? 0.3 : 5));
  assert.match(G.judge(x, facts(rows)).endPrice ?? "", /fall is there/);
  const h = by("SHLD"), later = G.judge(h, facts([...series(h.from, h.last, () => 1), ...series("2018-11-05", "2018-11-20", () => 30)]));
  assert.ok(later.after > 5 && later.lastDay === h.last);
  const none = G.judge(x, facts([], { status: 422 }));
  assert.deepEqual([none.answered, none.full, none.status, none.lastDay], [false, false, 422, null]);
  assert.equal(G.summary([none]).answered, 0);
});

const NOW = Date.parse("2026-12-30T08:05:00Z"), KEY = "not-a-real-key";
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const depsOf = (calls: string[], reply: (p: URLSearchParams) => Response) => ({ env: { MARKETSTACK_DATA: KEY }, gapMs: 0, now: () => NOW, fetch: async (u: string) => { calls.push(u); return reply(new URL(u).searchParams); } });

test("dry asks nothing; go asks once a name and a page, keeps no price, and a second go asks nothing", async () => {
  const sql = await migratedDb(), calls: string[] = [];
  await setMarketstackMode(sql, true, NOW);
  await sql`insert into marketstack_tickers (symbol, mic, name, has_eod, us) values ('HNZ', 'XNYS', 'Heinz (H.J.) Co', true, true)`;
  const deps = depsOf(calls, (p) => {
    const s = p.get("symbols") ?? "", x = by(s);
    if (s === "EK") return answer({ error: { code: "no_valid_symbols_provided" } }, 422);
    const all = series(p.get("date_from") ?? "", x.last, () => 1).reverse(), at = Number(p.get("offset") ?? 0), limit = Number(p.get("limit"));
    return answer({ pagination: { limit, offset: at, count: Math.min(limit, all.length - at), total: all.length }, data: all.slice(at, at + limit).map((r) => ({ symbol: s, date: `${r.day}T00:00:00+0000`, close: 987.654, name: x.name, exchange_code: "NYSE", price_currency: "USD" })) });
  });
  const dry = await goneTest(sql, { go: false, until: NOW + 200_000, deps });
  assert.equal(calls.length, 0);
  assert.ok(dry.dry && dry.stored.HNZ.directory[0].sameCompany);
  const went = await goneTest(sql, { go: true, until: NOW + 200_000, deps });
  assert.ok(calls.length >= 20 && calls.length <= G.MOST_REQUESTS, String(calls.length));
  assert.equal(went.summary.asked, 20);
  assert.equal(went.summary.answered, 19);
  assert.ok(!/987\.654|not-a-real-key/.test(JSON.stringify(went)));
  const [q] = await sql<{ used: number }>`select used from api_quota where id = 'marketstack:misc' and win = 'month'`;
  assert.equal(Number(q.used), calls.length, "counted on the misc share");
  const n = calls.length;
  await goneTest(sql, { go: true, until: NOW + 200_000, deps });
  assert.equal(calls.length, n);
});

test("the 80 hold over all runs, and a 'not on this plan' answer ends the test without stopping the site's own price reads", async () => {
  const sql = await migratedDb(), calls: string[] = [];
  await setMarketstackMode(sql, true, NOW);
  const deps = depsOf(calls, () => answer({ error: { code: "function_access_restricted", message: "Your current subscription plan does not support this API endpoint" } }, 403));
  const r = await goneTest(sql, { go: true, until: NOW + 200_000, deps });
  assert.equal(calls.length, 1);
  assert.equal(r.dry, false);
  assert.equal((await readState(sql))?.restricted.eod, undefined);
  await sql`update kv set value = jsonb_set(value, '{requests}', '80') where key = 'rise2-gone-test'`;
  await goneTest(sql, { go: true, until: NOW + 200_000, deps });
  assert.equal(calls.length, 1, "none left");
});

test("the cost of all gone companies: totals only, tickers in use again apart", async () => {
  const sql = await migratedDb();
  const frame = (pos: number, t: string, a: string, z: string, gone: boolean) => sql`insert into tiingo_frame (pos, ticker, exchange, venue, start_day, end_day, delisted) values (${pos}, ${t}, 'NYSE', 'listed', ${a}::date, ${z}::date, ${gone})`;
  await frame(0, "OLDA", "2000-01-03", "2020-12-31", true);
  await frame(1, "OLDB", "2014-01-02", "2014-12-31", true);
  await frame(2, "LONGAGO", "2000-01-03", "2009-12-31", true);
  await frame(3, "HERE", "2000-01-03", "2026-12-20", false);
  await sql`insert into marketstack_tickers (symbol, mic, name, has_eod, us) values ('OLDA', 'XNYS', 'Old A', true, true), ('OLDB', 'XNYS', 'New B', true, true)`;
  await sql`insert into marketstack_bars (symbol, first_day, last_day, n, body) values ('OLDB', '2022-01-03', '2026-12-20', 1000, '\\x00')`;
  const r = (await costOfAll(sql)) as Record<string, unknown>;
  assert.deepEqual([r.gone, r.listed, r.reused, r.askable, r.all_requests, r.askable_requests], [2, 2, 1, 1, 4, 3]);
  assert.ok(!/OLDA|OLDB/.test(JSON.stringify(r)));
});
