// Free-source sweep 3 (2026-12-07): the FDIC parsers against replies read live on 2026-12-06, and the loader against
// a fake fetch and an in-memory kv table.
//
//   node --experimental-strip-types --test src/lib/sweep3.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { FDIC_UNIT, annualRoa, fdicIndustryUrl, parseFailures, parseIndustry, usDate } from "./outside/fdic.ts";
import { FDIC_KEY, collectSweep3, loadFdicBanks } from "./sweep3.server.ts";

const NOW = Date.parse("2026-12-06T15:00:00Z");

test("failures: US dates to ISO, newest first, thousands of dollars to dollars", () => {
  const f = parseFailures(fixture("sweep3-fdic-failures.json"))!;
  assert.equal(f.length, 3);
  assert.deepEqual(f[0], { name: "SMALL BUSINESS BANK", city: "LENEXA", state: "KS", date: "2026-07-17", assets: 72_947_000, cost: 5_671_000 });
  assert.ok(f.every((x, i) => i === 0 || f[i - 1].date >= x.date));
  assert.equal(usDate("5/1/2026"), "2026-05-01");
  assert.equal(usDate("2026-05-01"), null);
  assert.equal(parseFailures({ data: [] }), null);
  assert.equal(parseFailures(null), null);
});

test("industry: quarterly totals in dollars, each quarter's own income from the year-to-date figure", () => {
  const v = parseIndustry(fixture("sweep3-fdic-industry.json"))!;
  assert.equal(FDIC_UNIT, 1000);
  assert.equal(v.latest.date, "2026-09-30");
  assert.equal(v.latest.banks, 4284);
  assert.equal(v.latest.deposits, 21_060_255_774_000, "about $21 trillion of deposits, not $21 billion");
  assert.equal(v.prior?.date, "2026-06-30");
  assert.equal(v.yearAgo?.date, "2025-09-30");
  // Q3 2026 income = YTD Sep 256,796,113K − YTD Jun 171,869,224K.
  assert.equal(v.latest.netIncome, (256_796_113 - 171_869_224) * 1000);
  // Q1 is its own year to date; Q4 2025 = Dec − Sep.
  assert.equal(v.quarters.find((q) => q.date === "2026-03-31")?.netIncome, 80_965_924_000);
  assert.equal(v.quarters.find((q) => q.date === "2025-12-31")?.netIncome, (297_811_144 - 220_024_435) * 1000);
  const roa = annualRoa(v.latest)!;
  assert.ok(roa > 0.005 && roa < 0.02, `industry return on assets ${roa} should be around 1.3%`);
  // A gap in the quarters leaves that quarter's income unknown rather than wrong.
  const gap = parseIndustry({ data: [{ data: { REPDTE: "20260331", count: 1, sum_ASSET: 10, sum_DEP: 5, sum_NETINC: 1, sum_LNLSNET: 4 } }, { data: { REPDTE: "20260930", count: 1, sum_ASSET: 10, sum_DEP: 5, sum_NETINC: 3, sum_LNLSNET: 4 } }] })!;
  assert.equal(gap.latest.netIncome, null);
  assert.equal(gap.prior, null);
  assert.equal(parseIndustry({ data: [] }), null);
  assert.match(fdicIndustryUrl(2024, 2026), /REPDTE:\[20240101 TO 20261231\]/);
});

test("loader: both reads from one host, kept in kv, paused for a day after a refusal", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([
    [/banks\/failures/, fixture("sweep3-fdic-failures.json")],
    [/banks\/financials/, fixture("sweep3-fdic-industry.json")],
  ]);
  const v = await loadFdicBanks({ sql, fetch, now: NOW });
  assert.equal(v.data?.failures?.length, 3);
  assert.equal(v.data?.industry?.latest.date, "2026-09-30");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => new URL(c.url).host === "api.fdic.gov"));
  const [row] = await (sql as (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<{ key: string }>>)`select key from kv`;
  assert.equal(row.key, FDIC_KEY);
  // Within 12 hours: no new request.
  await loadFdicBanks({ sql, fetch, now: NOW + 3600_000 });
  assert.equal(calls.length, 2);
  // A refusal after the refresh is due keeps the figures and pauses.
  const refused = fakeFetch([[/api\.fdic\.gov/, status(429)]]);
  const r = await loadFdicBanks({ sql, fetch: refused.fetch, now: NOW + 13 * 3600_000 });
  assert.match(r.note ?? "", /turned a request down/);
  assert.equal(r.data?.failures?.length, 3);
  await loadFdicBanks({ sql, fetch: refused.fetch, now: NOW + 14 * 3600_000 });
  assert.equal(refused.calls.length, 1, "left alone for a day");
  assert.match(await collectSweep3({ sql, fetch: refused.fetch, now: NOW + 15 * 3600_000 }), /^sweep 3: FDIC 3 failures, industry to 2026-09-30/);
});
