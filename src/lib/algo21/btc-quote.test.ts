// algo21 item 1: the Bitcoin 15-minute chance against Kalshi's stored quote, walked on made-up rows only: 499, 500 and 501
// pairs, ties, gaps, a pair with no result, the switch, and the one read. In-memory Postgres, injected clocks, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { finishOnce, type OnceCell } from "../algo11/cells.ts";
import { iso, spied, store, stream, type Row } from "../algo11/made-up.ts";
import { quoteCell, quoteLine, quotePairs, quoteTest as Q, type QuoteRow } from "./btc-quote.ts";

aliasImports();
const { algo11Looks } = await import("../algo11/looks.server.ts");
const { readQuoteLine } = await import("./btc-quote.server.ts");
const { judgesOn, setJudge, SWITCH_KEY } = await import("./switch.server.ts");
globalThis.fetch = (async (input: unknown) => { throw new Error(`no network in this test (asked ${String(input)})`); }) as typeof fetch;

const T0 = Date.parse("2026-12-27T00:00:00Z"), Q15 = 900_000, NOW = Date.parse("2027-01-06T12:00:00Z");
const tick = (i: number) => `KXBTC15M-W${String(i).padStart(4, "0")}-15`;
type Said = { p: number; q: number; yes: boolean };
/** Our chance is the sharper one (`good`), or the exchange's is. */
const said = (good: boolean) => { const r = stream(7); return (): Said => { const yes = r() < 0.5, near = 0.7 + 0.1 * r(), far = 0.52 + 0.05 * r(), [a, b] = good ? [near, far] : [far, near]; return { p: yes ? a : 1 - a, q: yes ? b : 1 - b, yes }; }; };
/** Window i: its row, and (as the site stores it) the result of the window before it. */
function rowsFor(n: number, f: (i: number) => Said, more: (i: number) => { kx?: Record<string, unknown> | null; skip?: boolean; noResult?: boolean; siteWrong?: boolean } = () => ({})): Row[] {
  const out: Row[] = [];
  let last: { t: string; yes: boolean } | null = null;
  for (let i = 0; i <= n; i++) {
    const open = T0 + i * Q15, made = open + 300_000, s = f(i), m = more(i);
    if (m.skip) continue;
    const kx = i === n ? null : m.kx === null ? null : { ticker: tick(i), up: true, bid: Math.round((s.q - 0.01) * 1e4) / 1e4, ask: Math.round((s.q + 0.01) * 1e4) / 1e4, last: 0.5, at: iso(made + 2000), ...m.kx };
    out.push({ kind: "btc15", subject: "BTC", slot: iso(open), made_at: iso(made), due_at: iso(open + Q15), quoted: Math.max(s.p, 1 - s.p), hit: i === n ? null : true, outcome: i === n ? null : { close: 1, above: m.siteWrong ? !s.yes : s.yes, inRange: true },
      detail: { side: s.p >= 0.5 ? "above" : "below", pAbove: s.p, kxV: Q.version, kx, ...(kx ? {} : { kxWhy: "request failed: 429" }), kxPast: last ? [{ ticker: last.t, result: last.yes ? "yes" : "no" }] : [] } });
    last = kx && !m.noResult ? { t: tick(i), yes: s.yes } : null;
  }
  return out;
}
const entry = async (sql: Sql, now = NOW, dry = false) => (await algo11Looks(sql, now, { only: Q.registerId, dry })).entries[0];
const kept = (e: { look: unknown }) => e.look as { date: string; cell: OnceCell; also: Record<string, never> } | null;
const readsResult = (q: string) => /as result|as yes|\byes\b(?! is not null)(?!', 'no')|outcome/.test(q.replace(/in \('yes', 'no'\)/g, "")) || /select id as t, yes/.test(q);

test("the rule is the entry's own words", () => {
  const e = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries.find((x) => x.id === Q.registerId)!;
  const all = JSON.stringify(e);
  assert.match(all, /500 paired rows/); assert.match(all, /2027-06-30/); assert.match(all, /120 s/); assert.match(all, /lag 4/);
});

test("499 pairs stay shut, the 500th opens it, it reads once, and 501 reads the same 500", async () => {
  const sql = await migratedDb(), f = said(true), all = Array.from({ length: 503 }, () => f());
  await store(sql, rowsFor(499, (i) => all[i]));
  await setJudge(sql, Q.registerId, true);
  const { spy, asked } = spied(sql);
  const e = await entry(spy);
  assert.deepEqual([e.counts.units, e.counts.graded, e.gate.open, e.look], [499, 499, false, null]);
  assert.match(e.gate.why, /counts only until 500 pairs with a result \(499 so far\) or 2027-07-01/);
  assert.ok(asked.length > 1 && !asked.some(readsResult), "no statement selects how a window ended");
  const at500 = await migratedDb(), at501 = await migratedDb();
  for (const [db, n] of [[at500, 500], [at501, 501]] as const) { await store(db, rowsFor(n, (i) => all[i])); await setJudge(db, Q.registerId, true); }
  assert.equal((await entry(at500, NOW, true)).look, null, "dry reads nothing");
  const a = kept(await entry(at500))!, b = kept(await entry(at501))!;
  assert.deepEqual([a.cell.rows, a.cell.enough, a.cell.barsOk, finishOnce(a.cell, []).verdict], [500, true, true, "PASSES"], JSON.stringify(a.cell));
  assert.deepEqual(b.cell, a.cell, "the first 500 in time order, whenever it is read");
  // Once: rows that arrive later change nothing.
  await at500.query(`update estimates set detail = jsonb_set(detail, '{pAbove}', '0.5')`);
  assert.deepEqual(kept(await entry(at500, NOW + 86_400_000))!.cell, a.cell);
  assert.doesNotMatch(JSON.stringify([a, b]), /NaN|Infinity/);
  assert.equal(finishOnce(a.cell, Array(3000).fill(1)).verdict === "PASSES", (a.cell.p ?? 1) * 3001 <= 0.05, "the whole register still decides");
});

test("the switch: off it counts past 500 and reads nothing; only a listed judge can be switched; off again keeps the answer", async () => {
  const sql = await migratedDb();
  await store(sql, rowsFor(510, said(true)));
  const { spy, asked } = spied(sql);
  const off = await entry(spy);
  assert.deepEqual([off.counts.graded, off.gate.open, off.look], [510, false, null]);
  assert.match(off.gate.why, /switched off/);
  assert.ok(!asked.some(readsResult));
  assert.equal((await sql`select 1 from kv where key like 'algo7-look:%'`).length, 0);
  assert.equal((await setJudge(sql, "2026-12-12-m5-btc15-forward", true)).ok, false);
  assert.equal((await setJudge(sql, null, true)).ok, false);
  assert.equal((await setJudge(sql, Q.registerId, true)).ok, true);
  assert.deepEqual([...(await judgesOn(sql))], [Q.registerId]);
  assert.ok(kept(await entry(sql)));
  await setJudge(sql, Q.registerId, false);
  assert.deepEqual([(await sql<{ value: { ids: string[] } }>`select value from kv where key = ${SWITCH_KEY}`)[0].value.ids, kept(await entry(sql))!.cell.rows], [[], 500]);
});

test("gaps, a pair with no result and unusable quotes are left out and counted, and the read is still 500", async () => {
  const sql = await migratedDb();
  const bad: Record<number, Parameters<typeof rowsFor>[2] extends ((i: number) => infer R) | undefined ? R : never> = {
    3: { noResult: true }, 9: { skip: true }, 10: { skip: true }, 20: { kx: null }, 21: { kx: { up: false } }, 22: { kx: { at: iso(T0 + 22 * Q15 + 300_000 + 121_000) } }, 23: { kx: { at: iso(T0 + 23 * Q15 + 300_000 + 120_000) } }, 24: { kx: { bid: null, ask: null, last: null } }, 25: { siteWrong: true },
  };
  await store(sql, rowsFor(509, said(true), (i) => bad[i] ?? {}));
  await setJudge(sql, Q.registerId, true);
  // 509 windows: 2 never written, 4 left out, 1 without a result, and each window before a missing or quoteless one still has its result where a later row lists it.
  const before = await entry(sql);
  assert.equal(before.counts.units, 503);
  assert.match(String(before.counts.note), /no quote 2, not an up question 1, quote too far in time 1, no usable price in the quote 1/);
  const k = kept(before)!, also = k.also as unknown as { paired: number; leftOut: Record<string, number>; gaps: number; resultsDiffer: { compared: number; share: number }; requestFailures: Record<string, number>; missFlat: number };
  assert.equal(k.cell.rows, 500);
  assert.equal(also.leftOut["no result of the exchange"], before.counts.units - before.counts.graded);
  assert.ok(also.leftOut["no result of the exchange"] >= 1 && also.gaps >= 2);
  assert.deepEqual([also.resultsDiffer.compared, also.resultsDiffer.share, also.requestFailures], [500, 0.002, { "request failed: 429": 2 }]);
});

test("a result that only the stored results hold counts, and a later row's word wins over it", async () => {
  const sql = await migratedDb();
  const f = said(true), all = Array.from({ length: 501 }, () => f());
  await store(sql, rowsFor(500, (i) => all[i], (i) => (i === 40 ? { noResult: true } : {})));
  assert.equal((await entry(sql)).counts.graded, 499);
  await sql`insert into bet_results (venue, id, yes) values ('kalshi', ${tick(40)}, ${all[40].yes}), ('kalshi', ${tick(41)}, ${!all[41].yes})`;
  await setJudge(sql, Q.registerId, true);
  const k = kept(await entry(sql))!, whole = await migratedDb();
  await store(whole, rowsFor(500, (i) => all[i])); await setJudge(whole, Q.registerId, true);
  assert.deepEqual(k.cell, kept(await entry(whole))!.cell);
});

test("the exchange better, no difference on ties, and too few when the last day is over", async () => {
  const sql = await migratedDb();
  await store(sql, rowsFor(500, said(false))); await setJudge(sql, Q.registerId, true);
  const worse = kept(await entry(sql))!;
  assert.equal(finishOnce(worse.cell, []).verdict, "THE EXCHANGE BETTER");
  const row = (i: number, p: number, q: number, yes: boolean | null): QuoteRow => ({ slot: iso(T0 + i * Q15), made: T0 + i * Q15, pAbove: p, kx: { ticker: tick(i), up: true, bid: null, ask: null, last: q, at: iso(T0 + i * Q15) }, yes });
  const ties = quoteCell(quotePairs(Array.from({ length: 500 }, (_, i) => row(i, 0.6, 0.6, i % 2 === 0))).pairs);
  assert.deepEqual([ties.rows, ties.meanD, ties.t, ties.p, finishOnce(ties, []).verdict], [500, 0, null, null, "NO DIFFERENCE"]);
  const twice = quotePairs([row(1, 0.6, 0.5, true), row(1, 0.7, 0.5, true)]);
  assert.deepEqual([twice.pairs.length, twice.leftOut], [1, { "a second row of the window": 1 }]);
  const few = await migratedDb();
  await store(few, rowsFor(60, said(true))); await setJudge(few, Q.registerId, true);
  assert.equal((await entry(few, Date.parse("2027-06-30T23:00:00Z"))).look, null);
  assert.equal(finishOnce(kept(await entry(few, Date.parse("2027-07-01T01:00:00Z")))!.cell, []).verdict, "TOO FEW TO TELL");
});

test("the card: a count until the read, then the answer with its count; a lead is not a pass before the last step", async () => {
  const sql = await migratedDb();
  await store(sql, rowsFor(500, said(true)));
  const { spy, asked } = spied(sql);
  assert.equal((await readQuoteLine(spy, async () => null)).line, "Untested against the exchange price: 500 of 500 windows collected.");
  assert.ok(!asked.some(readsResult));
  await setJudge(sql, Q.registerId, true); await entry(sql);
  assert.match((await readQuoteLine(sql, async () => "running")).line, /on 500 windows: the estimate was ahead, but .* not a pass \(miss score 0\.\d{4}/);
  assert.match((await readQuoteLine(sql, async () => "passed")).line, /the estimate was the better forecast/);
  assert.match((await readQuoteLine(sql, async () => "did not pass")).line, /did not hold up/);
  const cell = { rows: 500, dueDays: 9, meanD: -0.01, t: -3, z: null, halves: [], p: 0.99, enough: true, barsOk: false, otherwise: "THE EXCHANGE BETTER" };
  assert.match(quoteLine(500, { date: "", cell, also: { missOurs: 0.2, missExchange: 0.19 } }, null).line, /Kalshi's price was the better forecast \(miss score 0\.2000 for the estimate, 0\.1900 for Kalshi/);
  assert.match(quoteLine(9, { date: "", cell: { ...cell, rows: 9, enough: false } }, null).line, /too few to tell, 9 windows/);
});
