import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { expiryRows, loadImpliedMove, reportBefore, storedRow } from "./implied-move.server.ts";
import type { Chain, ChainContract, ChainSummary } from "./options-activity.ts";
import { AlpacaRefused } from "./outside/alpaca.ts";

const TODAY = "2026-12-02";
const NOW = new Date(`${TODAY}T15:00:00Z`);
const KEYS = { id: "test-id", secret: "test-secret" };

const c = (expiry: string, type: "C" | "P", strike: number, bid: number | null, ask: number | null, volume: number, openInterest: number | null = null): ChainContract => ({ id: `ACME${expiry.slice(2).replace(/-/g, "")}${type}${String(strike * 1000).padStart(8, "0")}`, expiry, type, strike, volume, openInterest, iv: null, bid, ask });
/** Four expiries (one already past). The price is 100; the 100 strike of the first expiry has no put quote. */
const chain = (oi: boolean): Chain => ({
  symbol: "ACME", spot: 101, asOf: "2026-12-02T14:45:00.000Z",
  contracts: [
    c("2026-11-27", "C", 100, 1, 1.2, 5),
    c("2026-12-04", "C", 100, 1.9, 2.1, 300, oi ? 1000 : null), c("2026-12-04", "P", 100, null, null, 100, oi ? 500 : null),
    c("2026-12-04", "C", 101, 1.4, 1.6, 200, oi ? 4000 : null), c("2026-12-04", "P", 101, 2.4, 2.6, 50, oi ? 100 : null),
    c("2026-12-04", "C", 110, 0.1, 0.2, 900, oi ? 50 : null),
    c("2026-12-11", "C", 100, 2.9, 3.1, 10, oi ? 10 : null), c("2026-12-11", "P", 100, 2.9, 3.1, 40, oi ? 30 : null),
    c("2026-12-18", "C", 100, 3.9, 4.1, 0, oi ? 0 : null), c("2026-12-18", "P", 100, 3.9, 4.1, 0, oi ? 0 : null),
    c("2026-12-24", "C", 100, 5, 5.2, 1), c("2026-12-24", "P", 100, 5, 5.2, 1),
  ],
});

test("rows: the nearest three expiries, the straddle at the nearest quoted strike, ratios, busiest strikes and earnings", () => {
  const rows = expiryRows(chain(true), 100, TODAY, { date: "2026-12-11", timing: "after the market closes" });
  assert.deepEqual(rows.map((r) => r.expiry), ["2026-12-04", "2026-12-11", "2026-12-18"], "a past expiry is left out; three at most");
  const [a, b, d] = rows;
  assert.deepEqual([a.strike, a.straddle, a.days], [101, 4, 2], "the 100 strike has no put quote, so the next nearest is used");
  assert.ok(Math.abs((a.move as number) - 0.04) < 1e-12 && a.dollars === 4);
  assert.deepEqual([a.callVolume, a.putVolume, a.putCallVolume], [1400, 150, 150 / 1400]);
  assert.deepEqual([a.callOi, a.putOi, a.putCallOi], [5050, 600, 600 / 5050]);
  assert.deepEqual(a.topOi.map((s) => [s.strike, s.total]), [[101, 4100], [100, 1500], [110, 50]]);
  assert.deepEqual(a.topVolume[0], { strike: 110, calls: 900, puts: 0, total: 900 });
  assert.deepEqual([b.straddle, b.move, b.putCallVolume], [6, 0.06, 4]);
  assert.deepEqual([a.earningsBefore, b.earningsBefore, d.earningsBefore], [false, false, true], "a report after the close on expiry day comes too late for that expiry");
  assert.deepEqual([d.putCallVolume, d.putCallOi, d.topOi.length, d.topVolume.length], [null, null, 0, 0], "no contracts traded: no ratio, not a division by zero");
  assert.equal(reportBefore({ date: "2026-12-11", timing: "before the market opens" }, "2026-12-11"), true);
  assert.equal(reportBefore(null, "2026-12-11"), null);

  const bare = expiryRows(chain(false), 100, TODAY, null);
  assert.deepEqual([bare[0].callOi, bare[0].putCallOi, bare[0].topOi.length, bare[0].earningsBefore], [null, null, 0, null], "a source without open interest shows none");
  assert.deepEqual(expiryRows(chain(true), Number.NaN, TODAY, null), []);
  assert.deepEqual(expiryRows({ ...chain(true), contracts: [] }, 100, TODAY, null), []);
  assert.doesNotMatch(JSON.stringify([rows, bare]), /NaN|undefined|Infinity/);
});

const summary = (over: Partial<ChainSummary> = {}): ChainSummary => ({
  symbol: "ACME", at: "2026-12-01T19:00:00.000Z", asOf: null, spot: 100, calls: 600, puts: 300, contracts: 40,
  largest: [{ id: "ACME261218C00100000", expiry: "2026-12-18", type: "C", strike: 100, volume: 500, openInterest: 2000, volOi: 0.25, iv: 0.4 }],
  move: { expiry: "2026-12-18", strike: 100, straddle: 8, move: 0.08, spot: 100 }, source: "cboe", ...over,
});

test("the stored summary gives one row, and none once its expiry has passed", () => {
  const r = storedRow(summary(), TODAY, { date: "2026-12-10", timing: null })!;
  assert.deepEqual([r.expiry, r.straddle, r.move, r.days, r.earningsBefore, r.putCallOi], ["2026-12-18", 8, 0.08, 16, true, null]);
  assert.equal(storedRow(summary(), "2026-12-19", null), null);
  assert.equal(storedRow(summary({ move: null }), TODAY, null), null);
});

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now()); create table estimates (id serial primary key, kind text, subject text, slot text, detail jsonb);");
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
  const put = (key: string, value: unknown) => pg.query("insert into kv (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value", [key, JSON.stringify(value)]);
  const get = async (key: string) => ((await pg.query("select value from kv where key = $1", [key])).rows[0] as { value: unknown } | undefined)?.value;
  return { sql, put, get, pg };
}

test("the loader: one chain read an hour through the existing reader, with the earnings date from the stored outlook", async () => {
  const m = await memory();
  await m.put("earnings-outlook:ACME", { at: "2026-12-02T10:00:00Z", quarters: [], next: { symbol: "ACME", date: "2026-12-10", timing: "before the market opens", fiscalQuarter: "Nov 2026", consensus: 1 } });
  await m.pg.query("insert into estimates (kind, subject, slot, detail) values ('options-day', 'occ', '2026-12-01', $1::jsonb)", [JSON.stringify({ day: "2026-12-01", v: { ACME: [800, 200], ZZZ: [1, 1] } })]);
  let reads = 0;
  const deps = { sql: m.sql, keys: KEYS, chain: async () => (reads++, { chain: chain(false), truncated: false }) };
  const v = await loadImpliedMove("acme", 100, NOW, deps);
  assert.deepEqual([v.status, v.source, v.price, v.priceFrom, v.rows.length, v.readAt], ["live", "alpaca", 100, "page", 3, "2026-12-02T14:45:00.000Z"]);
  assert.deepEqual(v.rows.map((r) => r.earningsBefore), [false, true, true]);
  assert.deepEqual(v.earnings, { date: "2026-12-10", timing: "before the market opens" });
  assert.deepEqual(v.day, { day: "2026-12-01", calls: 800, puts: 200, putCall: 0.25 });
  assert.ok(v.notes.some((n) => /no open interest/.test(n)));
  const kept = (await m.get("implied-move:ACME")) as { chain: Chain };
  assert.deepEqual([...new Set(kept.chain.contracts.map((x) => x.expiry))], ["2026-12-04", "2026-12-11", "2026-12-18"], "only the three nearest expiries are kept");

  // NOW is inside the stock session, so the stored chain is reused ten minutes, not an hour (feed audit 2026-12-05).
  const again = await loadImpliedMove("ACME", null, new Date(NOW.getTime() + 5 * 60_000), deps);
  assert.equal(reads, 1, "kept ten minutes in the session");
  assert.deepEqual([again.priceFrom, again.price, again.rows[0].strike], ["chain", 101, 101], "without a page price the chain's own price is used");
  await loadImpliedMove("ACME", 100, new Date(NOW.getTime() + 11 * 60_000), deps);
  assert.equal(reads, 2, "read again after ten minutes in the session");
  assert.doesNotMatch(JSON.stringify([v, again]), /NaN|undefined|Invalid Date/);
});

test("a refusal writes the collector's pause, the card gives the retry time, and nothing is asked while paused", async () => {
  const m = await memory();
  await m.put("options-chains", { ACME: summary() });
  await m.put("options-refusals", { "cdn.cboe.com": { status: 403, at: "2026-12-01T20:00:00.000Z" } });
  let reads = 0;
  const deps = { sql: m.sql, keys: KEYS, chain: async () => { reads++; throw new AlpacaRefused(429); } };
  const v = await loadImpliedMove("ACME", 100, NOW, deps);
  assert.equal(v.retryAt, new Date(NOW.getTime() + 3600_000).toISOString(), "an hour after a 429, as the collector does");
  assert.deepEqual((await m.get("options-alpaca-pause")) as object, { status: 429, at: NOW.toISOString(), until: v.retryAt });
  assert.deepEqual([v.status, v.source, v.rows.length, v.rows[0].move, v.largest.length], ["stored", "cboe", 1, 0.08, 1], "the stored summary is shown instead");
  assert.ok(v.notes.some((n) => /turned the request down/.test(n)) && v.notes.some((n) => /Cboe\) refused a request on 2026-12-01/.test(n)));
  assert.deepEqual(v.day, { day: "2026-12-01", calls: 600, puts: 300, putCall: 0.5 });
  const paused = await loadImpliedMove("ACME", 100, new Date(NOW.getTime() + 10 * 60_000), deps);
  assert.equal(reads, 1, "nothing asked while paused");
  assert.equal(paused.retryAt, v.retryAt);
  await loadImpliedMove("ACME", 100, new Date(NOW.getTime() + 61 * 60_000), deps);
  assert.equal(reads, 2, "asked again once the pause has run out");
});

test("no keys, no chain, bad input: the card says what it has and never throws", async () => {
  const m = await memory();
  await m.pg.query("insert into estimates (kind, subject, slot, detail) values ('options-day', 'occ', '2026-12-01', $1::jsonb)", [JSON.stringify({ v: { ACME: [10, 0] } })]);
  let reads = 0;
  const chainFn = async () => (reads++, null);
  const none = await loadImpliedMove("ACME", 100, NOW, { sql: m.sql, keys: null, chain: chainFn });
  assert.equal(reads, 0, "nothing asked without keys");
  assert.deepEqual([none.status, none.rows.length, none.day?.putCall, none.retryAt], ["stored", 0, 0, null]);
  assert.ok(none.notes.some((n) => /not connected/.test(n)) && none.notes.some((n) => /no straddle to show/.test(n)));
  const empty = await loadImpliedMove("ZZZ", 100, NOW, { sql: m.sql, keys: KEYS, chain: chainFn });
  assert.deepEqual([empty.status, reads], ["none", 1]);
  assert.ok(empty.notes.some((n) => /lists no options/.test(n)));
  await loadImpliedMove("ZZZ", 100, new Date(NOW.getTime() + 60_000), { sql: m.sql, keys: KEYS, chain: chainFn });
  assert.equal(reads, 1, "an empty answer is also kept an hour");
  const failed = await loadImpliedMove("QQQ", 100, NOW, { sql: m.sql, keys: KEYS, chain: async () => { throw new Error("timeout"); } });
  assert.ok(failed.notes.some((n) => /did not answer/.test(n)));
  assert.equal(await m.get("options-alpaca-pause"), undefined, "a plain failure is not a refusal");
  const bad = await loadImpliedMove("BTC-USD", Number.NaN, NOW, { sql: m.sql, keys: KEYS, chain: chainFn });
  assert.deepEqual([bad.status, bad.price], ["none", null]);
  const noStore = await loadImpliedMove("ACME", 100, NOW, { sql: null, keys: KEYS, chain: chainFn });
  assert.match(noStore.notes[0], /nothing was asked/);
  assert.equal(reads, 1);
  assert.doesNotMatch(JSON.stringify([none, empty, failed, bad, noStore]), /NaN|undefined|Invalid Date/);
});
