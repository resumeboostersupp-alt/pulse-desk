// sources3 (2026-12-20): Gold-API's spot gold and silver while Pyth Pro sends none (spot-metals.server.ts), and the
// basis line naming the spot's source (backdrop.ts liveItems).
//
//   node --experimental-strip-types --test src/lib/spot-metals.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { keptSpots, readSpots, resetSpotRefusal, SPOT_SOURCE } from "./spot-metals.server.ts";
import { liveItems, PYTH_SOURCE, SPOT_BACKUP_PAGE } from "./backdrop.ts";
import { fakeFetch, memory } from "./__fixtures__/free-feeds/kit.ts";

const NOW = Date.parse("2026-12-17T18:00:00Z");
const gold = (sym: string, price: number) => ({ name: sym, price, symbol: sym, updatedAt: new Date(NOW - 30_000).toISOString(), currency: "USD" });

async function withKept(value: unknown) {
  const sql = await memory();
  if (value) await (sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)`insert into kv (key, value) values (${"feed:s4-gold-api"}, ${JSON.stringify(value)}::jsonb)`;
  return sql;
}

test("the collector's kept copy gives both metals and whether it records a refusal within a day", () => {
  const v = { at: NOW - 40 * 60_000, data: { rows: [{ symbol: "XAU", name: "Gold", usd: 2650.5, at: new Date(NOW - 41 * 60_000).toISOString() }, { symbol: "XAG", name: "Silver", usd: 31.2, at: new Date(NOW - 41 * 60_000).toISOString() }] } };
  const k = keptSpots(v, NOW);
  assert.equal(k.spots["XAUUSD=X"].price, 2650.5);
  assert.equal(k.spots["XAGUSD=X"].price, 31.2);
  assert.equal(k.paused, false);
  assert.equal(keptSpots({ ...v, pausedAt: NOW - 3600_000 }, NOW).paused, true);
  assert.equal(keptSpots({ ...v, pausedAt: NOW - 2 * 86_400_000 }, NOW).paused, false);
  assert.deepEqual(keptSpots(null, NOW).spots, {});
});

test("on view: both metals asked once each within the allowance; a refusal stops asking for a day; a paused copy asks nothing", async () => {
  resetSpotRefusal();
  const ff = fakeFetch([[/price\/XAU/, gold("XAU", 2661)], [/price\/XAG/, gold("XAG", 31.4)]]);
  const a = await readSpots({ sql: await withKept(null), fetch: ff.fetch, now: () => NOW, allow: async () => true });
  assert.equal(a.spots["XAUUSD=X"].price, 2661);
  assert.equal(a.spots["XAUUSD=X"].source, SPOT_SOURCE);
  assert.equal(a.note, null);
  assert.equal(ff.calls.length, 2);
  // The allowance spent: nothing asked, the kept copy answered.
  const kept = { at: NOW, data: { rows: [{ symbol: "XAU", name: "Gold", usd: 2650, at: new Date(NOW - 60_000).toISOString() }] } };
  const spent = await readSpots({ sql: await withKept(kept), fetch: ff.fetch, now: () => NOW, allow: async () => false });
  assert.equal(ff.calls.length, 2);
  assert.equal(spent.spots["XAUUSD=X"].price, 2650);
  assert.match(spent.note ?? "", /collector's last copy/);
  // The collector recorded a refusal: nothing asked.
  const paused = await readSpots({ sql: await withKept({ ...kept, pausedAt: NOW - 600_000, status: 429 }), fetch: ff.fetch, now: () => NOW + 1, allow: async () => true });
  assert.equal(ff.calls.length, 2);
  assert.match(paused.note ?? "", /not being asked/);
  // A refusal seen here: this server stops asking for a day.
  const no = fakeFetch([[/gold-api/, () => new Response("slow down", { status: 429 })]]);
  await readSpots({ sql: await withKept(null), fetch: no.fetch, now: () => NOW + 2, allow: async () => true });
  const asked = no.calls.length;
  assert.ok(asked >= 1);
  await readSpots({ sql: await withKept(null), fetch: no.fetch, now: () => NOW + 3600_000, allow: async () => true });
  assert.equal(no.calls.length, asked, "not asked again within the day");
  resetSpotRefusal();
});

test("the basis line names Gold-API when its spot stands in for Pyth's, and Pyth when Pyth's is there", () => {
  const backup = liveItems({ kind: "futures", symbol: "GC=F", pythCarries: false, pyth: null, venue: null, spot: { price: 2650, asOf: NOW, source: SPOT_SOURCE }, spotName: "gold", future: 2670 });
  const b = backup.find((x) => /basis/.test(x.label))!;
  assert.match(b.value, /^\+20\.00 \(\+0\.75%\)$/);
  assert.equal(b.source, SPOT_SOURCE);
  assert.equal(b.url, SPOT_BACKUP_PAGE);
  assert.match(b.detail, /Gold-API \(spot\)/);
  const pyth = liveItems({ kind: "futures", symbol: "GC=F", pythCarries: false, pyth: null, venue: null, spot: { price: 2650, asOf: NOW, source: "pyth" }, spotName: "gold", future: 2670 });
  const p = pyth.find((x) => /basis/.test(x.label))!;
  assert.equal(p.source, PYTH_SOURCE);
  assert.match(p.detail, /\(Pyth\)/);
  const none = liveItems({ kind: "futures", symbol: "GC=F", pythCarries: false, pyth: null, venue: null, spot: null, spotName: "gold", future: 2670 });
  assert.match(none.find((x) => /basis/.test(x.label))!.detail, /Waiting for a spot gold price/);
});
