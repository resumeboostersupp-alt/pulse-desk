// Tabs upgrade 2026-12-07: the pure helpers (thumbnails from the stored scan, opening rows on the Chart, failed-feed
// lines, "showing N of M", sorting, saved views), the batched Futures and Currencies reads, and the Model page's
// connection-report plan. No network: every reader is a fake.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { failedFeedLine, findBoardRow, liveKindToQuoteKind, readSavedView, showingLine, sortBy, thumbCloses, thumbsToAsk, THUMB_SESSIONS } from "./tabs-upgrade.ts";
import { cotManyUrl, cotRowsByCode, forgetTabExtras, loadFuturesExtra, loadFxExtra } from "./tab-extras.server.ts";
import { pageConnectionPlan } from "./connections.ts";
import type { Close } from "./tab-extras.ts";

const NOW = Date.parse("2026-12-05T15:00:00Z");
const DAY = 86_400_000;
const series = (start = 100, days = 400): Close[] => Array.from({ length: days }, (_, i) => ({ t: NOW - DAY - (days - 1 - i) * DAY, c: start * Math.pow(1.001, i) }));

test("thumbCloses keeps the last 63 good closes, rounded to five figures", () => {
  const bars = Array.from({ length: 100 }, (_, i) => ({ c: 100 + i + 0.123456 }));
  const out = thumbCloses(bars);
  assert.equal(out.length, THUMB_SESSIONS);
  assert.equal(out[out.length - 1], 199.12);
  assert.deepEqual(thumbCloses([{ c: 0 }, { c: Number.NaN }, { c: 5 }]), []);
  assert.deepEqual(thumbCloses([{ c: -1 }, { c: 0.000054359643 }, { c: 0.000055 }]), [0.000054360, 0.000055]);
  assert.deepEqual(thumbCloses(null), []);
});

test("thumbsToAsk asks only for rows without their own closes, at most max, no repeats", () => {
  const r = thumbsToAsk(["A", "B", "A", "C", "D"], { A: [1, 2], C: [3] }, 2);
  assert.deepEqual(r.have, { A: [1, 2] });
  assert.deepEqual(r.ask, ["B", "C"]);
});

test("Live rows map to the Chart's kinds and find their board row by id or Yahoo symbol", () => {
  assert.equal(liveKindToQuoteKind("stock"), "equity");
  assert.equal(liveKindToQuoteKind("fund"), "equity");
  assert.equal(liveKindToQuoteKind("future"), "futures");
  assert.equal(liveKindToQuoteKind("fx"), "fx");
  assert.equal(liveKindToQuoteKind("coin"), "crypto");
  const board = [{ id: "EURUSD", feed: "EURUSD=X" }, { id: "AAPL", feed: "AAPL" }];
  assert.equal(findBoardRow(board, "EURUSD=X")?.id, "EURUSD");
  assert.equal(findBoardRow(board, "AAPL")?.id, "AAPL");
  assert.equal(findBoardRow(board, "ZZZ"), null);
  assert.equal(findBoardRow(null, "AAPL"), null);
});

test("failedFeedLine says what failed, when and why; nothing when the feed answered", () => {
  const line = failedFeedLine("economic calendar", { at: NOW, why: "timeout" }, () => "3:00 PM");
  assert.equal(line, "The economic calendar did not load at 3:00 PM (timeout). Anything empty below is empty because of that, not because there is nothing to show.");
  assert.match(failedFeedLine("x", { at: NOW, why: "no answer" }, () => "t") ?? "", /did not load at t\. /);
  assert.equal(failedFeedLine("x", undefined, () => "t"), null);
});

test("showingLine", () => {
  assert.equal(showingLine(12, 40, "groups"), "Showing 12 of 40 groups");
  assert.equal(showingLine(40, 40, "groups"), "All 40 groups");
  assert.equal(showingLine(0, 0, "groups"), "No groups");
  assert.equal(showingLine(1000, 1500, "rows"), "Showing 1,000 of 1,500 rows");
});

test("sortBy is stable, sorts numbers and text, and puts missing values last both ways", () => {
  const rows = [{ k: "b", v: 2 }, { k: "a", v: null }, { k: "c", v: 1 }, { k: "d", v: 2 }, { k: "e", v: Number.NaN }];
  assert.deepEqual(sortBy(rows, (r) => r.v, "asc").map((r) => r.k), ["c", "b", "d", "a", "e"]);
  assert.deepEqual(sortBy(rows, (r) => r.v, "desc").map((r) => r.k), ["b", "d", "c", "a", "e"]);
  assert.deepEqual(sortBy([{ s: "B10" }, { s: "b2" }, { s: "A" }], (r) => r.s, "asc").map((r) => r.s), ["A", "b2", "B10"]);
});

test("readSavedView takes only known keys and directions", () => {
  const fb = { key: "added" as const, dir: "asc" as const };
  const keys = ["added", "value"] as const;
  assert.deepEqual(readSavedView(JSON.stringify({ key: "value", dir: "desc", query: "nv" }), keys, fb), { key: "value", dir: "desc", query: "nv" });
  assert.deepEqual(readSavedView(JSON.stringify({ key: "evil", dir: "sideways" }), keys, fb), { key: "added", dir: "asc", query: "" });
  assert.deepEqual(readSavedView("{not json", keys, fb), { key: "added", dir: "asc", query: "" });
  assert.deepEqual(readSavedView(null, keys, fb), { key: "added", dir: "asc", query: "" });
});

test("one CFTC request for every contract code, split back by code", () => {
  const url = cotManyUrl(["088691", "067651", "088691", "x'; drop"], NOW);
  const where = new URL(url).searchParams.get("$where") ?? "";
  assert.match(where, /cftc_contract_market_code in\('088691','067651','xdrop'\)/);
  assert.equal(new URL(url).searchParams.get("$limit"), String(3 * 63));
  const row = (code: string, date: string, l: number) => ({ cftc_contract_market_code: code, report_date_as_yyyy_mm_dd: `${date}T00:00:00.000`, open_interest_all: "1000", noncomm_positions_long_all: String(l), noncomm_positions_short_all: "0", comm_positions_long_all: "0", comm_positions_short_all: "0" });
  const by = cotRowsByCode([row("A", "2026-12-02", 250), row("B", "2026-12-02", 10), row("A", "2026-11-25", 200), { nope: 1 }]);
  assert.deepEqual([...by.keys()].sort(), ["A", "B"]);
  assert.deepEqual(by.get("A")?.map((w) => w.largeSpecNet), [200, 250]);
  assert.deepEqual(cotRowsByCode("nonsense"), new Map());
});

test("futures batch: prices and positioning each in ONE batched read, kept five minutes and a day", async () => {
  forgetTabExtras();
  const closeCalls: string[][] = [];
  const cotCalls: string[][] = [];
  const deps = {
    now: () => NOW,
    closesMany: async (feeds: string[]) => (closeCalls.push(feeds), new Map(feeds.filter((f) => f !== "HG=F").map((f) => [f, series()]))),
    cotMany: async (codes: string[]) => (cotCalls.push(codes), new Map(codes.map((c) => [c, [
      { date: "2026-11-25", largeSpecNet: 200, commercialNet: 0, openInterest: 1000, netShareOfOpenInterest: 0.2 },
      { date: "2026-12-02", largeSpecNet: 250, commercialNet: 0, openInterest: 1000, netShareOfOpenInterest: 0.25 },
    ]]))),
    yields: async () => [],
    vixCsv: async () => null,
  };
  const items = [{ id: "GC=F", symbol: "GC=F", name: "Gold", feed: "GC=F" }, { id: "HG=F", symbol: "HG=F", name: "Copper", feed: "HG=F" }, { id: "CL=F", symbol: "CL=F", name: "Oil", feed: "CL=F" }];
  const out = await loadFuturesExtra({ items }, deps);
  assert.deepEqual(closeCalls, [["GC=F", "HG=F", "CL=F"]]);
  assert.equal(cotCalls.length, 1);
  assert.equal(out.rows[0].cot?.change, 50);
  assert.deepEqual(out.missing, ["HG=F"]);
  // Within five minutes only the missing market is asked again (a failed read is kept a minute); a day for positioning.
  await loadFuturesExtra({ items }, { ...deps, now: () => NOW + 30_000 });
  assert.equal(closeCalls.length, 1);
  await loadFuturesExtra({ items }, { ...deps, now: () => NOW + 2 * 60_000 });
  assert.deepEqual(closeCalls[1], ["HG=F"]);
  await loadFuturesExtra({ items }, { ...deps, now: () => NOW + 6 * 60_000 });
  assert.deepEqual(closeCalls[2], ["GC=F", "HG=F", "CL=F"]);
  assert.equal(cotCalls.length, 1);
});

test("a batched read that throws leaves every row at '–', never a crash", async () => {
  forgetTabExtras();
  const fail = async () => {
    throw new Error("down");
  };
  const out = await loadFxExtra({ items: [{ id: "EURUSD", symbol: "EUR", name: "Euro", feed: "EURUSD=X" }] }, { now: () => NOW, closesMany: fail, cotMany: fail, bank: fail, fed: fail, moreRates: fail });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].changes.price, null);
  assert.deepEqual(out.missing, ["EUR"]);
});

test("the Model page's connection plan: copy at once, a refresh after it when past 30 minutes, inline only without a usable copy", () => {
  const base = { hasCopy: true, ageMinutes: 10, keyAdded: false, running: false, keepMinutes: 30, serveMinutes: 1440 };
  assert.equal(pageConnectionPlan(base), "serve");
  assert.equal(pageConnectionPlan({ ...base, ageMinutes: 45 }), "serve+refresh");
  assert.equal(pageConnectionPlan({ ...base, ageMinutes: 45, running: true }), "serve");
  assert.equal(pageConnectionPlan({ ...base, ageMinutes: 1440 }), "inline");
  assert.equal(pageConnectionPlan({ ...base, hasCopy: false }), "inline");
  assert.equal(pageConnectionPlan({ ...base, keyAdded: true }), "inline");
  assert.equal(pageConnectionPlan({ ...base, ageMinutes: Number.NaN }), "inline");
});
