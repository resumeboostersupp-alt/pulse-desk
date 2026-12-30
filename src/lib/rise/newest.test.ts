// rise8c: "Its big one-day rises" to the newest session, and the same answer as the Spikes list, on made-up stores shaped as on the site.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { isMaker } from "../cause/drug-words.ts";
import { migratedDb } from "../test-pglite.ts";
import { spikeAt } from "../volume.ts";
import { sessionNumber } from "./bars.ts";
import { TO } from "./beside-days.ts";
import { besideRises, forgetKept, studied, studyListTo } from "./beside.server.ts";
import * as W from "./beside-words.ts";
import { closesOf } from "./in-falls.server.ts";
import * as V from "./movers.server.ts";
import { closesToNewest } from "./newest.server.ts";

const days: string[] = [];
for (let t = Date.parse(TO) - 100 * 86_400_000; days.length < 80; t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10), y = new Date(t - 86_400_000).toISOString().slice(0, 10); if (sessionNumber(d) > sessionNumber(y)) days.push(d); }
const T = days.length, day = days[T - 1], OLD = days.findIndex((d) => d > TO) - 5; // the long history ends some sessions before the study does
assert.ok(T - 1 - OLD > 10 && day > TO);
const names = await V.listed(), { universe } = await import("../universe-data.ts"), plain = [...names.keys()].filter((s) => /^[A-Z]+$/.test(s) && !studied().has(s) && s !== "SPY");
const drug = new Set(universe.markets.filter((m) => isMaker(m.sec, m.ind)).map((m) => m.s)), X = plain.find((s) => !drug.has(s))!, MAKER = plain.find((s) => drug.has(s))!, rest = plain.filter((s) => s !== X && s !== MAKER), LIKE = rest.slice(0, 20);
type Kind = { closes: number[]; vol?: (t: number) => number; scale?: number };
const jump = (g: number, at = T - 1) => days.map((_, t) => (40 + (t % 3) * 0.2) * (t >= at ? 1 + g : 1));

async function world(o: { x: Kind; maker?: Kind }) {
  const sql = await migratedDb(), { writePacks } = await import("../screener-every.server.ts");
  const stock = async (s: string, k: Kind) => {
    const v = k.vol ?? ((t: number) => (t === T - 1 ? 5e6 : 1e6)), c = k.closes.slice(0, OLD), d = days.slice(0, OLD);
    await sql.query("insert into marketstack_bars (symbol, first_day, last_day, n, body) values ($1, $2::date, $3::date, $4, decode($5, 'base64'))", [s, d[0], d[OLD - 1], OLD, gzipSync(JSON.stringify({ symbol: s, d, o: c, h: c, l: c, c, vol: d.map((_, t) => v(t)), sf: d.map(() => 1), adj: c })).toString("base64")]);
    await sql.query("insert into closes_daily (symbol, day, close, source) select $1, x.d::date, x.c, 'test' from unnest($2::text[], $3::float8[]) as x(d, c)", [s, days, k.closes.map((p) => p * (k.scale ?? 1))]);
    await writePacks(sql, [{ symbol: s, longRead: null, reseed: false, pack: { d: days.slice(OLD), c: k.closes.slice(OLD).map((p) => p * (k.scale ?? 1)), v: days.slice(OLD).map((_, i) => v(OLD + i)) } }]);
  };
  await stock("SPY", { closes: days.map(() => 500) }); await stock(X, o.x); if (o.maker) await stock(MAKER, o.maker);
  await sql.query("insert into closes_daily (symbol, day, close, source) select s, d::date, case when d = $3 and s = any($4::text[]) then 54 else 50 end, 'test' from unnest($1::text[]) s cross join unnest($2::text[]) d", [[...names.keys()].filter((n) => n !== X && n !== MAKER && n !== "SPY"), days.slice(-2), day, LIKE]);
  const s = [X, ...rest];
  await sql.query("insert into like_movers (to_day, stocks, body) values ($1::date, $2, decode($3, 'base64'))", [days[T - 4], s.length, gzipSync(JSON.stringify({ s, f: "0" + "2".repeat(rest.length), l: "1".repeat(s.length), m: s.map((_, i) => (i ? [] : LIKE.map((__, j) => j + 1))) })).toString("base64")]);
  for (const [i, n] of [X, MAKER].entries()) { await sql.query("insert into securities (security_id, kind, name, exchange, cik, active, first_seen, last_seen) values ($1, 's', 'A Company', 'Q', $2, true, '2019-01-01', '2026-12-30')", [`US-${i}`, `00${i + 5}`]); await sql.query("insert into security_ids (security_id, scheme, value, valid_from) values ($1, 'yahoo', $2, '2019-01-01')", [`US-${i}`, n]); await sql.query("insert into filing_companies (cik, symbol) values ($1, $2)", [`${i + 5}`, n]); await sql.query("insert into sec_filings (cik, accession, form, filed, items) values ($1, $2, '8-K', '2020-02-03', '2.02')", [`00${i + 5}`, `0000000005-20-00000${i}`]); }
  V.forgetMovers(); forgetKept();
  return sql;
}
const indexTo = (sql: Awaited<ReturnType<typeof migratedDb>>, lastDay: string, due: unknown[] = []) => sql.query("insert into kv (key, value, at) values ('filings-new', $1::jsonb, now()) on conflict (key) do update set value = excluded.value", [JSON.stringify({ lastDay, due })]);

test("the list reaches the newest session and agrees with the Spikes list on the same stock and day", async () => {
  const closes = jump(0.2), sql = await world({ x: { closes }, maker: { closes: jump(0.3) } });
  assert.equal((await closesOf(sql, X))?.d.at(-1), days[OLD - 1], "the long history alone ends early");
  await indexTo(sql, day);
  const r = (await besideRises(sql, X))!;
  assert.deepEqual([r.to, r.studyTo, r.rows.map((x) => x.day), r.apart, r.doubted], [day, studyListTo(), [day], false, []]);
  // the Spikes list: the scan's figure for the day, and its "the stocks that moved with it"
  const spike = spikeAt(closes.map((c, t) => ({ c, h: c * 1.01, l: c * 0.99, v: t === T - 1 ? 5e6 : 1e6 })), T - 1)!; assert.ok(Math.abs(r.rows[0].gain - spike.ret1) < 1e-9);
  for (const asked of [day, null]) { const m = await V.movedWith(sql, X, asked); assert.deepEqual([m.day, m.state, m.rose], [day, "group", 20]); }
  assert.ok(r.rows[0].found.includes(W.ALIKE)); assert.equal(r.rows[0].not, "h", "the index was read for the day, the company's own list was not");
  // a company of drugs or devices: that part is not looked up for a newer day, and no list holds its like movers
  const d = (await besideRises(sql, MAKER))!; assert.equal(d.rows[0].not, "htd"); assert.equal((await V.movedWith(sql, MAKER, day)).state, "no list"); assert.ok(d.maker && !d.rows[0].found.includes(W.ALIKE));
  // how far the filings were read
  const not = async () => (await besideRises(sql, X))!.rows[0].not;
  await indexTo(sql, days[T - 2]); assert.equal(await not(), "f"); await indexTo(sql, day, [{ c: "5" }]); assert.equal(await not(), "f", "a paper of the company is still to be fetched");
  await sql.query("update filing_companies set lists1_at = ($1::date + 2)::timestamptz where cik = '5'", [day]); assert.equal(await not(), "");
  await sql.query("delete from like_movers"); V.forgetMovers(); assert.equal(await not(), "t"); assert.equal((await V.movedWith(sql, X, day)).state, "no list");
});

test("a newer day meets the old checks: a step without trading or the size of a named split is left out and said; two share bases are never joined", async () => {
  const quiet = await world({ x: { closes: jump(0.7), vol: () => 1e6 } }), q = (await besideRises(quiet, X))!; assert.deepEqual([q.rows.length, q.doubted], [0, [day]]);
  const busy = await world({ x: { closes: jump(0.7) } }); assert.deepEqual((await besideRises(busy, X))!.rows.map((r) => r.day), [day], "with trading behind it");
  const split = await world({ x: { closes: jump(0.25) } }); await split.query("insert into price_adjustments (symbol, effective, factor) values ($1, $2::date, 1.25)", [X, day]); const s = (await besideRises(split, X))!; assert.deepEqual([s.rows.length, s.doubted], [0, [day]]);
  const other = await world({ x: { closes: jump(0.2), scale: 0.5 } }), o = (await besideRises(other, X))!; assert.deepEqual([o.rows.length, o.to, o.apart], [0, days[OLD - 1], true]);
  // a new day at a share basis nobody named may not cut the old ones off
  const cut = await world({ x: { closes: jump(3.7), vol: (t) => (t === T - 1 ? 1e6 / 4.7 : 1e6) } }), c = (await closesToNewest(cut, X))!; assert.deepEqual([c.d, c.apart], [(await closesOf(cut, X))!.d, true]);
});

test("a rise in the study's last sessions, where its list holds none of any stock, is looked up too", async () => {
  const at = days.findIndex((d) => d > studyListTo()) + 1; assert.ok(at > OLD && days[at] <= TO);
  const sql = await world({ x: { closes: jump(0.2, at), vol: (t) => (t === at ? 5e6 : 1e6) } }); assert.deepEqual((await besideRises(sql, X))!.rows.map((r) => r.day), [days[at]]);
});

test("the words for a newer day", () => {
  assert.equal(W.notYet(""), null); assert.equal(W.notYet("td"), "Not looked up for this day: the stocks that usually move like it and the FDA's decisions and trial results.");
  assert.equal(W.foundSoFar({ found: "", not: "f" }), "Nothing found in what we could look up."); assert.equal(W.foundSoFar({ found: "", not: "t" }), W.NONE); assert.equal(W.foundSoFar({ found: "r", not: "f" }), "Company results.");
  const r = { day, gain: 0.2 }; assert.match(W.saidOf("ABC", [{ ...r, found: "", not: "f" }]), /has not been looked up yet/); assert.equal(W.saidOf("ABC", [{ ...r, found: "", not: "f" }, { ...r, found: "r" }]), "We found something beside the one rise we could look up.");
  const said = W.newerSaid("ABC", { to: day, studyTo: TO, doubted: [day], apart: true }, (d) => d); assert.match(said, /not in the counts.*second look.*do not fit/); assert.doesNotMatch(said, /undefined|\bbuy\b|\bsell\b/);
});
