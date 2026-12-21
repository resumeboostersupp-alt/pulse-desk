// tabs24: every tab, next round. Each block names the live-check row it answers.
import assert from "node:assert/strict";
import { test } from "node:test";

// ---------------------------------------------------------------- Currencies in context: policy rates "not read"
// Live check 50734319098 (after tabs22), fx/context: every pair's rate gap said "no USD or … rate read" and all nine
// policy-rate cards were empty: a cold server's first answer goes out before the eight banks are read (tabs7's 4 s
// wait), and the read was kept only in that server's memory. The built set is now kept in kv and stands in.

test("fx rates: the fresh read wins; a late or empty one falls back to a kept copy under seven days old", async () => {
  const { pickRates, KEPT_RATES_MAX_MS } = await import("./tab-extras.server.ts");
  const NOW = Date.now();
  const r = (rate: number) => ({ CAD: { ccy: "CAD", bank: "Bank of Canada", rate, label: "x", date: "d", source: "s", url: "u" } });
  const fresh = { value: r(2.25), at: NOW };
  const kept = { value: r(2.5), at: NOW - 3 * 86400_000 };
  assert.equal(pickRates(fresh, kept, NOW), fresh);
  assert.equal(pickRates("late", kept, NOW), kept);
  assert.equal(pickRates(null, kept, NOW), kept);
  assert.equal(pickRates({ value: {}, at: NOW }, kept, NOW), kept);
  assert.equal(pickRates("late", { ...kept, at: NOW - KEPT_RATES_MAX_MS - 1 }, NOW), null);
  assert.equal(pickRates("late", { value: {}, at: NOW }, NOW), null);
  assert.equal(pickRates("late", null, NOW), null);
});

test("fx rates: a cold server answers with the kept rates while the banks are read, then keeps the fresh set", async () => {
  const { forgetTabExtras, loadFxExtra } = await import("./tab-extras.server.ts");
  forgetTabExtras();
  const NOW = Date.now();
  const closes = Array.from({ length: 300 }, (_, i) => ({ t: NOW - (300 - i) * 86400_000, c: 1.1 + i / 1000 }));
  let release: () => void = () => {};
  const gate = new Promise<void>((res) => (release = res));
  const keptOne = { value: { EUR: { ccy: "EUR", bank: "ECB", rate: 2, label: "deposit facility rate", date: "2026-01-01", source: "ECB", url: "u" }, USD: { ccy: "USD", bank: "Federal Reserve", rate: 3.625, label: "range", date: "2026-01-01", source: "NY Fed", url: "u" } }, at: NOW - 86400_000 };
  const written: unknown[] = [];
  const deps = {
    now: () => NOW,
    waitMs: 30,
    closes: async () => closes,
    cot: async () => [],
    bank: async () => null,
    fed: async () => null,
    moreRates: async () => {
      await gate;
      return { CHF: { ccy: "CHF", bank: "Swiss National Bank", rate: 0, label: "policy rate", date: "2026-12-11", source: "Swiss National Bank", url: "https://www.snb.ch/" } };
    },
    keptRates: async () => keptOne,
    keepRates: async (v: unknown) => void written.push(v),
  };
  const item = { id: "EURUSD", symbol: "EURUSD", name: "Euro", feed: "EURUSD=X" };
  const first = await loadFxExtra({ items: [item] }, deps as never);
  assert.equal(first.rates?.value.EUR?.rate, 2, "the kept copy stands in");
  assert.equal(first.rates?.at, new Date(keptOne.at).toISOString(), "with its own read time, so the chip shows its age");
  assert.deepEqual(first.late, ["rates"], "the page still asks again for the fresh set");
  assert.equal(first.rows[0].gap?.gap != null, true, "the pair's rate gap is filled from it");
  release();
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(written.length, 1, "the fresh set is kept");
  const second = await loadFxExtra({ items: [item] }, deps as never);
  assert.equal(second.rates?.value.CHF?.rate, 0);
  assert.deepEqual(second.late, []);
  forgetTabExtras();
});
