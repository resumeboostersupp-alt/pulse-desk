// e2e2 (data and formulas end to end, round 2, 2026-12-24): each test pins one value that changed between two hops of
// a pipeline and now survives. No outside request; no results file or merged state is read, so each passes before and
// after any deploy. Dates are fixed NYSE sessions fed to pure functions, or relative to the clock where the code reads it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const read = (p: string) => readFileSync(p, "utf8");

/** `n` NYSE sessions ending on `last`, oldest first. */
async function sessions(last: string, n: number): Promise<string[]> {
  const { previousSession } = await import("../nyse-calendar.ts");
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
}

test("feeds: the BTC agreement check compares the stored price nearest Kraken's read, not the newest one", async () => {
  const { collectFeedMonitors } = await import("../feed-monitors.server.ts");
  const sql = await migratedDb();
  const now = Date.now();
  // Kraken read 2 hours ago; a stored price 3 minutes after it (far off), and a newer one 2 hours later.
  const kAt = now - 2 * 3_600_000;
  await sql.query("insert into price_points (symbol, kind, at, price) values ('BTC-USD', 'crypto', $1::timestamptz, 90000), ('BTC-USD', 'crypto', $2::timestamptz, 95100)", [new Date(kAt + 3 * 60_000).toISOString(), new Date(now - 60_000).toISOString()]);
  await sql.query("insert into kv (key, value, at) values ('feed:kraken-futures', $1::jsonb, now())", [JSON.stringify({ at: kAt, data: { perps: [{ coin: "BTC", mark: 95000 }] } })]);
  const report = await collectFeedMonitors(sql, now);
  const f = report.findings.find((x) => x.id === "agree:btc");
  assert.ok(f, "the check ran (before: the newest price was 2 hours from Kraken's read and the check was left out)");
  assert.equal(f!.level, "amber");
  assert.match(f!.text, /\$90000 vs Kraken perpetual mark \$95000/);
  assert.match(f!.text, /read 3 min apart/);
});

test("feeds: a BTC check that cannot compare says so, and a close agreement reads to two decimals", async () => {
  const { runMonitors } = await import("../feed-monitors.ts");
  const base = { now: Date.now(), shapes: [], previousShapes: {}, treasury: null, fredDgs10: null, deribitOi: [], bitfinexOi: [], kp: null };
  const apart = runMonitors({ ...base, coinbaseBtc: { at: 0, price: 95000 }, krakenBtc: { at: 3 * 3_600_000, mark: 95000 } });
  const a = apart.findings.find((x) => x.id === "agree:btc");
  assert.ok(a, "a skipped comparison is written down");
  assert.equal(a!.level, "green");
  assert.match(a!.text, /not compared this time; the nearest stored price is 180 min from Kraken's read/);
  const close = runMonitors({ ...base, coinbaseBtc: { at: 0, price: 95030, from: "the site's stored price (Yahoo)" }, krakenBtc: { at: 60_000, mark: 95000 } });
  assert.match(close.findings.find((x) => x.id === "agree:btc")!.text, /within 0\.03% \(read 1 min apart\)/, "was 'within 0.0%'");
});

test("scan: an every-stock row's 3-month high is counted in NYSE sessions, not stored bars", async () => {
  const { measurePack } = await import("../screener-every.ts");
  const { sessionMetrics } = await import("../screens.ts");
  const all = await sessions("2026-12-23", 70);
  const c = all.map(() => 100);
  c[all.length - 1 - 63] = 150; // exactly 63 sessions before the newest: outside the 63-session window
  c[all.length - 1] = 110;
  const d = all.filter((_, i) => i !== 40); // one session missing inside the window
  const cc = c.filter((_, i) => i !== 40);
  assert.equal(sessionMetrics(cc, d, d.length - 1).m?.high63, true, "the scan's rule");
  const m = measurePack({ d, c: cc, v: d.map(() => null) }, []);
  assert.equal(m.high63, true, "before: false, the index window reached back to the 150 close 63 sessions ago");
  // A complete series reads as before.
  const full = measurePack({ d: all, c, v: all.map(() => null) }, []);
  assert.equal(full.high63, true);
});

test("scan: 'Volume x usual' averages the 20 sessions before, not the 20 stored bars", async () => {
  const { measurePack, relVolOf } = await import("../screener-every.ts");
  const all = await sessions("2026-12-23", 30);
  const v = all.map(() => 1_000_000);
  v[all.length - 1] = 3_000_000;
  v[all.length - 1 - 21] = 9_000_000; // 21 sessions back: outside the window
  const keep = all.map((_, i) => i !== all.length - 5); // one session missing inside the 20
  const d = all.filter((_, i) => keep[i]);
  const vv = v.filter((_, i) => keep[i]);
  const c = d.map((_, i) => 100 + (i % 2));
  const m = measurePack({ d, c, v: vv }, []);
  assert.ok(m.relVol != null && Math.abs(m.relVol - 3) < 1e-12, `before: 2.14 (the 21st session's 9M pulled into the average); got ${m.relVol}`);
  assert.ok(Math.abs(relVolOf(d, vv)! - 3) < 1e-12);
  // Fewer than 15 stored volumes in the 20 sessions: no figure.
  assert.equal(relVolOf(d.slice(-12), vv.slice(-12)), null);
  // A zero print is a missing volume, not a session nobody traded.
  const z = [...v];
  z[all.length - 2] = 0;
  assert.ok(Math.abs(relVolOf(all, z)! - 3) < 1e-12);
});

test("scan: the Screener's x usual column takes the stock's own stored volumes before the heavy-volume list's figure", () => {
  const src = read("src/lib/screener-every.server.ts");
  assert.match(src, /const relVol = fin\(packRel\) \? packRel : fin\(spike\) \? spike : null;/);
  assert.doesNotMatch(src, /const relVol = fin\(spike\) \? spike :/);
});

test("spikes: a bar missing only its high is kept, and a missing session gives no reading instead of one counted across it", async () => {
  const { spikeBarsOf } = await import("./spike-bars.ts");
  const days = await sessions("2026-12-23", 25);
  const stamp = (d: string) => Date.parse(`${d}T14:30:00Z`) / 1000;
  const q = { close: days.map(() => 100), high: days.map(() => 101), low: days.map(() => 99), volume: days.map(() => 1_000_000) };
  (q.high as Array<number | null>)[10] = null;
  const ok = spikeBarsOf(days.map(stamp), q, "2026-12-23");
  assert.equal(ok.why, null);
  assert.equal(ok.bars.length, 25, "before: the bar with no high was dropped and the window took an older bar");
  assert.equal(ok.at, 24);
  const gap = spikeBarsOf(days.filter((_, i) => i !== 15).map(stamp), { close: q.close.slice(1), high: q.close.slice(1), low: q.close.slice(1), volume: q.volume.slice(1) }, "2026-12-23");
  assert.equal(gap.at, -1);
  assert.match(gap.why ?? "", /is missing inside the 20 before 2026-12-23/);
  // The spike day itself still needs its high and low.
  const noHigh = { ...q, high: q.high.map((h, i) => (i === 24 ? null : h)) };
  assert.equal(spikeBarsOf(days.map(stamp), noHigh, "2026-12-23").at, -1);
  // The step's use of it (ledger.server.ts collectSpikes) is a separate patch, ~/.config/pulse-desk/patches/
  // e2e2-spikes-ledger.patch, because models2 changes ledger.server.ts this round; its test goes in with it.
});

test("prices: the Live poll's base for a finished future is the kept settlement, as on the Futures board", async () => {
  const { pollFuturesBase, futuresTradeDate } = await import("../futures-prior.ts");
  const now = Date.now();
  const printed = now - 3 * 86_400_000; // a session days over (a weekend)
  const session = futuresTradeDate(printed);
  const q = { id: "ES=F", price: 6060, prevClose: 6058, asOf: printed }; // Yahoo's figure: the session's own last trade
  const kept = { "ES=F": { session, prev: 6000, at: printed - 3_600_000 } };
  assert.equal(pollFuturesBase(q, kept, now).base, 6000, "before: 6058, so the tile read +0.03% on a +1.0% day");
  // No kept settlement: Yahoo's figure stands (no daily bars are asked from the poll).
  // e2e14: nothing kept: no base, so the tile says "–" (Yahoo's own read as 0.00% on the day).
  assert.equal(pollFuturesBase(q, {}, now).base, null);
  // A stock is untouched; a trading future notes its previous close for later.
  assert.equal(pollFuturesBase({ id: "AAPL", price: 1, prevClose: 2, asOf: now }, kept, now).base, 2);
  // A set moment, not the clock: from 17:00 to 18:00 New York no future trades, and CI run 52626104792 failed in that hour.
  const open = Date.parse("2026-12-22T15:00:00Z"); // a Tuesday, 10:00 New York
  const trading = pollFuturesBase({ id: "ES=F", price: 6060, prevClose: 6000, asOf: open - 60_000 }, {}, open);
  assert.equal(trading.base, 6000);
  assert.equal(trading.note?.prev, 6000);
  // In the daily break the previous close still stands, and no new one is noted from a session that has settled.
  const pause = Date.parse("2026-12-22T22:30:00Z"); // 17:30 New York
  const paused = pollFuturesBase({ id: "ES=F", price: 6060, prevClose: 6000, asOf: pause - 45 * 60_000 }, {}, pause);
  assert.deepEqual(paused, { base: 6000, note: null });
  assert.match(read("src/lib/live-monitor.functions.ts"), /withFuturesBases\(answers\.quotes, now, opts\.bases\)/);
});

test("windows: Today's open-windows card says the signal has not earned a place in Best plays while none has", async () => {
  const { plainWindow, windowsTodayEyebrow } = await import("../plain/say.ts");
  const w = { symbol: "ABTC", lean: "up", head: "Leans up", detail: "", since: null, leftWords: null, verdictLabel: "" };
  assert.match(plainWindow({ ...w, earned: false }).says, /has not earned a place in Best plays \(no signal has yet\)/);
  assert.doesNotMatch(plainWindow({ ...w, earned: true }).says, /earned/);
  assert.doesNotMatch(plainWindow(w).says, /earned/, "left out, it reads as before");
  assert.equal(windowsTodayEyebrow(false), "Test passed, not yet a best play · not advice");
  assert.equal(windowsTodayEyebrow(true), "Tested signals only · not advice");
  const src = read("src/components/buying-windows.tsx");
  assert.match(src, /eyebrow=\{windowsTodayEyebrow\(earned\)\}/);
  assert.match(src, /as of \$\{shortDate\(store\.day\)\} close/);
});

test("bets: a far close date is the New York day the question names, not the UTC day", async () => {
  const { closesText } = await import("../../components/ui/bet-format.ts");
  const now = Date.parse("2026-12-02T13:00:00Z");
  assert.equal(closesText("2027-04-19T03:59:00Z", now), "Closes 2027-04-18", "before: 'Closes 2027-04-19', a day late");
  assert.equal(closesText("2027-04-19T15:00:00Z", now), "Closes 2027-04-19");
});
