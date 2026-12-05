import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, fixtureText, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadChicagoFed, loadEconomyExtras, loadEiaWeekly, loadSwapLines } from "./economy-extras.server.ts";
import { CARTS_CSV, NFCI_CSV, parseCarts, parseNfci } from "./outside/chicago-fed.ts";
import { FXS_URL, parseSwaps } from "./outside/nyfed-swaps.ts";
import { eiaWeeklyUrl, parseEiaWeekly } from "./outside/eia-weekly.ts";

const NOW = Date.parse("2026-12-05T19:40:00Z");
const KEY = "TESTKEY1234567890";

test("NFCI: the live file's latest week, one, four and 52 weeks back, the year's range; junk gives null", () => {
  const v = parseNfci(fixtureText("chicagofed-nfci.csv"))!;
  assert.deepEqual(v.latest, { date: "2026-11-27", nfci: -0.407, anfci: -0.428, risk: -0.439, credit: 0.013, leverage: 0 });
  assert.equal(v.weekAgo!.date, "2026-11-20");
  assert.equal(v.monthAgo!.date, "2026-10-30");
  assert.equal(v.yearAgo!.date, "2025-11-28");
  assert.ok(v.lowYear! <= v.latest.nfci && v.highYear! >= v.latest.nfci);
  assert.equal(parseNfci("a,b\n1,2"), null);
  assert.equal(parseNfci(null), null);
});

test("CARTS: the live table, newest month first, projections marked by *", () => {
  const c = parseCarts(fixtureText("chicagofed-carts.csv"))!;
  assert.deepEqual(c.months.map((m) => m.label), ["Oct '26", "Sep", "Aug", "Jul", "Jun", "May"]);
  assert.deepEqual(c.months[0].nominal, { value: 1, projected: true });
  assert.deepEqual(c.months[1].nominal, { value: 0.9, projected: false });
  assert.deepEqual(c.months[1].real, { value: -0.3, projected: true });
  assert.deepEqual(c.months[3].nominal, { value: -0.1, projected: false });
  assert.equal(parseCarts(",Oct\nSomething else,1"), null);
});

test("swap lines: the live operations, newest trade day first, its total, and what is still out on the day", () => {
  const s = parseSwaps(fixture("nyfed-fxs.json"), "2026-12-05")!;
  assert.equal(s.latestTrade, "2026-12-02");
  assert.deepEqual(s.latest.map((o) => o.counterparty), ["European Central Bank", "Bank of England"]);
  assert.equal(s.latestTotal, 117_000_000);
  assert.ok(s.outstanding >= 121_000_000, "the Dec 1 Bank of Japan operation is out too");
  assert.equal(s.latest[0].termDays, 7);
  assert.equal(s.latest[0].rate, 4.14);
  assert.equal(parseSwaps({ fxSwaps: { operations: [] } }, "2026-12-05"), null);
  assert.equal(parseSwaps(null, "2026-12-05"), null);
});

const eiaRows = (series: string, units: string, vals: Array<[string, number | string]>) => ({ response: { data: vals.map(([period, value]) => ({ period, series, value, units })) } });
const STORAGE = eiaRows("NW2_EPG0_SWO_R48_BCF", "BCF", [["2026-11-27", 3920], ["2026-11-20", "3950"], ["2025-11-28", 3850], ["2026-11-13", 3960]]);
const REFINERY = eiaRows("WPULEUS3", "%", [["2026-11-28", 91.2], ["2026-11-21", 90.4]]);

test("EIA weekly: newest first, the week's change and the year-ago week; other series and bad rows left out", () => {
  const s = parseEiaWeekly(STORAGE, "storage")!;
  assert.deepEqual(s.latest, { period: "2026-11-27", value: 3920 });
  assert.equal(s.change, -30);
  assert.equal(s.yearAgo!.value, 3850);
  const r = parseEiaWeekly(REFINERY, "refinery")!;
  assert.equal(r.change, 0.8);
  assert.equal(r.yearAgo, null);
  assert.equal(parseEiaWeekly(REFINERY, "storage"), null, "rows of another series are not storage");
  assert.equal(parseEiaWeekly({ response: { data: [{ period: "x", value: 1 }] } }, "storage"), null);
  const url = eiaWeeklyUrl("storage", KEY);
  assert.match(url, /^https:\/\/api\.eia\.gov\/v2\/natural-gas\/stor\/wkly\/data\/\?/);
  assert.match(url, /facets%5Bseries%5D%5B%5D=NW2_EPG0_SWO_R48_BCF/);
});

test("EIA loader: switched off with no key (no request, no database read); with a key the key never reaches the view", async () => {
  const ff = fakeFetch([[/natural-gas/, STORAGE], [/pnp\/wiup/, REFINERY]]);
  const off = await loadEiaWeekly({ fetch: ff.fetch, now: NOW, env: {}, sql: (() => { throw new Error("no db read when off"); }) as never });
  assert.match(off.off!, /Set EIA_API_KEY/);
  assert.equal(ff.calls.length, 0);
  const sql = await memory();
  const on = await loadEiaWeekly({ sql, fetch: ff.fetch, now: NOW, env: { EIA_API_KEY: KEY } });
  assert.equal(ff.calls.length, 2);
  assert.deepEqual(on.data!.map((s) => s.id), ["storage", "refinery"]);
  assert.ok(!JSON.stringify(on).includes(KEY));
  const [kept] = await (sql as unknown as (s: TemplateStringsArray) => Promise<Array<{ value: unknown }>>)`select value from kv`;
  assert.ok(!JSON.stringify(kept.value).includes(KEY), "the key is not stored");
});

test("Chicago Fed and swap loaders: text answers parsed, twelve and six hours kept, a refusal pauses a day", async () => {
  const sql = await memory();
  let code = 200;
  const ff = fakeFetch([
    [/nfci-data-series/, () => (code === 200 ? new Response(fixtureText("chicagofed-nfci.csv"), { status: 200 }) : status(code)())],
    [/recent_monthly_values/, fixtureText("chicagofed-carts.csv")],
    [/api\/fxs/, fixture("nyfed-fxs.json")],
  ]);
  const c = await loadChicagoFed({ sql, fetch: ff.fetch, now: NOW });
  assert.deepEqual(ff.calls.map((x) => x.url), [NFCI_CSV, CARTS_CSV]);
  assert.match(ff.calls[0].headers.Accept, /text\/csv/);
  assert.equal(c.data!.nfci!.latest.date, "2026-11-27");
  assert.equal(c.data!.carts!.months.length, 6);
  await loadChicagoFed({ sql, fetch: ff.fetch, now: NOW + 11 * 3600_000 });
  assert.equal(ff.calls.length, 2);
  code = 403;
  const p = await loadChicagoFed({ sql, fetch: ff.fetch, now: NOW + 13 * 3600_000 });
  assert.match(p.note!, /403/);
  assert.equal(p.data!.nfci!.latest.date, "2026-11-27", "last figures kept");

  const s = await loadSwapLines({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls[ff.calls.length - 1].url, FXS_URL);
  assert.equal(s.data!.latestTrade, "2026-12-02");

  const all = await loadEconomyExtras({ sql, fetch: ff.fetch, now: NOW + 14 * 3600_000, env: {} });
  assert.ok(all.chicago.data && all.swaps.data);
  assert.ok(all.eia.off);
});
