// FINRA OTC Transparency weekly summary, keyless (outside/finra-ats.ts, keyed-sources.server.ts loadFinraAts).
// Fixtures in __fixtures__/free-feeds/finra-weekly were recorded on 2026-12-08 from the keyless dataset and trimmed to a
// few stocks; yahoo-volume-AAPL.json is Yahoo's daily AAPL volume for the same weeks.
//
//   node --experimental-strip-types --test src/lib/finra-ats.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { finraWeeksFor, loadFinraAts, loadFinraOtc, warmKeylessFeeds } from "./keyed-sources.server.ts";
import { noteState } from "./collector-budget.ts";
import {
  FINRA_PAGE_LIMIT, FINRA_WEEKLY_URL, atsSentence, atsShare, candidateWeeks, mondayOf, parsePage, parseProbe, sumBySymbol, symbolWeeks, tier1Start, weekVolume,
  type DayVolume, type SymbolWeeks,
} from "./outside/finra-ats.ts";

const F = (name: string) => fixture(`finra-weekly/${name}`);
const NOW = Date.parse("2026-12-08T15:00:00Z");
const VOLS = F("yahoo-volume-AAPL.json") as DayVolume[];
const OLDER = F("ats-AAPL-older-weeks.json") as Record<string, unknown[]>;

type Body = { offset?: number; compareFilters: Array<{ fieldName: string; fieldValue: string }> };
const field = (b: Body, name: string) => b.compareFilters.find((f) => f.fieldName === name)?.fieldValue;

/** FINRA as recorded: Tier 1's newest week is 2026-11-16, Tier 2's is 2026-11-02; anything newer answers 204. */
function finraRoutes(over: { page?: (b: Body) => Response | null } = {}) {
  return fakeFetch([
    [/api\.finra\.org\/data\/group\/otcMarket\/name\/weeklySummary/, (_u: string, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body)) as Body & { limit: number };
      const week = field(b, "weekStartDate")!;
      const tier = field(b, "tierIdentifier");
      const kind = field(b, "summaryTypeCode");
      const newest = tier === "T1" ? "2026-11-16" : "2026-11-02";
      if (week > newest) return new Response(null, { status: 204 });
      if (b.limit === 1) return new Response(JSON.stringify([{ weekStartDate: week, initialPublishedDate: tier === "T1" ? "2026-12-07" : "2026-12-07", lastReportedDate: week }]), { status: 200 });
      const own = over.page?.(b);
      if (own) return own;
      if (tier === "T2") return new Response(JSON.stringify(kind === "ATS_W_SMBL" ? [{ issueSymbolIdentifier: "TINY", totalWeeklyShareQuantity: 1000 }] : [{ issueSymbolIdentifier: "TINY", totalWeeklyShareQuantity: 500.4 }]), { status: 200 });
      if (kind === "OTC_W_SMBL") return new Response(JSON.stringify(F("otc-T1-2026-11-16.json")), { status: 200 });
      return new Response(JSON.stringify(week === "2026-11-16" ? F("ats-T1-2026-11-16.json") : OLDER[week] ?? []), { status: 200 });
    }],
  ]);
}

test("FINRA rows: the per-ATS rows add up to FINRA's per-stock row (AAPL, week of 2026-11-16: 31 ATSs, 30,992,310 shares)", () => {
  const byFirm = parsePage(F("ats-by-firm-AAPL-2026-11-16.json"));
  assert.equal(byFirm.length, 31);
  const summed = sumBySymbol(byFirm);
  const symbolRow = parsePage(F("ats-T1-2026-11-16.json")).find((r) => r.symbol === "AAPL")!;
  assert.equal(summed.get("AAPL"), 30_992_310);
  assert.equal(summed.get("AAPL"), symbolRow.shares);
  // Rows with no symbol or no share count are dropped, fractional OTC shares are rounded once summed.
  assert.deepEqual(parsePage([{ issueSymbolIdentifier: "x", totalWeeklyShareQuantity: "1.5" }, { totalWeeklyShareQuantity: 3 }, { issueSymbolIdentifier: "Y" }]), [{ symbol: "X", name: null, shares: 1.5, trades: null }]);
  assert.equal(sumBySymbol([{ symbol: "A", name: null, shares: 1.4, trades: null }, { symbol: "A", name: null, shares: 1.4, trades: null }]).get("A"), 3);
});

test("latest-week selection: Mondays newest first, from two weeks back; a 204 (null) is not published yet", () => {
  assert.equal(mondayOf("2026-12-08"), "2026-12-07");
  assert.equal(mondayOf("2026-12-06"), "2026-11-30");
  assert.equal(tier1Start("2026-12-08"), "2026-11-23");
  assert.deepEqual(candidateWeeks("2026-11-23", 3), ["2026-11-23", "2026-11-16", "2026-11-09"]);
  assert.equal(parseProbe(null, "2026-11-23"), null);
  assert.deepEqual(parseProbe(F("probe-T1-2026-11-16.json"), "2026-11-16"), { week: "2026-11-16", published: "2026-12-07", lastReported: "2026-11-20" });
  assert.equal(parseProbe(F("probe-T1-2026-11-16.json"), "2026-11-09"), null, "a row for another week is not this week");
});

test("loader: keyless (no Authorization header, POST to api.finra.org only), newest week per tier, OTC beside ATS, 4 weeks of ATS", async () => {
  const ff = finraRoutes();
  const sql = await memory();
  const v = await loadFinraAts({ sql, fetch: ff.fetch, now: NOW, gapMs: 0 });
  assert.equal(v.off, null);
  assert.equal(v.note, null);
  for (const c of ff.calls) {
    assert.equal(c.url, FINRA_WEEKLY_URL);
    assert.equal(c.method, "POST");
    assert.ok(!Object.keys(c.headers).some((h) => h.toLowerCase() === "authorization"), "no credential is sent");
  }
  const probes = ff.calls.filter((c) => JSON.parse(c.body!).limit === 1).map((c) => `${field(JSON.parse(c.body!), "tierIdentifier")} ${field(JSON.parse(c.body!), "weekStartDate")}`);
  // Tier 1 from two weeks back (11-23 not out, 11-16 out); Tier 2 from a week before Tier 1's newest (11-09 not out, 11-02 out).
  assert.deepEqual(probes, ["T1 2026-11-23", "T1 2026-11-16", "T2 2026-11-09", "T2 2026-11-02"]);
  // 4 probes + per tier (ATS newest, OTC newest, 3 older ATS weeks) = 14 requests here (21 or so live, with Tier 2's extra pages).
  assert.equal(ff.calls.length, 14);
  const t1 = v.data!.tiers.T1!;
  assert.deepEqual(t1.weeks.map((w) => w.week), ["2026-11-16", "2026-11-09", "2026-11-02", "2026-10-26"]);
  assert.equal(t1.weeks[0].published, "2026-12-07");
  assert.deepEqual(t1.rows.AAPL, [77_404_365, 30_992_310, 28_838_115, 62_664_057, 32_964_086]);
  assert.equal(t1.rows.MRK[2], null, "MRK is not in the trimmed older weeks: missing, never zero");
  assert.deepEqual(v.data!.tiers.T2!.weeks.map((w) => w.week), ["2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12"]);
  assert.deepEqual(v.data!.tiers.T2!.rows.TINY, [500, 1000, 1000, 1000, 1000]);
  assert.equal(v.data!.top[0].symbol, "SOFI");
  // The Stocks tab's list carries the week, publication and the top rows only, never the per-stock store.
  const panel = await loadFinraOtc({ sql, fetch: ff.fetch, now: NOW + 60_000, gapMs: 0 });
  assert.equal(ff.calls.length, 14, "kept for a day: no new request");
  assert.deepEqual([panel.data!.week, panel.data!.published, panel.data!.tierWords], ["2026-11-16", "2026-12-07", "NMS Tier 1"]);
  assert.ok(!("tiers" in (panel.data as object)));
  // A page gets only its stocks.
  const few = await finraWeeksFor(["aapl", "TINY", "NOPE"], { sql, fetch: ff.fetch, now: NOW + 60_000 });
  assert.deepEqual(Object.keys(few.weeks).sort(), ["AAPL", "TINY"]);
  assert.equal(few.weeks.TINY.tierWords, "NMS Tier 2");
});

test("loader: pages of 5,000 are followed with offset; a page that fails (asked once more after a 5xx, polite-fetch.ts) leaves that week unused, never part-counted", async () => {
  const full = Array.from({ length: FINRA_PAGE_LIMIT }, (_, i) => ({ issueSymbolIdentifier: `S${i}`, totalWeeklyShareQuantity: 1 }));
  const ff = finraRoutes({
    page: (b) => {
      if (field(b, "tierIdentifier") !== "T2" || field(b, "summaryTypeCode") !== "ATS_W_SMBL") return null;
      const week = field(b, "weekStartDate");
      if (week === "2026-11-02") return new Response(JSON.stringify(b.offset === 0 ? full : [{ issueSymbolIdentifier: "S0", totalWeeklyShareQuantity: 2 }]), { status: 200 });
      if (week === "2026-10-19") return b.offset === 0 ? new Response(JSON.stringify(full), { status: 200 }) : new Response("", { status: 500 });
      return new Response(JSON.stringify([{ issueSymbolIdentifier: "S0", totalWeeklyShareQuantity: 7 }]), { status: 200 });
    },
  });
  const v = await loadFinraAts({ sql: await memory(), fetch: ff.fetch, now: NOW, gapMs: 0 });
  const pages = ff.calls.filter((c) => field(JSON.parse(c.body!), "tierIdentifier") === "T2" && JSON.parse(c.body!).limit === FINRA_PAGE_LIMIT && field(JSON.parse(c.body!), "summaryTypeCode") === "ATS_W_SMBL").map((c) => `${field(JSON.parse(c.body!), "weekStartDate")}@${JSON.parse(c.body!).offset}`);
  assert.deepEqual(pages, ["2026-11-02@0", "2026-11-02@5000", "2026-10-26@0", "2026-10-19@0", "2026-10-19@5000", "2026-10-19@5000", "2026-10-12@0"]);
  const t2 = v.data!.tiers.T2!;
  assert.equal(t2.rows.S0[1], 3, "the same stock on two pages is summed");
  assert.equal(t2.weeks[2].complete, false);
  assert.equal(t2.rows.S0[3], null, "the week with a failed page gives no figure");
  const sw = symbolWeeks(v.data, "S0")!;
  assert.equal(sw.weeks[2].ats, null);
});

test("refusal: a 429 pauses the reader for a day; nothing retries and no other host is tried", async () => {
  const ff = fakeFetch([[/api\.finra\.org/, status(429)]]);
  const sql = await memory();
  const v = await loadFinraAts({ sql, fetch: ff.fetch, now: NOW, gapMs: 0 });
  assert.equal(ff.calls.length, 1);
  assert.equal(v.data, null);
  assert.match(v.note!, /FINRA turned a request down just now \(answer 429\).*not asking it again for a day/);
  const again = await loadFinraAts({ sql, fetch: ff.fetch, now: NOW + 3600_000, gapMs: 0 });
  assert.equal(ff.calls.length, 1, "paused: no request");
  assert.match(again.note!, /not asking it again for a day/);
  const panel = await loadFinraOtc({ sql, fetch: ff.fetch, now: NOW + 7200_000, gapMs: 0 });
  assert.equal(panel.data, null);
  assert.equal(ff.calls.length, 1);
});

test("warm-up (2026-12-08): the collector reads FINRA; a page view only reads the store, so the first visitor never waits or sees an empty line", async () => {
  const ff = finraRoutes();
  const sql = await memory();
  // A page view before any read: no request to FINRA, and the line says the collector reads it.
  const cold = await finraWeeksFor(["AAPL"], { sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 0, "a page view never asks FINRA");
  assert.match(cold.note!, /collector reads them/);
  const coldPanel = await loadFinraOtc({ sql, fetch: ff.fetch, now: NOW, gapMs: 0 });
  assert.equal(ff.calls.length, 0);
  assert.equal(coldPanel.data, null);
  // The collector step: FINRA first (Census and crops have no routes here: 404s, so "partial", never "failed").
  const finraCalls = () => ff.calls.filter((c) => c.url.includes("api.finra.org")).length;
  const note = await warmKeylessFeeds(Date.now() + 34_000, { sql, fetch: ff.fetch, now: NOW, gapMs: 0 });
  assert.match(note, /^keyless feeds partial: FINRA weekly read; Census indicators (waits its turn|not read this time)/);
  assert.equal(noteState(note), "degraded");
  assert.equal(finraCalls(), 14);
  const before = ff.calls.length;
  // Now every page view is answered from the store.
  const warm = await finraWeeksFor(["AAPL"], { sql, fetch: ff.fetch, now: NOW + 60_000 });
  assert.equal(warm.weeks.AAPL.weeks[0].ats, 30_992_310);
  assert.equal(warm.note, null);
  // Days later, with the store past twice its daily refresh: still no request from a page view, and it says so.
  const late = await loadFinraOtc({ sql, fetch: ff.fetch, now: NOW + 3 * 86400_000, gapMs: 0 });
  assert.equal(ff.calls.length, before);
  assert.equal(late.data!.week, "2026-11-16");
  assert.match(late.note!, /later than planned/);
  // The next collector pass reads it again (only FINRA is due inside this deadline's room).
  const again = await warmKeylessFeeds(Date.now() + 34_000, { sql, fetch: ff.fetch, now: NOW + 3 * 86400_000, gapMs: 0 });
  assert.match(again, /FINRA weekly read/);
});

const aapl = (): SymbolWeeks => ({
  symbol: "AAPL", tier: "T1", tierWords: "NMS Tier 1", otc: 77_404_365,
  weeks: [
    { week: "2026-11-16", published: "2026-12-07", lastReported: "2026-11-20", ats: 30_992_310 },
    { week: "2026-11-09", published: null, lastReported: null, ats: 28_838_115 },
    { week: "2026-11-02", published: null, lastReported: null, ats: 62_664_057 },
    { week: "2026-10-26", published: null, lastReported: null, ats: 32_964_086 },
  ],
});

test("the share: FINRA's week over the SAME five sessions' volume (AAPL 12.7%), 4-week share as a ratio of sums, never another week's volume", () => {
  const w = weekVolume(VOLS, "2026-11-16")!;
  assert.deepEqual(w, { volume: 243_509_000, sessions: 5, expected: 5 });
  const a = atsShare(aapl(), VOLS)!;
  assert.ok(Math.abs(a.ats! - 30_992_310 / 243_509_000) < 1e-12);
  assert.equal(a.ats!.toFixed(3), "0.127");
  assert.ok(Math.abs(a.offExchange! - (30_992_310 + 77_404_365) / 243_509_000) < 1e-12);
  // Ratio of sums over the four weeks, not the mean of 12.7%, 15.6%, 18.5% and 14.4%.
  const vol4 = 243_509_000 + 184_865_200 + 337_938_100 + 228_866_000;
  assert.ok(Math.abs(a.avg4! - (30_992_310 + 28_838_115 + 62_664_057 + 32_964_086) / vol4) < 1e-12);
  assert.equal(atsSentence(a), "ATS (dark pool) share of volume, week of 2026-11-16 (published 2026-12-07): 12.7%; 4-week share 15.6%. All off-exchange trading (ATS plus other OTC firms): 44.5%.");
  // Only the newest sessions read (a page whose chart starts after the week): no figure, not this week's volume.
  const recent = VOLS.filter(([d]) => d >= "2026-11-23");
  const b = atsShare(aapl(), recent)!;
  assert.equal(b.ats, null);
  assert.equal(b.avg4, null);
  assert.match(b.why!, /daily volume for that week is not all read/);
  assert.match(atsSentence(b), /: – \(the daily volume for that week is not all read\)\.$/);
  // One session of the week missing: no figure.
  assert.equal(weekVolume(VOLS.filter(([d]) => d !== "2026-11-18"), "2026-11-16"), null);
  // A holiday week counts only its sessions (Thanksgiving 2026-11-26: four sessions).
  assert.deepEqual(weekVolume([["2026-11-23", 1], ["2026-11-24", 1], ["2026-11-25", 1], ["2026-11-27", 1]], "2026-11-23"), { volume: 4, sessions: 4, expected: 4 });
  // A split on or after the week: the volumes are split-adjusted and FINRA's shares are not, so no figure.
  const c = atsShare(aapl(), VOLS, ["2026-11-20"])!;
  assert.equal(c.ats, null);
  assert.match(c.why!, /split/);
  assert.equal(atsShare(aapl(), VOLS, ["2026-01-05"])!.ats!.toFixed(3), "0.127", "an older split changes nothing");
  // A share above 100% means the two sources disagree: no figure.
  const big = { ...aapl(), weeks: [{ ...aapl().weeks[0], ats: 300_000_000 }] };
  assert.equal(atsShare(big, VOLS)!.ats, null);
  // A missing older week: no 4-week share, the newest still shows.
  const gap = aapl();
  gap.weeks[2] = { ...gap.weeks[2], ats: null };
  const d = atsShare(gap, VOLS)!;
  assert.equal(d.avg4, null);
  assert.equal(d.ats!.toFixed(3), "0.127");
  assert.equal(atsShare(null, VOLS), null);
  assert.match(atsShare(aapl(), [])!.why!, /no daily volume/);
});
