// audit28 (data/formulas/grading audit, round 17 of 40; focus G2, G4): checks of what bp4 and bp5 shipped.
//   node --experimental-strip-types --test src/lib/audit28/audit28.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(`${root}${p}`, "utf8");

const BTC_URL = "https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&min_close_ts=1800000000&max_close_ts=1800009060&limit=20";
const SETTLE_URL = "https://api.elections.kalshi.com/trade-api/v2/markets?tickers=KXHIGHNY-26DEC27-B45.5,KXHIGHNY-26DEC27-B47.5";

test("(1) the collector's Kalshi request names its caller and writes a refusal down with Kalshi's wait, its shape and its caller", async () => {
  // Before audit28, ledger.server.ts getJson (the crowd grader's settlement reads and bp4's btc quote) took its turn
  // without a caller and, on a 429, called noteRefusal(host): a fixed 15-minute pause, Retry-After ignored, and no count,
  // so refusedByPath / refusedDay never held a grading or btc refusal and dayByCaller could not count the quote requests.
  const pacer = await import("../exchange-pacer.ts");
  const guard = await import("../bets-guard.ts");
  const { kalshiJson } = await import("./kalshi-json.ts");
  pacer.forgetPacer();
  guard.forgetTurns();
  guard.forgetRefusals();
  const real = globalThis.fetch;
  let sent = 0;
  let status = 200;
  globalThis.fetch = (async () => {
    sent += 1;
    return status === 200
      ? new Response(JSON.stringify({ markets: [] }), { status: 200, headers: { "content-type": "application/json" } })
      : new Response("{}", { status, headers: { "content-type": "application/json", "retry-after": "120" } });
  }) as typeof fetch;
  try {
    assert.deepEqual(await kalshiJson(SETTLE_URL, 15000, "grading", "grade crowd"), { markets: [] });
    status = 429;
    const before = Date.now();
    await assert.rejects(kalshiJson(BTC_URL, 6000, "other", "btc quote"), /Upstream 429/);
    const k = pacer.sumCounts([pacer.keptCounts()], Date.now()).kalshi;
    assert.deepEqual(k.dayByCaller.map((r) => r.caller).sort(), ["btc quote", "grade crowd"], "both requests counted by their caller");
    assert.deepEqual(k.refusedByCaller, [{ caller: "btc quote", path: k.refusedByCaller[0]?.path, n: 1 }]);
    assert.equal(k.refusedByPath.length, 1, "the refusal is counted by its shape");
    assert.equal(k.refusedDay, 1);
    // Kalshi asked for 120 s: the host is paused that long (the site's rule on every other Kalshi path), not 15 minutes.
    const pause = guard.pausesNow()["api.elections.kalshi.com"];
    assert.ok(pause, "the host is paused");
    assert.ok(Math.abs(pause.until - pause.at - 120_000) < 1000 && pause.at >= before - 5, `pause ${pause.until - pause.at} ms`);
    // While paused nothing is sent, and the reason is the cooling-off one the collector's notes already read.
    status = 200;
    await assert.rejects(kalshiJson(SETTLE_URL, 15000, "grading", "grade crowd"), /cooling off/);
    assert.equal(sent, 2);
  } finally {
    globalThis.fetch = real;
    pacer.forgetPacer();
    guard.forgetTurns();
    guard.forgetRefusals();
  }
});

test("(1) the collector's two Kalshi callers go through it: the crowd grader as 'grade crowd', the btc quote as 'btc quote'", () => {
  const ledger = read("src/lib/ledger.server.ts");
  assert.match(ledger, /if \(url\.includes\("kalshi\.com"\)\) return \(await import\("@\/lib\/audit28\/kalshi-json"\)\)\.kalshiJson\(url, ms, share, caller\);/);
  assert.match(ledger, /btcQuote\(\(url, ms\) => getJson\(url, ms, "other", "btc quote"\)\.then\(hear\), pulse\.settle\)/);
  assert.match(ledger, /getJson\(`https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\$\{path\}`, 15000, "grading", "grade crowd"\)/);
  assert.doesNotMatch(ledger, /noteRefusal\(new URL\(url\)\.host\)/, "no uncounted refusal left");
  // Every Kalshi URL the collector asks passes through getJson (no bare fetch of the exchange in ledger.server.ts).
  assert.doesNotMatch(ledger, /fetch\(`https:\/\/api\.elections\.kalshi\.com/);
});

// ---- (2) register 2026-12-26-audit28-metar-newest-report-age: the running high's age is its newest report's ----------
// The live case (2026-12-26, first settlement-day write after bp4's deploy, 19:38Z): Austin (six hours behind UTC in
// standard time) at its 13:00 hour; the read stamped 19:34:07Z held 8 reports of today, the newest 13:53Z, running high
// 42.1 F from 06:53Z, while the read stamped 20:08Z held 14 reports to 19:53Z with a high of 72 F.
const AUS_WRITE = Date.parse("2026-12-26T19:38:19Z");
const AUS_READ = Date.parse("2026-12-26T19:34:07Z");
const ausCity = () => ({
  station: "KAUS", kind: "high" as const, shift: 0.1, spread: 2.475, stdOffset: 6, readAt: "2026-12-26T19:30:00Z",
  days: [
    { day: "2026-12-26", ensemble: 74.904, settled: false, rows: [
      { ticker: "KXHIGHAUS-26DEC26-B70.5", label: "70° to 71°", strike: { type: "between", floor: 70, cap: 71 }, crowd: 0.1, ours: 0.05 },
      { ticker: "KXHIGHAUS-26DEC26-B74.5", label: "74° to 75°", strike: { type: "between", floor: 74, cap: 75 }, crowd: 0.3, ours: 0.3 },
      { ticker: "KXHIGHAUS-26DEC26-T77", label: "78° or above", strike: { type: "greater", floor: 77, cap: null }, crowd: 0.2, ours: 0.2 },
    ] },
    { day: "2026-12-27", ensemble: 70, rows: [{ ticker: "KXHIGHAUS-26DEC27-B70.5", strike: { type: "between", floor: 70, cap: 71 } }] },
  ],
});
const ausMetar = (over: Record<string, unknown> = {}) => ({ station: "KAUS", dayStart: "2026-12-26T06:00:00.000Z", highF: 42.1, highAt: "2026-12-26T06:53:00.000Z", latestAt: "2026-12-26T13:53:00.000Z", reports: 8, ...over });

test("(2) wx-sday-v1: a read stamped 4 minutes before the write but holding reports six hours old is silent, saying why", async () => {
  const { sdayChallenger } = await import("../bp4/settlement-day.ts");
  const stale = sdayChallenger(ausCity(), ausMetar(), AUS_READ, AUS_WRITE);
  assert.equal(stale.hour, 13, "the registered 13:00 unit");
  assert.equal(stale.why, "METAR reports too old");
  assert.equal(stale.rows.length, 0);
  // No latestAt in the read: no evidence of how new it is, so too old as well.
  assert.equal(sdayChallenger(ausCity(), ausMetar({ latestAt: null }), AUS_READ, AUS_WRITE).why, "METAR reports too old");
  // The bar is the version's own 90 minutes: 89 speaks, 91 does not.
  assert.equal(sdayChallenger(ausCity(), ausMetar({ latestAt: new Date(AUS_WRITE - 89 * 60_000).toISOString(), reports: 14, highF: 72 }), AUS_READ, AUS_WRITE).why, null);
  assert.equal(sdayChallenger(ausCity(), ausMetar({ latestAt: new Date(AUS_WRITE - 91 * 60_000).toISOString(), reports: 14, highF: 72 }), AUS_READ, AUS_WRITE).why, "METAR reports too old");
  // The older checks still come first: a read made after the write is still that.
  assert.equal(sdayChallenger(ausCity(), ausMetar(), AUS_WRITE + 1000, AUS_WRITE).why, "METAR read after the write");
});

test("(2) wx-sday-v1: on a fresh read every figure is what the rule wrote before, and the row stores the newest report's time", async () => {
  const { sdayChallenger, sdayChance } = await import("../bp4/settlement-day.ts");
  const fresh = ausMetar({ latestAt: "2026-12-26T18:53:00.000Z", highAt: "2026-12-26T18:53:00.000Z", highF: 72, reports: 13 });
  const out = sdayChallenger(ausCity(), fresh, AUS_READ, AUS_WRITE);
  assert.equal(out.why, null);
  assert.equal(out.rows.length, 3);
  for (const r of out.rows) {
    const p = sdayChance(r.detail.strike, 72, 75.004, 2.475)!;
    assert.equal(r.detail.oursSday, Math.round(Math.min(0.99, Math.max(0.01, p)) * 1e6) / 1e6);
    assert.equal(r.detail.obsLatestAt, "2026-12-26T18:53:00.000Z");
    assert.equal(r.detail.obsAt, new Date(AUS_READ).toISOString());
  }
});

test("(2) wx-obs-v1: the same stale read is silent at a crowd write; a fresh one speaks as before and stores the newest report's time", async () => {
  const { obsChallenger } = await import("../weak4/weather-obs.ts");
  // 21:08Z is 15:08 in Austin (its minimum hour for wx-obs-v1).
  const write = Date.parse("2026-12-26T21:08:00Z");
  const read = write - 15 * 60_000;
  const metar = (latestAt: string | null, highF = 72) => ({ station: "KAUS", dayStart: "2026-12-26T06:00:00.000Z", highF, latestAt, reports: 15 });
  assert.equal(obsChallenger(ausCity(), metar("2026-12-26T13:53:00.000Z", 42.1), read, write).why, "METAR reports too old");
  assert.equal(obsChallenger(ausCity(), metar(null), read, write).why, "METAR reports too old");
  const ok = obsChallenger(ausCity(), metar("2026-12-26T20:53:00.000Z"), read, write);
  assert.equal(ok.why, null);
  const row = ok.rows.get("KXHIGHAUS-26DEC27-B70.5")!;
  assert.equal(row.obsLatestAt, "2026-12-26T20:53:00.000Z");
  assert.equal(row.obsHigh, 72);
});

test("(2) the ledger hands both versions the stored rows whole, so latestAt reaches them", async () => {
  const { storedMetar } = await import("../weak4/weather-obs.ts");
  const kept = storedMetar({ v: 1, at: AUS_READ, data: [{ station: "KAUS", dayStart: "2026-12-26T06:00:00.000Z", highF: 42.1, highAt: "2026-12-26T06:53:00.000Z", latestAt: "2026-12-26T13:53:00.000Z", reports: 8 }] });
  assert.equal((kept.rows[0] as { latestAt?: string }).latestAt, "2026-12-26T13:53:00.000Z");
  assert.equal(kept.at, AUS_READ);
  const ledger = read("src/lib/ledger.server.ts");
  // Both writers read the same kv section through storedMetar (no field picked out on the way).
  assert.equal((ledger.match(/select value from kv where key = 'weather-live:metar'`\.then\(\(r\) => storedMetar\(r\[0\]\?\.value\)\)/g) ?? []).length, 2);
});
