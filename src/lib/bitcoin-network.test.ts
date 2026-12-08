import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadBitcoinNetwork, loadBitcoinPanel, loadEtfFlows } from "./bitcoin-network.server.ts";
import { TFTC_ATTRIBUTION, TFTC_DATA_URL, parseTftc } from "./outside/tftc-etf-flows.ts";
import { parseDifficulty, parseFees, parseHashrate } from "./outside/mempool-network.ts";

const NOW = Date.parse("2026-12-05T19:00:00Z");

test("TFTC flows: newest first, sums, per-fund moves, the CC BY attribution; junk answers give null", () => {
  const d = parseTftc(fixture("tftc-data.json"))!;
  assert.equal(d.days[0].date, "2026-12-04");
  assert.ok(Math.abs(d.days[0].net - -535599577.09) < 1);
  assert.equal(d.days[0].funds[0].fund, "IBIT", "largest move first");
  assert.ok(!d.days[0].funds.some((f) => f.usd === 0), "funds with no flow are left out");
  assert.equal(d.days.length, 27);
  assert.ok(d.sum5 != null && d.sum20 != null && d.sinceLaunch != null);
  assert.equal(d.updatedThrough, "2026-12-04");
  assert.match(d.attribution, /TFTC.*CC BY 4\.0/);
  assert.equal(d.attribution, TFTC_ATTRIBUTION);
  assert.equal(parseTftc({ days: [] }), null);
  assert.equal(parseTftc(null), null);
  assert.equal(parseTftc({ days: [{ date: "2026-01-01" }] }), null);
  const short = parseTftc({ days: [{ date: "2026-01-01", netFlowUsd: 5 }, { date: "2026-01-02", vendorNetFlowUsd: "7" }] })!;
  assert.deepEqual([short.days[0].net, short.sum5, short.sinceLaunch], [7, null, 12]);
});

test("TFTC loader: reads the www host, keeps three hours, pauses a day on a refusal", async () => {
  const sql = await memory();
  let code = 200;
  const ff = fakeFetch([[/tftc\.io/, () => (code === 200 ? new Response(JSON.stringify(fixture("tftc-data.json")), { status: 200 }) : status(code)())]]);
  const a = await loadEtfFlows({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls[0].url, TFTC_DATA_URL);
  assert.equal(a.data!.days[0].date, "2026-12-04");
  await loadEtfFlows({ sql, fetch: ff.fetch, now: NOW + 2 * 3600_000 });
  assert.equal(ff.calls.length, 1);
  code = 418;
  const b = await loadEtfFlows({ sql, fetch: ff.fetch, now: NOW + 4 * 3600_000 });
  assert.match(b.note!, /418/);
  assert.equal(b.data!.days.length, 27);
  await loadEtfFlows({ sql, fetch: ff.fetch, now: NOW + 20 * 3600_000 });
  assert.equal(ff.calls.length, 2);
});

test("mempool parsers: fees, difficulty (percent to share) and hashrate change", () => {
  assert.deepEqual(parseFees(fixture("mempool-fee.json")), { fastest: 4, halfHour: 3, hour: 1, economy: 1, minimum: 1 });
  const d = parseDifficulty(fixture("mempool-diff.json"))!;
  assert.ok(Math.abs((d.progress as number) - 0.5739087301587301) < 1e-12);
  assert.ok(Math.abs((d.change as number) - -0.06010180877644144) < 1e-12);
  assert.equal(d.remainingBlocks, 859);
  assert.equal(d.nextHeight, 979776);
  assert.match(d.retargetAt!, /^2026-12-/);
  const h = parseHashrate(fixture("mempool-hashrate.json"))!;
  assert.equal(h.current, 968301783835827600000);
  assert.ok(h.monthAgo != null && h.change != null && Number.isFinite(h.change));
  assert.equal(parseFees({}), null);
  assert.equal(parseDifficulty(null), null);
  assert.equal(parseHashrate({ hashrates: [] }), null);
});

test("mempool loader and the panel: three requests; one host failing leaves the other", async () => {
  const sql = await memory();
  const ff = fakeFetch([
    [/fees\/recommended/, fixture("mempool-fee.json")],
    [/difficulty-adjustment/, fixture("mempool-diff.json")],
    [/hashrate/, fixture("mempool-hashrate.json")],
    [/tftc/, status(503)],
  ]);
  const n = await loadBitcoinNetwork({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 3);
  assert.ok(n.data!.fees && n.data!.difficulty && n.data!.hashrate);
  const p = await loadBitcoinPanel({ sql, fetch: ff.fetch, now: NOW + 60_000 });
  assert.equal(p.flows.data, null);
  assert.match(p.flows.note!, /could not be read/);
  assert.ok(p.network.data, "network kept from the store");
  assert.equal(ff.calls.length, 5, "network not asked again inside 15 minutes (the flows host's 503 is asked once more, polite-fetch.ts)");
});
