// The Fed, money-market and factor feeds' loaders and collector steps against a fake fetch and an in-memory kv table:
// one request per endpoint, written once and not asked again while fresh, page reads that never ask a host, and the
// shared pause records of the New York Fed and Board hosts honoured and written.
//
//   node --experimental-strip-types --test src/lib/fed-money.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeFetch, fixture, fixtureText, memory, status, type Route } from "./__fixtures__/free-feeds/kit.ts";
import {
  FRB_KEY, FRENCH_KEY, NYFED_KEY, collectFedMoney, collectFrenchFactors, isChallenge, loadFedBoard, loadFrenchFactors, loadNyfedMoney, readFedMoney, readFrenchFactors,
} from "./fed-money.server.ts";
import { factorReturns } from "./outside/french-factors.ts";

const NOW = Date.parse("2026-12-07T15:00:00Z");
const HOUR = 3600_000;
type Q = (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<{ key: string; value: Record<string, unknown> }>>;
const kv = async (sql: unknown, key: string) => (await (sql as Q)`select key, value from kv where key = ${key}`)[0]?.value ?? null;

const zipRoute = (name: string) => () => new Response(readFileSync(new URL(`./__fixtures__/free-feeds/french-${name}.zip`, import.meta.url)), { status: 200 });

const NYFED: Route[] = [
  [/markets\.newyorkfed\.org\/api\/rates\/all\/search/, fixture("fed-nyfed-rates.json")],
  [/markets\.newyorkfed\.org\/api\/rp\/results\/search/, fixture("fed-nyfed-rp.json")],
  [/markets\.newyorkfed\.org\/api\/soma\/summary/, fixture("fed-nyfed-soma.json")],
];
const FRB: Route[] = [
  [/rel=H41&series=f52e72511be65e16f71d4f5858951312/, fixtureText("fed-h41-t1.csv")],
  [/rel=H41&series=ccfdc0c8cb86be87af324da79a6f8826/, fixtureText("fed-h41-t5.csv")],
  [/rel=H8&series=17951c643555bee48d63bb6957a4a92e/, fixtureText("fed-h8.csv")],
];
const FRENCH: Route[] = [
  [/5_Factors_2x3_daily_CSV\.zip$/, zipRoute("F-F_Research_Data_5_Factors_2x3_daily")],
  [/5_Factors_2x3_CSV\.zip$/, zipRoute("F-F_Research_Data_5_Factors_2x3")],
  [/Momentum_Factor_daily_CSV\.zip$/, zipRoute("F-F_Momentum_Factor_daily")],
  [/Momentum_Factor_CSV\.zip$/, zipRoute("F-F_Momentum_Factor")],
];

test("collector step: six requests on two hosts, kept with a year of history, not asked again while fresh; the page read asks nothing", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch([...NYFED, ...FRB]);
  const note = await collectFedMoney({ sql, fetch, now: NOW });
  assert.match(note, /^fed money: New York Fed SOFR to 2026-12-04, 13 reverse repo days, SOMA to 2026-12-02; Board H\.4\.1 to 2026-12-02, H\.8 to 2026-11-25$/);
  assert.equal(calls.length, 6);
  assert.deepEqual([...new Set(calls.map((c) => new URL(c.url).host))].sort(), ["markets.newyorkfed.org", "www.federalreserve.gov"]);
  assert.ok(calls.every((c) => c.headers["User-Agent"] === "PulseDesk/1.0 (personal research)"));
  // A year of daily history is asked for (370 days back), and 60 weeks of each weekly release.
  assert.match(calls.find((c) => /rates\/all/.test(c.url))!.url, /startDate=2025-12-02&endDate=2026-12-07/);
  assert.ok(calls.filter((c) => /datadownload/.test(c.url)).every((c) => /lastobs=60/.test(c.url)));
  const ny = (await kv(sql, NYFED_KEY)) as { at: number; data: { rates: { SOFR: unknown[]; OBFR: Array<Record<string, unknown>> }; soma: unknown[] } };
  assert.equal(ny.at, NOW);
  assert.equal(ny.data.rates.SOFR.length, 26);
  assert.equal(ny.data.rates.OBFR[0].p99, null, "only SOFR and EFFR keep their percentiles in the store");
  assert.equal(ny.data.soma.length, 60);
  assert.ok(await kv(sql, FRB_KEY));
  // Within six hours: no request at all.
  await collectFedMoney({ sql, fetch, now: NOW + 5 * HOUR });
  assert.equal(calls.length, 6);
  // At seven hours only the New York Fed is due (the Board's releases are weekly, read every 12 hours).
  await collectFedMoney({ sql, fetch, now: NOW + 7 * HOUR });
  assert.equal(calls.length, 9);
  assert.ok(calls.slice(6).every((c) => new URL(c.url).host === "markets.newyorkfed.org"));
  // The page read: the kept copies, no request.
  const page = await readFedMoney({ sql, now: NOW + 8 * HOUR });
  assert.equal(calls.length, 9);
  assert.equal(page.nyfed.data?.rates?.SOFR.at(-1)?.d, "2026-12-04");
  assert.equal(page.board.data?.h41?.at(-1)?.totalAssets, 6737.773);
  assert.equal(page.nyfed.note, null);
  const empty = await readFedMoney({ sql: await memory(), now: NOW });
  assert.equal(empty.board.data, null);
  assert.match(empty.board.note ?? "", /has not been read yet/);
});

test("a read where one request fails keeps that part's last figures", async () => {
  const sql = await memory();
  await loadNyfedMoney({ sql, fetch: fakeFetch(NYFED).fetch, now: NOW });
  const partial = fakeFetch([NYFED[0], NYFED[2]]);
  const v = await loadNyfedMoney({ sql, fetch: partial.fetch, now: NOW + 7 * HOUR });
  assert.equal(partial.calls.length, 3);
  assert.equal(v.data?.rp?.rrp.at(-1)?.d, "2026-12-04", "the repo results kept from the earlier read");
});

test("New York Fed: another reader's pause on the host is honoured, and this feed's refusal pauses the host for the others", async () => {
  const sql = await memory();
  await (sql as Q)`insert into kv (key, value) values ('rates-extra:pause:markets.newyorkfed.org', ${JSON.stringify({ at: NOW - HOUR, status: 429, own: true })}::jsonb)`;
  const a = fakeFetch(NYFED);
  const v = await loadNyfedMoney({ sql, fetch: a.fetch, now: NOW });
  assert.equal(a.calls.length, 0);
  assert.match(v.note ?? "", /markets\.newyorkfed\.org turned down a request from another of the site's readers \(answer 429\)/);
  // A day later the pause has run out; this time the host refuses this feed.
  const b = fakeFetch([[/newyorkfed/, status(403)]]);
  const r = await loadNyfedMoney({ sql, fetch: b.fetch, now: NOW + 25 * HOUR });
  assert.equal(b.calls.length, 1, "the first refusal stops the read: no second request to the host");
  assert.match(r.note ?? "", /turned a request down just now \(answer 403\)/);
  const shared = (await kv(sql, "rates-extra:pause:markets.newyorkfed.org")) as { at: number; status: number };
  assert.deepEqual(shared, { at: NOW + 25 * HOUR, status: 403, own: true }, "no gate in this test, so the reader keeps its own day");
  // And this feed stays off the host for the day.
  await loadNyfedMoney({ sql, fetch: b.fetch, now: NOW + 30 * HOUR });
  assert.equal(b.calls.length, 1);
});

test("weak47: a day's pause written for this host before the short-wait rule no longer holds the feed", async () => {
  const sql = await memory();
  await (sql as Q)`insert into kv (key, value) values ('rates-extra:pause:markets.newyorkfed.org', ${JSON.stringify({ at: NOW - HOUR, status: 403 })}::jsonb)`;
  const a = fakeFetch(NYFED);
  await loadNyfedMoney({ sql, fetch: a.fetch, now: NOW });
  assert.ok(a.calls.length > 0);
});

test("Board: a bot-check page counts as a refusal, and the H.10 feed's record is paused without losing its figures", async () => {
  const sql = await memory();
  await (sql as Q)`insert into kv (key, value) values ('feed:sweep-h10', ${JSON.stringify({ at: NOW - 2 * HOUR, data: { release: "x" } })}::jsonb)`;
  const page = "<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>cf-chl</body></html>";
  assert.equal(isChallenge(page), true);
  assert.equal(isChallenge("Series Description,Bank credit"), false);
  const c = fakeFetch([[/federalreserve\.gov/, page]]);
  const v = await loadFedBoard({ sql, fetch: c.fetch, now: NOW });
  assert.equal(c.calls.length, 1);
  assert.match(v.note ?? "", /bot-check page/);
  const h10 = (await kv(sql, "feed:sweep-h10")) as { at: number; data: unknown; pausedAt: number };
  assert.equal(h10.pausedAt, NOW);
  assert.deepEqual(h10.data, { release: "x" }, "the H.10 figures are kept");
  // The next due read is held off by the H.10 record as well as this feed's own.
  const d = fakeFetch(FRB);
  await loadFedBoard({ sql, fetch: d.fetch, now: NOW + 13 * HOUR });
  assert.equal(d.calls.length, 0);
});

test("French factors: four zip files once a day, the page computes the returns from the kept copy", async () => {
  const sql = await memory();
  const { fetch, calls } = fakeFetch(FRENCH);
  assert.match(await collectFrenchFactors({ sql, fetch, now: NOW }), /^french factors: 320 days to 2026-09-30, 24 months$/);
  assert.equal(calls.length, 4);
  assert.ok(calls.every((c) => new URL(c.url).host === "mba.tuck.dartmouth.edu"));
  await collectFrenchFactors({ sql, fetch, now: NOW + 20 * HOUR });
  assert.equal(calls.length, 4, "the library is read at most once a day");
  const kept = await readFrenchFactors({ sql, now: NOW + 21 * HOUR });
  assert.equal(calls.length, 4);
  const f = factorReturns(kept.data)!;
  assert.equal(f.asOfDay, "2026-09-30");
  assert.equal(f.crsp, "202609");
  assert.equal(f.lines.length, 6);
  // A day later the monthly files fail: the kept monthly rows stay.
  const half = fakeFetch(FRENCH.slice(0, 1).concat(FRENCH.slice(2, 3)));
  const v = await loadFrenchFactors({ sql, fetch: half.fetch, now: NOW + 25 * HOUR });
  assert.equal(v.data?.monthly.length, 24);
  assert.equal((await kv(sql, FRENCH_KEY) as { at: number }).at, NOW + 25 * HOUR);
});
