// The System section of Data status (infra-b, 2026-12-14; system-view.ts). Made-up blocks shaped as /api/health?detail=1 returns them.
//   node --experimental-strip-types --test src/lib/system-view.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { systemLines } from "./system-view.ts";

const database = {
  at: "2026-12-14T05:12:25.307Z",
  level: "red",
  items: [
    { id: "db-size", level: "amber", text: "The database is 809.5 MB (+24% a day since 2026-12-13 (+157.1 MB a day))." },
    { id: "db-dead", level: "red", text: "Dead rows over 50%: universe_names 51%." },
    { id: "db-connections", level: "green", text: "17 connections open." },
  ],
};
const network = {
  hosts: [
    { host: "query1.finance.yahoo.com", lastDay: { requests: 167678, refusals: 0, failures: 3 }, callersDay: [{ caller: "page fn 405d0d602e95", requests: 120000, refusals: 0 }, { caller: "tick", requests: 40000, refusals: 0 }] },
    { host: "gnews.io", lastDay: { requests: 279, refusals: 179, failures: 0 }, callersDay: [] },
    { host: "api.kraken.com", lastDay: { requests: 605, refusals: 0, failures: 0 } },
  ],
  quotas: [
    { id: "gnews", level: "amber", text: "GNews: 279 requests counted in the last 24 hours of 100 (279%)." },
    { id: "coingecko", level: "green", text: "CoinGecko: 28 of 10,000." },
  ],
};
const marketstack = { pace: { text: "Marketstack: 2,328 of 5,121 used today, 6,913 of 97,000 this month." }, updates: "469 of 12,921 US listings get a new price after every session." };
const universe = { text: "Every stock: 87,238 listings, 7,141 with a stored close." };

test("the System lines: database items that need a look first, then request load with its biggest callers, quotas over their watch line, Marketstack and every stock", () => {
  const lines = systemLines({ database, network, marketstack, universe });
  assert.deepEqual(lines.map((l) => l.id), ["db-dead", "db-size", "db-connections", "host-query1.finance.yahoo.com", "host-api.kraken.com", "host-gnews.io", "quota-gnews", "marketstack", "universe"]);
  const yahoo = lines.find((l) => l.id === "host-query1.finance.yahoo.com")!;
  assert.equal(yahoo.text, "query1.finance.yahoo.com: 167,678 requests in the last 24 hours (0 refused, 3 failed). Biggest callers: page fn 405d0d602e95 120,000, tick 40,000.");
  assert.equal(yahoo.level, "green");
  const gnews = lines.find((l) => l.id === "host-gnews.io")!;
  assert.equal(gnews.level, "red", "more than a tenth refused");
  assert.match(gnews.text, /Callers not counted yet\.$/);
  assert.match(lines.find((l) => l.id === "host-api.kraken.com")!.text, /Callers not counted yet\.$/);
  assert.equal(lines.find((l) => l.id === "quota-gnews")!.level, "amber");
  assert.ok(!lines.some((l) => l.id === "quota-coingecko"), "a quota inside its limit is not listed");
  assert.equal(lines.find((l) => l.id === "marketstack")!.text, "Marketstack: 2,328 of 5,121 used today, 6,913 of 97,000 this month. 469 of 12,921 US listings get a new price after every session.");
});

test("the System lines: a block that could not be read says so instead of disappearing", () => {
  const lines = systemLines({ database: null, network: null, marketstack: null, universe: null });
  assert.deepEqual(lines.map((l) => [l.id, l.level]), [["database", "amber"], ["network", "amber"], ["marketstack", "amber"], ["universe", "amber"]]);
  assert.match(lines[0].text, /no daily database check is stored yet/);
});

test("the System lines: at most eight hosts, the busiest first", () => {
  const hosts = Array.from({ length: 12 }, (_, i) => ({ host: `h${i}.example`, lastDay: { requests: 100 + i, refusals: 0, failures: 0 }, callersDay: [] }));
  const lines = systemLines({ database, network: { hosts, quotas: [] }, marketstack, universe }).filter((l) => l.id.startsWith("host-"));
  assert.equal(lines.length, 8);
  assert.equal(lines[0].id, "host-h11.example");
});
