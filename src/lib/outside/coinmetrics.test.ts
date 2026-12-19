// Coin Metrics Community (sources2 round 2, 2026-12-19): the parser and summary on a stored real answer (bitcoin and
// ether, 2026-11-05 to 2026-12-18), the loader through the reader framework with a fake fetch, and the as-of store's
// vintage rule in PGLite with the real migration. No network.
//   node --experimental-strip-types --test src/lib/outside/coinmetrics.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, memory } from "../__fixtures__/free-feeds/kit.ts";
import { CM_HOST, CM_METRICS, cmAsOfRows, cmUrl, mergeCm, mvrvWords, parseCmPage, summarizeCm } from "./coinmetrics.ts";
import { CM_KEY, collectCoinMetrics, keptOnchain, loadCoinMetrics, readOutsideAsOf, writeOutsideAsOf } from "../sources2.server.ts";
import { refusedHost } from "../ingest/refused-hosts.ts";
import { ruleFor } from "../feed-classes.ts";
import { feedMaxAgeHours } from "../source-watch.ts";
import { CONNECTIONS } from "../connections.ts";
import { DATASETS } from "../data-status/registry.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { S3_JOBS } from "../sources3.server.ts";

const RAW = readFileSync(new URL("../__fixtures__/sources2/coinmetrics-btc-eth-2026-11-05.json", import.meta.url), "utf8");
const JSON_ = JSON.parse(RAW);
const NOW = Date.parse("2026-12-19T12:00:00Z");
const MIGRATION = readFileSync(new URL("../../../migrations/0280_outside_asof.sql", import.meta.url), "utf8");

const run = (sql: unknown, text: string) => (sql as (s: TemplateStringsArray) => Promise<Array<Record<string, unknown>>>)(Object.assign([text], { raw: [text] }) as unknown as TemplateStringsArray);
async function migrate(sql: unknown) {
  const body = MIGRATION.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  for (const stmt of body.split(";").map((x) => x.trim()).filter(Boolean)) if (!/^revoke/i.test(stmt)) await run(sql, stmt);
}

test("parse: every day of the stored answer for both coins, numbers from Coin Metrics' strings", () => {
  const { rows, next } = parseCmPage(JSON_);
  assert.equal(next, null);
  assert.equal(rows.length, 88);
  assert.equal(rows.filter((r) => r.asset === "BTC").length, 44);
  const eth = rows.find((r) => r.asset === "ETH" && r.day === "2026-12-18")!;
  assert.ok(Math.abs(eth.mvrv! - 0.81045914514326915) < 1e-12);
  assert.ok(Math.abs(eth.inUsd! - 376306090.4072628) < 1e-3);
  assert.ok(Math.abs(eth.outUsd! - 355453821.13753796) < 1e-3);
  assert.ok(eth.exSupply! > 1e7 && eth.exSupply! < eth.supply!);
  // Status fields ("FlowInExUSD-status": "flash") and unknown assets are ignored; a junk row is dropped.
  assert.deepEqual(parseCmPage({ data: [{ asset: "doge", time: "2026-12-18T00:00:00Z" }, { asset: "btc", time: "bad" }] }).rows, []);
  assert.deepEqual(parseCmPage(null).rows, []);
});

test("summary: net dollars off exchanges over 7 and 30 days, coins on exchanges, MVRV a month apart", () => {
  const rows = mergeCm(parseCmPage(JSON_).rows);
  const btc = summarizeCm(rows, "BTC")!;
  const list = rows.filter((r) => r.asset === "BTC");
  const last7 = list.slice(-7);
  const want7 = last7.reduce((a, r) => a + (r.outUsd! - r.inUsd!), 0);
  assert.equal(btc.day, "2026-12-18");
  assert.ok(Math.abs(btc.netOff7! - want7) < 1e-3);
  assert.ok(btc.netOff30 != null);
  assert.ok(btc.exSupplyShare! > 0 && btc.exSupplyShare! < 0.2);
  assert.equal(btc.mvrvMonthAgo, list[list.length - 31].mvrv);
  assert.ok(btc.activeChange != null && Math.abs(btc.activeChange) < 1);
  // A newest day without its flows yet is passed over for the newest whole day.
  const partial = [...rows, { ...list[list.length - 1], day: "2026-12-19", inUsd: null, outUsd: null }];
  assert.equal(summarizeCm(partial, "BTC")!.day, "2026-12-18");
  assert.equal(summarizeCm([], "ETH"), null);
});

test("as-of rows: one per coin, day and metric with a value, timed at the start of the UTC day", () => {
  const rows = parseCmPage(JSON_).rows;
  const out = cmAsOfRows(rows);
  const metrics = Object.keys(CM_METRICS).length;
  assert.ok(out.length <= rows.length * metrics && out.length >= rows.length * (metrics - 1));
  assert.ok(out.every((r) => r.series.startsWith("coinmetrics:") && /T00:00:00\.000Z$/.test(r.asOf)));
});

test("words: MVRV is described, never called a buy or sell", () => {
  for (const x of [null, 0.8, 1.2, 2, 3.4]) assert.doesNotMatch(mvrvWords(x), /\b(buy|sell)\b/i);
  assert.match(mvrvWords(0.8), /under what holders paid/);
});

test("loader: one request to the one host, kept; a refusal is kept and not retried", async () => {
  const sql = await memory();
  const ok = fakeFetch([[/community-api\.coinmetrics\.io\/v4\/timeseries\/asset-metrics/, RAW]]);
  const v = await loadCoinMetrics({ fetch: ok.fetch, sql, now: NOW });
  assert.equal(ok.calls.length, 1);
  assert.equal(new URL(ok.calls[0].url).host, CM_HOST);
  assert.equal(ok.calls[0].url, cmUrl(NOW));
  assert.equal(v.data?.rows.length, 88);
  const kept = await keptOnchain({ sql, now: NOW + 60_000, fetch: fakeFetch([]).fetch });
  assert.equal(kept.data?.btc?.day, "2026-12-18");
  const refuse = fakeFetch([[/coinmetrics/, () => new Response("no", { status: 429 })]]);
  const r = await loadCoinMetrics({ fetch: refuse.fetch, sql, now: NOW + 25 * 3600_000 });
  assert.equal(r.data?.rows.length, 88, "the last good copy stays");
  const after = fakeFetch([[/coinmetrics/, RAW]]);
  await loadCoinMetrics({ fetch: after.fetch, sql, now: NOW + 26 * 3600_000 });
  assert.equal(after.calls.length, 0, "paused after the refusal");
  assert.equal(refusedHost(CM_HOST), null);
});

test("as-of store: vintages only when a value changes, and a cut-off sees only what was known by then", async () => {
  const sql = await memory();
  await migrate(sql);
  const rows = cmAsOfRows(parseCmPage(JSON_).rows);
  const t1 = "2026-12-19T03:00:00.000Z";
  assert.equal(await writeOutsideAsOf(sql, rows, t1), rows.length);
  assert.equal(await writeOutsideAsOf(sql, rows, "2026-12-20T03:00:00.000Z"), 0, "the same values are not written again");
  const target = rows.find((r) => r.series === "coinmetrics:FlowInExUSD" && r.id === "BTC" && r.asOf.startsWith("2026-12-17"))!;
  const t3 = "2026-12-21T03:00:00.000Z";
  assert.equal(await writeOutsideAsOf(sql, [{ ...target, value: target.value * 1.1 }], t3), 1, "a revised day is a new vintage");
  const pick = async (before: string) => (await readOutsideAsOf(sql, { before, series: "coinmetrics:FlowInExUSD", ids: ["btc"] })).find((r) => r.asOf.startsWith("2026-12-17"))!;
  assert.equal((await pick("2026-12-20T00:00:00Z")).value, target.value, "before the revision: the first value");
  assert.ok(Math.abs((await pick("2026-12-22T00:00:00Z")).value - target.value * 1.1) < 1e-6, "after it: the revised value");
  assert.equal((await readOutsideAsOf(sql, { before: "2026-12-19T00:00:00Z" })).length, 0, "nothing was known before the first read");
});

test("collector job: a fresh read writes the store; a store-only call asks nothing", async () => {
  const sql = await memory();
  await migrate(sql);
  const none = fakeFetch([]);
  await collectCoinMetrics({ fetch: none.fetch, sql, now: NOW, storeOnly: true });
  assert.equal(none.calls.length, 0);
  const ok = fakeFetch([[/coinmetrics/, RAW]]);
  await collectCoinMetrics({ fetch: ok.fetch, sql, now: NOW });
  const [{ n }] = await run(sql, "select count(*)::int as n from outside_asof");
  assert.ok(Number(n) > 600);
});

test("wiring: feed rule, age limit, connection, Data status row, lane host, collector job", () => {
  assert.ok(ruleFor(CM_KEY));
  assert.equal(feedMaxAgeHours(CM_KEY), 72);
  assert.ok(CONNECTIONS.some((c) => c.host === CM_HOST));
  assert.ok(DATASETS.some((d) => d.tables.includes("outside_asof")));
  assert.ok(STEP_PLAN["more keyless feeds"].hosts.includes(CM_HOST));
  assert.ok(S3_JOBS.some((j) => j.name === "Coin Metrics on-chain"));
});
