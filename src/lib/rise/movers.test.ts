// rise8: the weekly list of like movers and what a page says of it, on a made-up store.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { lots } from "../buytest/worlds.ts";
import { sessionNumber } from "./bars.ts";
import { TO } from "./beside-days.ts";
import { studied } from "./beside.server.ts";
import { MOVED } from "./moved-days.ts";
import * as V from "./movers.server.ts";
import * as W from "./moved-words.ts";

/** Trading days after the study's last. */
const days: string[] = [];
for (let t = Date.parse(TO) - 420 * 86_400_000; days.length < 330; t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10), y = new Date(t - 86_400_000).toISOString().slice(0, 10); if (sessionNumber(d) > sessionNumber(y)) days.push(d); }
const names = await V.listed(), some = [...names.keys()].filter((s) => /^[A-Z]+$/.test(s) && s !== "SPY").slice(0, 200), N = some.length, T = days.length;
const spy = new Float64Array(T).fill(500);
/** The first 30 stocks move as one; the rest each for itself. */
const lanes: V.Lane[] = (() => {
  const l = lots(5), out = some.map((s) => ({ s, c: new Float64Array(T).fill(50), v: new Float64Array(T).fill(1e6) }));
  for (let t = 1; t < T; t++) { const g = 0.02 * l.normal(); out.forEach((x, i) => { x.c[t] = x.c[t - 1] * Math.exp((i < 30 ? g : 0.02 * l.normal()) + 0.01 * l.normal()); }); }
  return out;
})();
const body = V.listOf(lanes, spy, names);

test("the list finds the stocks that move as one, and leaves cheap and little traded ones out of the like movers", () => {
  for (const i of [0, 12, 29]) assert.ok(body.m[i].filter((j) => j < 30).length >= 18, `${body.m[i]}`);
  const thin = V.listOf(lanes.map((x, i) => (i === 3 ? { ...x, v: new Float64Array(T).fill(10) } : i === 4 ? { ...x, c: x.c.map((p) => p / 100) } : x)), spy, names);
  assert.equal(thin.l.slice(0, 6), "111001"); assert.ok(!thin.m.some((m) => m.includes(3) || m.includes(4))); assert.equal(thin.m[3].length, 20, "a little traded stock still has like movers of its own");
  assert.ok(gzipSync(JSON.stringify(body)).length < 40 * N, "about 35 bytes a stock");
});
const day = (up: (i: number) => number): V.DayMove[] => [...some.map((symbol, i) => ({ symbol, g: up(i), p: 50, usd: 5e7 })), { symbol: "SPY", g: 0.01, p: 500, usd: 1e10 }];
test("a group is the middle one of the 20 up 3% over SPY and over stocks that swing as much", () => {
  assert.equal(V.together(body, some[5], day((i) => (i < 30 ? 0.06 : 0.01)), 0.01)?.up, true);
  assert.equal(V.together(body, some[5], day(() => 0.06), 0.01)?.up, false, "everything rose: a lively day, not a group");
  assert.equal(V.together(body, some[5], day((i) => (i < 30 ? 0.03 : 0)), 0.01)?.up, false, "2% over SPY");
  assert.equal(V.together(body, some[5], day((i) => (i < 30 ? 0.06 : 0.01)).filter((_, i) => i >= 20), 0.01), null, "too few prices");
  assert.equal(V.together(body, "NOSUCH", [], 0), null);
});

test("a page is told the names and moves; a day is only read with a list that ends before it", async () => {
  const sql = await migratedDb(), at = days.findIndex((d) => d > TO) + 3, t = days[at], a = days[at - 1], put = (to: string) => sql.query("insert into like_movers (to_day, stocks, body) values ($1::date, $2, decode($3, 'base64'))", [to, N, gzipSync(JSON.stringify(body)).toString("base64")]);
  for (const m of day((i) => (i < 30 ? 0.06 + i / 1000 : 0.01))) for (const [d, c] of [[a, 100], [t, 100 * (1 + m.g)]] as const) await sql`insert into marketstack_eod (symbol, day, close, volume, split_factor, dividend) values (${m.symbol}, ${d}::date, ${c}, 1000000, 1, 0)`;
  V.forgetMovers();
  await put(t);
  assert.equal((await V.movedWith(sql, some[5], t)).state, "no list", "a list made with the day in it is not used");
  await put(days[at - 4]);
  const m = await V.movedWith(sql, some[5].toLowerCase(), null);
  assert.deepEqual([m.state, m.day, m.rows.length], ["group", t, 6]); assert.ok(m.rose >= 18);
  for (const r of m.rows) { const i = some.indexOf(r.symbol); assert.ok(i >= 0 && r.name === names.get(r.symbol)?.name); if (i < 30) assert.ok(Math.abs((r.move as number) - 0.06 - i / 1000) < 1e-9); }
  assert.equal((await V.movedWith(sql, some[100], t)).state, "none");
  assert.equal((await V.movedWith(sql, some[5], a)).state, "no prices", "the session before is not stored");
  assert.equal((await V.movedWith(sql, "NOSUCH", t)).state, "no list");
});
test("the weekly job is dry unless asked, and will not keep a list that is far too short", async () => {
  const sql = await migratedDb(), r = await V.buildMovers(sql, { go: true, until: Date.now() + 60_000 });
  assert.equal(r.stored, false); assert.equal((await sql.query<{ n: number }>("select count(*)::int as n from like_movers", []))[0].n, 0);
});

test("the job reads the stored packs and keeps one small row, as of an earlier close when asked", async () => {
  const sql = await migratedDb(), { writePacks } = await import("../screener-every.server.ts"), l = lots(11), many = [...names.keys()].filter((s) => /^[A-Z]+$/.test(s) && s !== "SPY").slice(0, 300), d = days.slice(-280), g = d.map(() => 0.02 * l.normal());
  const flat = days.map(() => 500), pack = gzipSync(JSON.stringify({ symbol: "SPY", d: days, o: flat, h: flat, l: flat, c: flat, vol: flat.map(() => 1e8), sf: flat.map(() => 1), adj: flat }));
  await sql.query("insert into marketstack_bars (symbol, first_day, last_day, n, body) values ('SPY', $1::date, $2::date, $3, decode($4, 'base64'))", [days[0], days[T - 1], T, pack.toString("base64")]);
  await writePacks(sql, many.map((symbol, i) => { let p = 40; return { symbol, longRead: null, reseed: false, pack: { d, c: d.map((_, t) => (p *= Math.exp((i < 40 ? g[t] : 0.02 * l.normal()) + 0.01 * l.normal()))), v: d.map(() => 1e6) } }; }));
  const dry = await V.buildMovers(sql, { go: false, least: 250, until: Date.now() + 300_000 });
  assert.equal(dry.dry, true, JSON.stringify(dry)); assert.equal(dry.to, days[T - 1]); assert.ok((dry.withLikeMovers as number) >= 290 && (dry.bytes as number) < 20_000);
  const kept = await V.buildMovers(sql, { go: true, least: 250, to: days[T - 6], until: Date.now() + 300_000 });
  assert.equal((await V.buildMovers(sql, { go: true, until: Date.now() + 300_000 })).stored, false, "300 stocks are too few for the site");
  assert.equal(kept.stored, true); assert.equal(kept.to, days[T - 6]);
  V.forgetMovers();
  const b = await V.listBefore(sql, days[T - 5]); assert.equal(b?.to, days[T - 6]); assert.equal(await V.listBefore(sql, days[T - 6]), null);
  const at = (s: string) => b!.body.s.indexOf(s), group = new Set(many.slice(0, 40).map(at)); assert.ok(b!.body.m[at(many[7])].filter((j) => group.has(j)).length >= 18);
});

test("stores shaped as on the site: scan stocks with a week of packs, closes and volumes in other stores, SPY's history old", async () => {
  const sql = await migratedDb(), { writePacks } = await import("../screener-every.server.ts"), l = lots(21), many = [...names.keys()].filter((s) => /^[A-Z]+$/.test(s) && s !== "SPY").slice(0, 300), g = days.map(() => 0.02 * l.normal());
  const C = many.map((_, i) => { let p = 40; return days.map((_, t) => (p *= Math.exp((i < 40 ? g[t] : 0.02 * l.normal()) + 0.01 * l.normal()))); }), up = T - 1;
  many.forEach((_, i) => { C[i][up] = C[i][up - 1] * (i < 40 ? 1.08 : 1); });
  const SPLIT = 5, CHEAP = 50, THIN = 51, NOVOL = 52, YOUNG = 53, scan = (i: number) => i < 200, vol = (i: number) => (i === THIN ? 100 : 1e6);
  C[CHEAP] = C[CHEAP].map((x) => x / 100);
  // a 2-for-1 split six sessions ago: each older store row is on the old shares, closes_daily with its factor
  const old = (i: number, t: number) => (i === SPLIT && t < T - 6 ? 2 : 1), first = (i: number) => (i === YOUNG ? T - 60 : 0);
  await writePacks(sql, many.map((symbol, i) => { const from = scan(i) ? T - 7 : Math.max(first(i), T - 280), d = days.slice(from); return { symbol, longRead: null, reseed: false, pack: { d, c: C[i].slice(from), v: d.map((_, k) => (from + k >= T - 7 ? vol(i) : null)) } }; }));
  for (let i = 0; i < 200; i++) await sql.query("insert into closes_daily (symbol, day, close, volume, adj_factor, source) select $1, x.d::date, x.c, null, x.f, 'test' from unnest($2::text[], $3::float8[], $4::float8[]) as x(d, c, f)", [many[i], days.slice(first(i)), days.slice(first(i)).map((_, k) => C[i][first(i) + k] * old(i, first(i) + k)), days.slice(first(i)).map((_, k) => 1 / old(i, first(i) + k))]);
  await sql.query("insert into closes_daily (symbol, day, close, source) select 'SPY', x::date, 500, 'test' from unnest($1::text[]) as x", [days.slice(-280)]);
  const bars = async (symbol: string, i: number | null, to: number) => { const d = days.slice(0, to), c = d.map((_, t) => (i == null ? 500 : C[i][t] * old(i, t))); await sql.query("insert into marketstack_bars (symbol, first_day, last_day, n, body) values ($1, $2::date, $3::date, $4, decode($5, 'base64'))", [symbol, d[0], d[to - 1], to, gzipSync(JSON.stringify({ symbol, d, o: c, h: c, l: c, c, vol: d.map((_, t) => (i == null ? 1e8 : vol(i) / old(i, t))), sf: d.map(() => 1), adj: c })).toString("base64")]); };
  await bars("SPY", null, T - 3);
  for (let i = 0; i < 300; i++) if (i >= 30 && i !== NOVOL) await bars(many[i], i, T - 12); // the most traded 30 are read after every session instead
  await sql.query("insert into marketstack_eod (symbol, day, close, volume, split_factor, dividend) select x.s, x.d::date, x.c, x.v, 1, 0 from jsonb_to_recordset($1::jsonb) as x(s text, d text, c float8, v float8)", [JSON.stringify(many.slice(0, 30).flatMap((s, i) => days.slice(-20).map((d, k) => ({ s, d, c: C[i][T - 20 + k] * old(i, T - 20 + k), v: 1e6 / old(i, T - 20 + k) }))))]);
  const r = await V.buildMovers(sql, { go: false, least: 250, until: Date.now() + 300_000 });
  assert.equal(r.dry, true, JSON.stringify(r)); assert.equal(r.to, days[T - 1], "the newest session, not the end of SPY's long history");
  assert.deepEqual([r.stocks, r.withLikeMovers, r.mayStand], [300, 299, 297], JSON.stringify(r));
  assert.deepEqual(r.closesFrom, { packs: 100, dailyCloses: 200 }); assert.deepEqual(r.volumes, { fromPacks: 0, withDailyStore: 30, withLongHistory: 268 });
  assert.deepEqual(r.mayNotStand, { noCloseThatDay: 0, under5Dollars: 1, volumeOnFewerThan15Of20: 1, under1MillionADay: 1, volumeExamples: [many[NOVOL]] });
  assert.deepEqual(r.noListOfItsOwn, { fewerThan100Closes: 1, other: 0 });
  assert.equal((await V.buildMovers(sql, { go: true, least: 250, to: days[T - 2], until: Date.now() + 300_000 })).stored, true);
  V.forgetMovers();
  // the newest day on the page: SPY and most stocks have no row in marketstack_eod for it
  const b = (await V.listBefore(sql, days[T - 1]))!.body, ids = b.m[b.s.indexOf(many[SPLIT])]; assert.ok(ids.filter((j) => many.indexOf(b.s[j]) < 40).length >= 18, "a split between the stores does not hide its group");
  const m = await V.movedWith(sql, many[SPLIT], null); assert.deepEqual([m.state, m.day, m.rows.length], ["group", days[T - 1], 6]); assert.ok(m.rose >= 18 && Math.abs((m.rows[0].move as number) - 0.08) < 1e-9);
  assert.equal((await V.movedWith(sql, many[100], days[T - 1])).state, "none");
  const over = (await V.movesBetween(sql, days[T - 7], days[T - 6])).find((x) => x.symbol === many[SPLIT])!; assert.ok(Math.abs(over.g - (C[SPLIT][T - 6] / C[SPLIT][T - 7] - 1)) < 1e-9, "the day of the split is not a fall");
  await sql.query("insert into price_adjustments (symbol, effective, factor) values ($1, $2::date, 0.5)", [many[250], days[T - 1]]); V.forgetMovers();
  assert.equal((await V.movesBetween(sql, days[T - 2], days[T - 1])).some((x) => x.symbol === many[250]), false, "a pack across a recorded split is not read");
});
test("closes from a second store are only added while the two agree", () => {
  const m = (o: Record<string, number>) => new Map(Object.entries(o));
  assert.equal(V.filled(m({ a: 10, b: 11 }), m({ b: 11, c: 12 })).get("c"), 12); assert.equal(V.filled(m({ a: 10, b: 11 }), m({ b: 22, c: 24 })).has("c"), false); assert.equal(V.filled(m({ a: 10 }), m({ c: 12 })).has("c"), false);
});

test("the study's days and shares on the page are the stored count's own", () => {
  const c = JSON.parse(readFileSync(new URL("../../../research/rise/round8-moved-with.json", import.meta.url), "utf8"));
  for (const l of ["main", "small"] as const) assert.deepEqual(W.GROUPS[l], { rises: c[l].measured, group: c[l].group, usual: c[l].lines.ordinary.y });
  let n = 0;
  for (const l of MOVED.trim().split("\n")) { const [s, x] = l.split(":"); for (const z of x.split(",")) { const day = new Date(Date.parse("2019-01-01") + parseInt(z.slice(0, 3), 36) * 86_400_000).toISOString().slice(0, 10), m = V.studiedMoved(s, day); n++; assert.ok(day <= TO && !/^202[34]/.test(day) && m && m.rose >= 8 && m.rose <= 20 && m.names.length === 6 && !m.names.includes(s), l); assert.ok(studied().get(s)?.has(day), "a rise on round 7's list"); } }
  assert.ok(n > 1000); assert.equal(V.studiedMoved("A", "2023-05-05"), null);
});
test("the words: names and how often, never a reason or advice", () => {
  const g: W.MovedWith = { state: "group", day: "2026-12-28", rose: 17, over: 0.05, rows: [{ symbol: "SMR", name: "NuScale", move: 0.1 }] };
  assert.match(W.movedSaid("OKLO", g), /^Of the 20 stocks .* 17 rose 3% or more over SPY that day\. The 1 most alike:$/);
  assert.match(W.movedSaid("OKLO", { ...g, state: "none", over: -0.004, rows: [] }), /the middle one moved -0\.4% against SPY\.$/);
  assert.match(W.groupsAnyway, /1\.5 in 100.*12 in 100.*4 in 100/);
  for (const t of [W.groupsAnyway, W.groupsMean, ...(["group", "none", "no list", "no prices"] as const).map((state) => W.movedSaid("ABC", { ...g, state }))]) assert.doesNotMatch(t, /NaN|undefined|Infinity|\bbuy\b|\bsell\b|\btheme\b|because/i);
});
