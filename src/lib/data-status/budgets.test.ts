import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeQuotas, KEYED_SOURCES } from "../api-quotas.ts";
import { QUOTA_RULES } from "../ingest/quota.ts";
import { budgetRows } from "./budgets.ts";

const lines = judgeQuotas({ hour: {}, day: { "www.alphavantage.co": 3 }, month: {} }, (env) => env.includes("ALPACA_KEY_ID") || env.includes("ALPHA_VANTAGE_API_KEY"), new Map(), 0);

test("both budget systems on one list: every shown line and every enforced cap has a row", () => {
  const rows = budgetRows(lines, []);
  const ids = new Set(rows.map((r) => r.id));
  for (const s of KEYED_SOURCES) assert.ok(ids.has(s.id), s.id);
  const joined = { "coingecko-demo": "coingecko", "alpha-vantage-reader": "alpha-vantage" } as Record<string, string>;
  for (const id of Object.keys(QUOTA_RULES)) assert.ok(ids.has(joined[id] ?? id), id);
  const alpaca = rows.find((r) => r.id === "alpaca")!;
  assert.deepEqual(alpaca.keyNames, ["ALPACA_KEY_ID"]);
  assert.equal(alpaca.keySet, true);
  const ms = rows.find((r) => r.id === "marketstack")!;
  assert.equal(ms.enforced, true);
  assert.match(ms.siteCap ?? "", /3,333 a day, 97,000 a month/);
});

test("a cap past 80% is amber and sorts first; the shown and enforced counts are joined", () => {
  const rows = budgetRows(lines, [{ id: "marketstack", win: "month", used: 70_000, cap: 80_000 }, { id: "alpha-vantage", win: "day", used: 4, cap: 20 }]);
  assert.equal(rows[0].id, "marketstack");
  assert.equal(rows[0].level, "amber");
  const av = rows.find((r) => r.id === "alpha-vantage")!;
  assert.match(av.used, /^3 requests counted in the last 24 hours of 25 \(12%\)\. Site cap: 4 of 20 today \(UTC\)\./);
  assert.match(av.siteCap ?? "", /20 a day; Alpha Vantage \(record reader\): 14 a day/);
});
