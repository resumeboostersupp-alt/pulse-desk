// Feeds round 2 (2026-12-08), part 2: OFR stress index, OFR money market funds, BIS policy rates. Fixtures are live
// answers recorded on 2026-12-08 (the FSI file cut to its rows since 2025-11; everything else whole).
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bisStartMonth, buildMmf, buildPolicyRates, fsiWords, parseFsi, parseOfrSeries, policyTally } from "./outside/market-wide.ts";
import { collectMarketWide, loadMarketWide } from "./market-wide.server.ts";
import { judgeFeeds } from "./feed-cadence.ts";

const fx = (name: string) => readFileSync(new URL(`./__fixtures__/market-wide/${name}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-08T15:00:00Z");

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

test("OFR FSI: newest day, its parts, a week and a year back, and its place among earlier days", () => {
  const f = parseFsi(fx("ofr-fsi.csv"))!;
  assert.equal(f.date, "2026-12-04");
  assert.equal(f.value, -1.864);
  assert.deepEqual(f.parts, { Credit: -0.791, "Equity valuation": -0.386, "Safe assets": -0.301, Funding: -0.183, Volatility: -0.203 });
  assert.deepEqual(f.weekAgo, { date: "2026-11-27", value: -1.426 });
  assert.deepEqual(f.yearAgo, { date: "2025-12-04", value: -2.494 });
  assert.ok(f.rank != null && f.rank > 0 && f.rank < 1);
  assert.equal(f.trail.length, 130);
  assert.equal(fsiWords(-1.864), "stress below its long-run average");
  assert.equal(fsiWords(0.1), "about average stress");
  // A blank value is a missing day, never a zero.
  const gap = parseFsi("Date,OFR FSI,Credit\n2026-12-03,-2.0,-0.8\n2026-12-04,,\n")!;
  assert.equal(gap.date, "2026-12-03");
  assert.equal(parseFsi("Date,Other\n2026-12-04,1"), null);
});

test("OFR money market funds: total, month and year changes, Treasury share; bad rows dropped", () => {
  const total = parseOfrSeries(JSON.parse(fx("ofr-mmf-total.json")));
  const tsy = parseOfrSeries(JSON.parse(fx("ofr-mmf-treasury.json")));
  const m = buildMmf(total, tsy)!;
  assert.equal(m.latest.month, "2026-10-31");
  assert.equal(Math.round(m.latest.value / 1e9), 8473);
  assert.equal(m.monthAgo?.month, "2026-09-30");
  assert.equal(m.yearAgo?.month, "2025-10-31");
  assert.equal(Math.round((m.latest.value - m.yearAgo!.value) / 1e9), 549);
  assert.equal(m.treasuryShare, 0.4273);
  assert.deepEqual(parseOfrSeries([["2026-10-31", null], ["x", 1], ["2026-09-30", "NaN"]]), []);
  assert.equal(buildMmf([], []), null);
});

test("BIS policy rates: current daily value, 12-month change, last move; stale and euro-member series left out", () => {
  const rows = buildPolicyRates(fx("bis-cbpol-daily.csv"), fx("bis-cbpol-monthly.csv"), "2026-12-08");
  assert.equal(rows[0].area, "US");
  const us = rows[0];
  assert.equal(us.rate, 3.875);
  assert.equal(us.asOf, "2026-11-30");
  assert.equal(us.change12m, 0);
  assert.deepEqual(us.lastMove, { month: "2026-09", from: 3.625, to: 3.875 });
  const xm = rows.find((r) => r.area === "XM")!;
  assert.equal(xm.rate, 2.5);
  assert.equal(xm.change12m, 0.5);
  assert.deepEqual(xm.lastMove, { month: "2026-09", from: 2.25, to: 2.5 });
  assert.ok(!rows.some((r) => ["DE", "FR", "AT"].includes(r.area)), "series that ended in 1998 are not shown as current");
  assert.ok(!rows.some((r) => r.area === "AR"), "a daily value older than 120 days is left out");
  assert.ok(!rows.some((r) => r.area === "PH"), "a NaN value is missing, not zero");
  const t = policyTally(rows);
  assert.equal(t.up + t.down + t.same, t.counted);
  assert.ok(t.counted >= 30);
  assert.equal(bisStartMonth("2026-12-08"), "2024-10");
});

test("collector step reads each host once, keeps the copies; a page view reads only the store; a refusal pauses its host", async () => {
  const sql = await memory();
  const asked: string[] = [];
  let bisRefuses = false;
  const fetch = (async (url: string) => {
    asked.push(url);
    if (url.includes("financial-stress-index")) return new Response(fx("ofr-fsi.csv"), { status: 200, headers: { "content-type": "text/csv" } });
    if (url.includes("MMF-MMF_TOT-M")) return new Response(fx("ofr-mmf-total.json"), { status: 200 });
    if (url.includes("MMF-MMF_T_TOT-M")) return new Response(fx("ofr-mmf-treasury.json"), { status: 200 });
    if (url.includes("stats.bis.org")) {
      if (bisRefuses) return new Response("no", { status: 429 });
      return new Response(url.includes("/D..") ? fx("bis-cbpol-daily.csv") : fx("bis-cbpol-monthly.csv"), { status: 200 });
    }
    throw new Error(url);
  }) as never;
  // Before any collector run, the page shows nothing and asks nothing.
  const empty = await loadMarketWide({ sql, now: NOW });
  assert.equal(empty.fsi, null);
  assert.match(empty.meta.rates.note ?? "", /Not read yet/);
  const note = await collectMarketWide(NOW, { sql, fetch });
  assert.equal(note, "market wide feeds: fsi read; mmf read; rates read");
  assert.equal(asked.length, 5);
  const v = await loadMarketWide({ sql, now: NOW + 60_000 });
  assert.equal(v.fsi?.value, -1.864);
  assert.equal(v.rates?.[0].area, "US");
  assert.equal(Math.round(v.mmf!.latest.value / 1e9), 8473);
  assert.equal(asked.length, 5, "the page view asked nothing");
  assert.equal(await collectMarketWide(NOW + 3600_000, { sql, fetch }), "market wide feeds: fsi up to date; mmf up to date; rates up to date");
  assert.equal(asked.length, 5);
  // The feed check sees the sections with their cadence.
  const rows = (await (sql as unknown as (s: TemplateStringsArray) => Promise<Array<{ key: string; value: unknown }>>)`select key, value from kv`);
  const feeds = judgeFeeds(rows, NOW + 3600_000);
  assert.equal(feeds.feeds.filter((f) => f.key.startsWith("market-wide:") && f.state === "ok").length, 3);
  bisRefuses = true;
  const later = NOW + 13 * 3600_000;
  assert.match(await collectMarketWide(later, { sql, fetch }), /rates paused after a refusal/);
  const bisAsked = asked.filter((u) => u.includes("stats.bis.org")).length;
  await collectMarketWide(later + 3600_000, { sql, fetch });
  assert.equal(asked.filter((u) => u.includes("stats.bis.org")).length, bisAsked, "not asked again inside the day");
  const after = await loadMarketWide({ sql, now: later + 3600_000 });
  assert.equal(after.rates?.[0].area, "US", "the kept rates stay shown");
  assert.match(after.meta.rates.note ?? "", /turned a request down/);
});
