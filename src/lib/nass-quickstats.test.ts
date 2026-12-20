// USDA NASS Quick Stats (feeds round 2, 2026-12-08). The fixtures are CONSTRUCTED in the API's documented JSON shape,
// not recorded: the builder had no key and never reads the host's secrets. Each says so in its "_note"; replace them with
// recorded answers after the first live collector run. What they pin down: series choice by exact short_desc at the
// national level, withheld and absent codes never read as numbers, year-ago matching, and the reader's request rules.
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lineOf, nassCode, nassRows, nassUrl, nassValue, PRICE_SERIES, seriesOf, STOCK_SERIES, HERD_SERIES, periodText, NASS_NOTICE } from "./outside/nass-quickstats.ts";
import { collectNassQuickStats, loadNassQuickStats, nassKey } from "./nass-quickstats.server.ts";
import { applyEnvAliases } from "./outside/env-alias.ts";
import { CONNECTIONS, KEYED, listProblems } from "./connections.ts";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/nass-quickstats/${name}`, import.meta.url), "utf8"));
const NOW = Date.parse("2026-12-08T15:00:00Z");
const KEY = "test-key-not-real";

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

test("values: commas read, withheld and absent codes are null (never zero) and keep their code", () => {
  assert.equal(nassValue("12,074,000,000"), 12074000000);
  assert.equal(nassValue("4.11"), 4.11);
  for (const code of ["(D)", "(NA)", "(Z)", "(X)", "(S)", " (D)", "", "abc"]) assert.equal(nassValue(code), null, code);
  assert.equal(nassValue(undefined), null);
  assert.equal(nassCode(" (D)"), "D");
  assert.equal(nassCode("(NA)"), "NA");
  assert.equal(nassCode("4.1"), null);
});

test("prices received: the national series by exact name; a newest month marked (NA) does not hide the last real one", () => {
  const corn = seriesOf(nassRows(fx("prices-corn.json")), PRICE_SERIES.find((d) => d.id === "corn")!.names)!;
  assert.equal(corn.unit, "$ / BU");
  assert.ok(corn.points.every((p) => p.value == null || p.value < 9), "the state row and the parity row are not mixed in");
  const line = lineOf("corn", "Corn", corn)!;
  assert.deepEqual([line.latest.year, line.latest.month, line.latest.value], [2026, 10, 4.1]);
  assert.equal(line.prior?.value, 4.09);
  assert.equal(line.yearAgo?.value, 4.4);
  assert.equal(line.change, Math.round((4.1 / 4.4 - 1) * 10000) / 10000);
  assert.equal(periodText(line.latest), "Oct 2026");
  const milk = lineOf("milk", "Milk", seriesOf(nassRows(fx("prices-milk.json")), ["MILK - PRICE RECEIVED, MEASURED IN $ / CWT"]))!;
  // October is withheld (D): the newest figure shown is September's, compared with September a year before.
  assert.deepEqual([milk.latest.month, milk.latest.value, milk.yearAgo?.value], [9, 21.9, 22.9]);
});

test("grain stocks: first-of-quarter points, the point-in-time row over an annual duplicate, an unmatched answer is missing", () => {
  const s = seriesOf(nassRows(fx("stocks-corn.json")), STOCK_SERIES[0].names)!;
  const dec25 = s.points.find((p) => p.year === 2025 && p.month === 12)!;
  assert.equal(dec25.value, 12_100_000_000, "the quarterly row, not the annual one");
  const line = lineOf("corn", "Corn", s)!;
  assert.deepEqual([line.latest.year, line.latest.month], [2026, 9]);
  assert.equal(periodText(line.latest), "Sep 1, 2026");
  assert.equal(line.yearAgo?.value, 1_532_000_000);
  assert.equal(seriesOf(nassRows(fx("stocks-wheat-unmatched.json")), STOCK_SERIES[2].names), null);
  assert.equal(lineOf("x", "x", null), null);
  assert.deepEqual(nassRows({ error: ["exceeds limit=50000"] }), []);
});

test("requests: key as the query parameter, JSON, national, one commodity each; no request names a state", () => {
  const all = [...PRICE_SERIES, ...STOCK_SERIES, ...HERD_SERIES];
  assert.equal(all.length, 11);
  for (const d of all) {
    const u = new URL(nassUrl(KEY, { ...d.query, year__GE: "2024" }));
    assert.equal(u.host, "quickstats.nass.usda.gov");
    assert.equal(u.pathname, "/api/api_GET/");
    assert.equal(u.searchParams.get("key"), KEY);
    assert.equal(u.searchParams.get("format"), "JSON");
    assert.equal(u.searchParams.get("agg_level_desc"), "NATIONAL");
    assert.ok(u.searchParams.get("commodity_desc"));
  }
  assert.match(NASS_NOTICE, /uses the NASS API but is not endorsed or certified by NASS/);
});

test("collector: no key, no request; with a key each section once, page views read the store, a refusal pauses the host", async () => {
  const sql = await memory();
  const asked: string[] = [];
  let refuse = false;
  const fetch = (async (url: string) => {
    asked.push(url);
    if (refuse) return new Response("no", { status: 403 });
    const u = new URL(url);
    const c = u.searchParams.get("commodity_desc");
    const stat = u.searchParams.get("statisticcat_desc");
    if (stat === "PRICE RECEIVED" && c === "CORN") return new Response(JSON.stringify(fx("prices-corn.json")), { status: 200 });
    if (stat === "PRICE RECEIVED" && c === "MILK") return new Response(JSON.stringify(fx("prices-milk.json")), { status: 200 });
    if (stat === "STOCKS" && c === "CORN") return new Response(JSON.stringify(fx("stocks-corn.json")), { status: 200 });
    // Quick Stats answers 400 with an error list when nothing matches.
    return new Response(JSON.stringify({ error: ["bad request - invalid query"] }), { status: 400 });
  }) as never;
  assert.equal(await collectNassQuickStats(NOW, { sql, fetch, key: null }), "nass quick stats skipped: no NASS_API_KEY set");
  assert.equal(asked.length, 0);
  const none = await loadNassQuickStats({ sql, now: NOW, keySet: false });
  assert.match(none.meta.prices.note ?? "", /no NASS key/);

  const note = await collectNassQuickStats(NOW, { sql, fetch, key: KEY });
  assert.equal(asked.length, 11);
  assert.match(note, /^nass quick stats partial: prices read \(4 series missing\); stocks read \(2 series missing\); herds not read this time$/);
  const v = await loadNassQuickStats({ sql, now: NOW + 60_000, keySet: true });
  assert.deepEqual(v.prices?.lines.map((l) => l.id), ["corn", "milk"]);
  assert.deepEqual(v.prices?.missing, ["Soybeans", "Wheat", "Cattle (incl. calves)", "Hogs"]);
  assert.equal(v.herds, null);
  assert.equal(asked.length, 11, "the page view asked nothing");
  // The key is in no kept value or note.
  const kept = await (sql as unknown as (s: TemplateStringsArray) => Promise<Array<{ value: unknown }>>)`select value from kv`;
  assert.ok(!JSON.stringify(kept).includes(KEY));
  assert.ok(!note.includes(KEY));

  refuse = true;
  const later = NOW + 25 * 3600_000;
  assert.match(await collectNassQuickStats(later, { sql, fetch, key: KEY }), /paused after a refusal/);
  const n = asked.length;
  await collectNassQuickStats(later + 3600_000, { sql, fetch, key: KEY });
  assert.equal(asked.length, n, "not asked again inside the day");
  const after = await loadNassQuickStats({ sql, now: later + 3600_000, keySet: true });
  assert.equal(after.prices?.lines[0].id, "corn", "the kept figures stay shown");
  assert.match(after.meta.prices.note ?? "", /turned a request down/);
});

test("the owner's key name is aliased, listed as keyed, probed with the key as a query parameter", () => {
  const env: Record<string, string | undefined> = { Quickstats_DATA: "abc" };
  applyEnvAliases(env);
  assert.equal(nassKey(env), "abc");
  assert.equal(nassKey({}), null);
  const c = CONNECTIONS.find((x) => x.id === "nass-quickstats")!;
  assert.equal(c.needsKey, "NASS_API_KEY");
  assert.deepEqual(c.keyIn, { query: "key" });
  assert.ok(KEYED.some((k) => k.env === "NASS_API_KEY"));
  assert.deepEqual(listProblems(CONNECTIONS).filter((p) => /nass/i.test(p)), []);
  // The keyless ESMIS reader is untouched.
  assert.equal(CONNECTIONS.find((x) => x.id === "esmis-crop-progress")?.needsKey, null);
});
