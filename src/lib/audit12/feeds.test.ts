// audit12 (owner 2026-12-22: "Audit everything. Data formulas and edges and upgrade any weakenesses"; header "3 feeds
// late"): two of the three late feeds were the Macro tab's EIA sections while api.eia.gov answered 403 (source watch,
// since 2026-12-19). The EIA price reader kept its refusal to itself, so its section never paused; and a section skipped
// for a host pause wrote nothing, so a copy marked paused on one run read "late" again once that mark was a day old.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadMacroExtra, memoryStore, resetMacroExtraForTests, storeKey, pauseKey, PAUSE_MS, type MacroExtraDeps } from "../macro-extra.server.ts";
import { judgeFeed } from "../feed-cadence.ts";

const NOW = Date.now();
const HOUR = 3600_000;

function deps(store: ReturnType<typeof memoryStore>, over: Partial<MacroExtraDeps> = {}): MacroExtraDeps {
  const none = async () => null;
  return {
    timeoutMs: 40, store, nowcast: none, bls: async () => ({ status: 200, limit: false, series: {} }), claims: async () => ({ status: 200, weeks: [] }), yields: async () => [], bank: none, curve: none, pmms: async () => [], aaa: none, tsa: async () => [], fomc: () => null,
    eia: async () => [{ period: "2026-11-30", value: 3.01 }, { period: "2026-11-23", value: 3.04 }], stocks: async () => ({ status: 200, series: { crude: [{ period: "2026-11-27", value: 430000 }] } }), auctions: async () => ({ status: 200, rows: [] }), schedule: async () => [], keySet: () => true, ...over,
  } as MacroExtraDeps;
}
const feedOf = (store: ReturnType<typeof memoryStore>, key: string, now: number) => judgeFeed({ key: `macro-extra:${key}`, value: store.data.get(storeKey(key as never)) }, now);

test("a refused EIA price read pauses its host, and both EIA sections read paused, not late, through the whole pause", async () => {
  resetMacroExtraForTests();
  const store = memoryStore();
  await loadMacroExtra(NOW - 10 * HOUR, deps(store));
  assert.equal(feedOf(store, "eia", NOW - 10 * HOUR).state, "ok");
  // EIA refuses: the price reader returns null and says why; the stocks reader is not reached first (the order varies).
  resetMacroExtraForTests();
  await loadMacroExtra(NOW, deps(store, { eia: async () => null, eiaStatus: () => 403, stocks: async () => null }));
  assert.ok(store.data.has(pauseKey("api.eia.gov")), "the EIA host is paused after the price reader's 403");
  assert.equal(feedOf(store, "eia", NOW + HOUR).state, "paused");
  // A later run inside the pause asks nothing and keeps both copies marked paused, the stocks copy too.
  resetMacroExtraForTests();
  await loadMacroExtra(NOW + 20 * HOUR, deps(store, { eia: async () => assert.fail("not asked"), stocks: async () => assert.fail("not asked") }));
  assert.equal(feedOf(store, "eia", NOW + 20 * HOUR).state, "paused");
  assert.equal(feedOf(store, "stocks", NOW + 20 * HOUR).state, "paused");
  // On main the EIA section never paused: a null with no status is only a failed read.
  resetMacroExtraForTests();
  const plain = memoryStore();
  await loadMacroExtra(NOW - 10 * HOUR, deps(plain));
  resetMacroExtraForTests();
  await loadMacroExtra(NOW, deps(plain, { eia: async () => null, stocks: async () => ({ status: 200, series: { crude: [{ period: "2026-11-27", value: 430000 }] } }) }));
  assert.equal(plain.data.has(pauseKey("api.eia.gov")), false, "no status, no pause");
  assert.ok(PAUSE_MS >= 20 * HOUR);
});
