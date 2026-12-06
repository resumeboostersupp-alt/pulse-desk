// A coin's price chart, pure parts: coin catalyst flags and the coin panes by UTC day. No network.
//
//   node --experimental-strip-types --test src/lib/coin-chart.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { coinChartCatalysts, coinPaneRows } from "./coin-chart.ts";
import { coinCatalysts } from "./coin-catalysts.ts";

test("coin flags: network events coloured, monthly expiries left off, only the next 30 days after the last bar", () => {
  const list = coinCatalysts("ETH", "2026-12-06", { days: 90 });
  const flags = coinChartCatalysts(list, Date.parse("2026-12-06T00:00:00Z"), "2026-12-06");
  const hoodi = flags.find((f) => f.date === "2026-12-15")!;
  assert.equal(hoodi.network, true);
  assert.ok(flags.every((f) => f.date <= "2027-01-05"));
  assert.ok(!flags.some((f) => f.items.some((c) => c.kind === "deribit-monthly" || c.kind === "jobs")));
  const dec25 = flags.find((f) => f.date === "2026-12-25")!;
  assert.equal(dec25.network, false);
  assert.equal(dec25.items[0].kind, "deribit-quarterly");
  assert.deepEqual(coinChartCatalysts(list, NaN, "2026-12-06"), []);
  assert.deepEqual(coinChartCatalysts(list, 0, null), []);
});

test("coin panes: OKX days on the UTC day they mostly cover, running delta, daily mean funding, ETF flows", () => {
  const d1 = Date.parse("2026-12-03T16:00:00Z"), d2 = Date.parse("2026-12-04T16:00:00Z");
  const m = coinPaneRows({
    history: { data: { days: [{ t: d1, buy: 10, sell: 4 }, { t: d2, buy: 1, sell: 5 }], oi: [{ t: d2, oiUsd: 7e9 }], funding: [{ t: Date.parse("2026-12-05T00:00:00Z"), rate: 0.0001 }, { t: Date.parse("2026-12-05T08:00:00Z"), rate: 0.0003 }] } },
    etf: { data: { days: [{ date: "2026-12-04", net: -5e8 }] } },
  });
  assert.deepEqual(m.get("2026-12-04"), { delta: 6, cvd: 6, etf: -5e8 });
  const d5 = m.get("2026-12-05")!;
  assert.equal(d5.delta, -4);
  assert.equal(d5.cvd, 2);
  assert.equal(d5.oi, 7e9);
  assert.ok(Math.abs(d5.funding! - 0.0002) < 1e-12);
  assert.equal(coinPaneRows(null).size, 0);
});
