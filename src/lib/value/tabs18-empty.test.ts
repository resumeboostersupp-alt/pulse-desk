// tabs18 item 3: an empty Undervalued cell says why in a word ("not read yet", "none filed", "shrank"…), and an empty
// insider cell tells a company whose SEC filing list was read from one never read.
//   node --experimental-strip-types --test src/lib/value/tabs18-empty.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { cleanQuery, insiderEmpty, shortWhy } from "./view.ts";

aliasImports();
const { buildValueView, loadValuePage } = await import("./view.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const keep = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
const NOW = Date.parse("2026-12-12T03:00:00Z");

function secCopy(ni: number) {
  const q = (end: string) => ({ end, operatingIncome: 4e6 });
  return {
    at: NOW - 86_400_000, ok: true, cik: "1",
    data: {
      entity: "X", quarters: [q("2025-12-31"), q("2026-03-31"), q("2026-06-30"), q("2026-09-30")], years: [],
      ttm: { end: "2026-09-30", basis: "four quarters", revenue: 110e6, netIncome: ni, eps: null, operatingCashFlow: 20e6, freeCashFlow: 12e6 },
      shares: { value: 10e6, asOf: "2026-10-30", basis: "cover page" },
      latest: { end: "2026-09-30", cash: 30e6, totalDebt: 50e6, netDebt: 20e6, equity: 80e6, totalAssets: 200e6 },
      filed: "2026-11-05", tags: {},
    },
    value: { v: 1, readDay: "2026-12-11", years: [], balance: { end: "2026-09-30", currentAssets: 60e6, currentLiabilities: 30e6, totalLiabilities: 100e6, retainedEarnings: 40e6, totalAssets: 200e6 }, quality: { end: "2026-09-30", fscore: 6, accruals: -0.02, interestCover: null, shareChange12m: 0 }, dilution3y: null },
  };
}

test("short words for the reasons a figure is missing; an unknown reason keeps the dash", () => {
  assert.equal(shortWhy("kept from the company's next SEC read"), "not read yet");
  assert.equal(shortWhy("no interest expense filed"), "none filed");
  assert.equal(shortWhy("profit shrank over three years"), "shrank");
  assert.equal(shortWhy("loss"), "loss");
  assert.equal(shortWhy("fewer than four fiscal years of profit on file"), "< 4 years");
  assert.equal(shortWhy("something new"), null);
  assert.equal(shortWhy(null), null);
});

test("an empty insider cell: none filed when the list was read, not read yet when it never was, a dash on an older row", () => {
  assert.equal(insiderEmpty("2026-12-10").text, "none filed");
  assert.match(insiderEmpty("2026-12-10").why, /read 2026-12-10/);
  assert.equal(insiderEmpty(null).text, "not read yet");
  assert.equal(insiderEmpty(undefined).text, "–");
});

test("the list carries the day each company's filing list was read, from the Form 4 reader's kept copy", async () => {
  const sql = await migratedDb();
  const listings = async () => new Map(["AAA", "BBB", "CCC"].map((s) => [s, { n: `${s} Corp`, sec: "Industrials" }]));
  await keep(sql, "day-quotes", { day: "2026-12-11", at: new Date(NOW - 2 * 3600_000).toISOString(), rows: { AAA: [20, 19, 1e6], BBB: [20, 19, 1e6], CCC: [20, 19, 1e6] } });
  for (const s of ["AAA", "BBB", "CCC"]) await keep(sql, `sec-fundamentals:${s}`, secCopy(12e6));
  await keep(sql, "sec-form4:AAA", { at: Date.parse("2026-12-10T15:00:00Z"), ok: true, cik: "1", refs: [], form4Days: [], docs: {} });
  await keep(sql, "sec-form4:BBB", { at: Date.parse("2026-12-10T15:00:00Z"), ok: false, cik: "1", refs: [], form4Days: [], docs: {} });
  await buildValueView(sql, { now: NOW, listings });
  const page = await loadValuePage(sql, cleanQuery({}));
  const by = Object.fromEntries(page.rows.map((r) => [r.s, r]));
  assert.equal(by.AAA.ctx.insiderRead, "2026-12-10");
  assert.equal(by.BBB.ctx.insiderRead, null, "a read that failed is not a read");
  assert.equal(by.CCC.ctx.insiderRead, null);
  assert.equal(by.AAA.quality.interestCover.why, "no interest expense filed");
});
