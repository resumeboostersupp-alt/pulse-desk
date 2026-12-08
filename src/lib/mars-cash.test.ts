// USDA cash prices (mars-cash.ts, mars-cash.server.ts).
//
//   node --experimental-strip-types --test src/lib/mars-cash.test.ts
//
// Fixtures (src/lib/__fixtures__/commodities/mpr-*): recorded from the live keyless data mart (mpr.datamart.ams.usda.gov) on 2026-12-07 between 21:06 and 21:15
// CST, one request each, then TRIMMED by hand to the rows these parsers read (other sections and rows removed; every
// kept row and attribute is as served). A changed field name fails here, not silently on the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basisCentsLb, basisFuture, livestockLastTrade, cashRefreshMs, cashUrl, CASH_REPORTS, num, parseBeef, parseDairy, parseHogs, parsePork, parseSteers, parseXml, reportDays } from "./mars-cash.ts";
import { readCash } from "./mars-cash.server.ts";
import { FeedRefused, loadFeed, makeGetter, type Getter } from "./feed-cache.server.ts";
import { COMMODITIES } from "./outside/commodities.ts";

const F = new URL("./__fixtures__/commodities/", import.meta.url);
const rec = (n: string) => readFileSync(new URL(n, F), "utf8");
const CT150 = rec("mpr-LM_CT150.xml");
const CT100 = rec("mpr-LM_CT100.xml");
const HG201 = rec("mpr-LM_HG201.xml");
const XB403 = rec("mpr-LM_XB403.xml");
const PK602 = rec("mpr-LM_PK602.xml");
const DAIRY: unknown = JSON.parse(rec("mpr-ndpsr-2993.json"));

const NOW = Date.UTC(2026, 11, 8, 3, 15); // Monday 7 Dec 2026, 21:15 CST
const byId = (id: string) => CASH_REPORTS.find((r) => r.id === id)!;

test("numbers: thousands separators and leading dots read; null and junk do not", () => {
  assert.equal(num("1,038"), 1038);
  assert.equal(num(".70"), 0.7);
  assert.equal(num("-2.32"), -2.32);
  assert.equal(num("null"), null);
  assert.equal(num(""), null);
  assert.equal(num("12/07/2026"), null);
});

test("xml: nested, self-closing and escaped; badly nested is null", () => {
  const r = parseXml(`<?xml version='1.0'?><a x="1 &amp; 2"><b y='z'/><c></c></a>`);
  assert.equal(r?.kids[0].a.x, "1 & 2");
  assert.equal(r?.kids[0].kids.length, 2);
  assert.equal(parseXml("<a><b></a></b>"), null);
  assert.equal(reportDays(CT150, "LM_CT100"), null, "the wrong slug is not read as this report");
  assert.equal(reportDays("<html><title>Just a moment</title></html>", "LM_CT150"), null);
});

test("cattle: the weekly 5-area live steer price (LM_CT150, recorded)", () => {
  assert.deepEqual(parseSteers(CT150, "LM_CT150"), { date: "2026-12-07", price: 218.39, head: 22113, lo: 212, hi: 222 });
});

test("cattle: the daily price is the newest day with a live steer price (LM_CT100, recorded)", () => {
  assert.deepEqual(parseSteers(CT100, "LM_CT100"), { date: "2026-12-04", price: 216.34, head: 2291, lo: 212, hi: 220 });
  // A thin newest day (no live steers priced) falls back to the day before. Hand-edited from the recording.
  const thin = CT100.replace('head_count="2,291"', 'head_count="null"').replace('weighted_avg_price="216.34"', 'weighted_avg_price="null"');
  assert.equal(parseSteers(thin, "LM_CT100")?.date, "2026-12-03");
  assert.equal(parseSteers(thin, "LM_CT100")?.price, 218.15);
});

test("hogs: two newest slaughter days, negotiated and market-formula types, weighted by carcass pounds (LM_HG201, recorded)", () => {
  const h = parseHogs(HG201);
  assert.ok(h);
  assert.equal(h.date, "2026-12-07");
  assert.deepEqual(h.slaughterDays, ["2026-12-03", "2026-12-04"]);
  assert.equal(h.head, 11205 + 200891 + 3517 + 125583, "the unpriced negotiated-formula head and the all-types totals are left out");
  // By hand: sum(head x carcass lb x net price) / sum(head x carcass lb) over the four priced rows = 52.889.
  assert.equal(h.price, 52.89);
  assert.ok(h.price < 58.43, "not the all-purchase-types average");
});

test("boxed beef and pork cutouts take the newest report (LM_XB403, LM_PK602, recorded)", () => {
  assert.deepEqual(parseBeef(XB403), { date: "2026-12-07", choice: 366.04, select: 353.75 });
  assert.deepEqual(parsePork(PK602), { date: "2026-12-07", carcass: 71.44 });
});

test("dairy: the newest week of each product, from the weekly sales report (JSON, recorded)", () => {
  assert.deepEqual(parseDairy(DAIRY), { week: "2026-11-28", cheese: 1.6489, butter: 1.3229, whey: 0.763, nfdm: 2.0333 });
  assert.equal(parseDairy({ results: [] }), null);
});

test("basis: dollars per hundredweight minus cents a pound, as they stand; other units give none", () => {
  const le = COMMODITIES.find((c) => c.id === "LE")!;
  const he = COMMODITIES.find((c) => c.id === "HE")!;
  const dc = COMMODITIES.find((c) => c.id === "DC")!;
  assert.equal(le.unit, "cents a pound");
  assert.equal(he.unit, "cents a pound");
  // $218.39/cwt = 21,839 cents / 100 lb = 218.39 cents a pound.
  assert.equal(basisCentsLb(218.39, 215.1, le.unit), 3.29);
  assert.equal(basisCentsLb(52.89, 60.2, he.unit), -7.31);
  assert.equal(basisCentsLb(1.6489, 17.5, dc.unit), null, "Class III milk is $ per hundredweight of milk, not cheese");
  assert.equal(basisCentsLb(null, 215, le.unit), null);
  assert.equal(basisCentsLb(218, 0, le.unit), null);
});

test("addresses: the documented filter, Central dates, the dairy JSON route; weekends wait for Monday", () => {
  const u = cashUrl(byId("LM_HG201"), NOW);
  assert.ok(u.startsWith("https://mpr.datamart.ams.usda.gov/ws/report/v1/hogs/LM_HG201?filter="));
  const f = JSON.parse(decodeURIComponent(u.split("filter=")[1]));
  assert.deepEqual(f, { filters: [{ fieldName: "Report date", operatorType: "BETWEEN", values: ["11/30/2026", "12/07/2026"] }] });
  assert.equal(cashUrl(byId("NDPSR"), NOW), "https://mpr.datamart.ams.usda.gov/services/v1.1/reports/2993?q=week_ending_date=11/16/2026:12/07/2026&allSections=true");
  for (const r of CASH_REPORTS) assert.ok(!/key|api_key|Authorization/i.test(cashUrl(r, NOW)), "no key anywhere");
  assert.equal(cashRefreshMs(NOW), 12 * 3600_000);
  assert.equal(cashRefreshMs(Date.UTC(2026, 11, 12, 18)), 60 * 3600_000, "Saturday");
});

const answers = (map: Record<string, { status: number; body: string }>) => {
  const asked: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    asked.push(url);
    const h = new Headers(init?.headers);
    assert.equal(h.get("Authorization"), null, "no credentials are sent");
    const hit = Object.entries(map).find(([k]) => url.includes(k));
    const a = hit?.[1] ?? { status: 404, body: "" };
    return new Response(a.body, { status: a.status });
  }) as unknown as typeof fetch;
  return { f, asked };
};
const ALL = { LM_CT150: { status: 200, body: CT150 }, LM_CT100: { status: 200, body: CT100 }, LM_HG201: { status: 200, body: HG201 }, LM_XB403: { status: 200, body: XB403 }, LM_PK602: { status: 200, body: PK602 }, "reports/2993": { status: 200, body: JSON.stringify(DAIRY) } };

test("read: six reports one at a time, every figure parsed", async () => {
  const { f, asked } = answers(ALL);
  const d = await readCash(makeGetter(f, 5000, Date.now() + 10_000), NOW);
  assert.equal(asked.length, 6);
  assert.ok(asked.every((u) => new URL(u).host === "mpr.datamart.ams.usda.gov"));
  assert.ok(d);
  assert.deepEqual(d.failed, []);
  assert.equal(d.steersWeek?.price, 218.39);
  assert.equal(d.hogs?.price, 52.89);
  assert.equal(d.dairy?.cheese, 1.6489);
});

test("read: a refusal (403) stops the read at once; no other report and no other host is asked", async () => {
  const { f, asked } = answers({ ...ALL, LM_CT100: { status: 403, body: "" } });
  await assert.rejects(readCash(makeGetter(f, 5000, Date.now() + 10_000), NOW), (e) => e instanceof FeedRefused && e.status === 403);
  assert.equal(asked.length, 2);
});

test("read: a bot-check page counts as a refusal", async () => {
  const { f } = answers({ ...ALL, LM_CT150: { status: 200, body: "<html><title>Just a moment...</title></html>" } });
  await assert.rejects(readCash(makeGetter(f, 5000, Date.now() + 10_000), NOW), FeedRefused);
});

test("read: fewer than four reports parsed is a failed read (the last figures are kept); a changed field is named", async () => {
  const renamed = CT150.replaceAll("weighted_avg_price", "wtd_avg_price");
  const { f } = answers({ ...ALL, LM_CT150: { status: 200, body: renamed } });
  const d = await readCash(makeGetter(f, 5000, Date.now() + 10_000), NOW);
  assert.deepEqual(d?.failed, ["LM_CT150"]);
  assert.equal(d?.steersWeek, null);
  const { f: f2 } = answers({ LM_CT150: ALL.LM_CT150, LM_CT100: ALL.LM_CT100, LM_HG201: ALL.LM_HG201 });
  assert.equal(await readCash(makeGetter(f2, 5000, Date.now() + 10_000), NOW), null);
});

test("feed: a 403 pauses the feed for a day and the paused feed asks nothing", async () => {
  const kv = new Map<string, unknown>();
  const sql = (async (strings: TemplateStringsArray, ...vals: unknown[]) => {
    const q = strings.join("?");
    if (q.startsWith("select")) return kv.has(vals[0] as string) ? [{ value: kv.get(vals[0] as string) }] : [];
    kv.set(vals[0] as string, vals[1]);
    return [];
  }) as never;
  const { f, asked } = answers({ ...ALL, LM_CT150: { status: 403, body: "" } });
  const spec = (now: number) => ({ key: "feed:commod-cash", source: "USDA", refreshMs: cashRefreshMs(now), read: (get: Getter) => readCash(get, now) });
  const v1 = await loadFeed(spec(NOW), { sql, fetch: f, now: NOW });
  assert.match(v1.note ?? "", /turned a request down just now \(answer 403\)/);
  assert.equal(asked.length, 1);
  const v2 = await loadFeed(spec(NOW + 3600_000), { sql, fetch: f, now: NOW + 3600_000 });
  assert.match(v2.note ?? "", /not asking it again for a day/);
  assert.equal(asked.length, 1, "no request while paused");
});

test("basis month (2026-12-08): the nearest unexpired curve month, named; Yahoo's continuous symbol only as a labelled fallback", () => {
  // CME: lean hogs stop on the 10th business day of the month, live cattle on the last business day.
  assert.equal(livestockLastTrade("HE", "2026-12"), "2026-12-14");
  assert.equal(livestockLastTrade("LE", "2026-12"), "2026-12-31");
  assert.equal(livestockLastTrade("HE", "2027-02"), "2027-02-12", "Presidents' Day (Feb 15) is after the 10th business day");
  assert.equal(livestockLastTrade("LE", "2027-04"), "2027-04-30");
  assert.equal(livestockLastTrade("DC", "2026-12"), null);
  // The live case of 2026-12-07: HE=F already showed Feb 2027 at 59.200 while Dec 2026 still traded at 54.350.
  const dec7 = Date.parse("2026-12-08T15:00:00Z");
  const hogCurve = { points: [
    { symbol: "HEZ26.CME", label: "Dec 2026", price: 54.35, date: "2026-12-07", month: "2026-12" },
    { symbol: "HEG27.CME", label: "Feb 2027", price: 59.2, date: "2026-12-07", month: "2027-02" },
  ] };
  const f = basisFuture("HE", hogCurve, { price: 59.2, asOf: dec7 }, dec7)!;
  assert.deepEqual([f.label, f.price, f.named], ["Dec 2026", 54.35, true]);
  assert.equal(basisCentsLb(52.89, f.price, "cents a pound"), -1.46, "cash 52.89 against Dec 54.35, not Feb 59.20 (which gave -6.31)");
  // After Dec's last trading day (Dec 14 close), February is the nearest.
  const dec15 = Date.parse("2026-12-15T15:00:00Z");
  assert.equal(basisFuture("HE", hogCurve, { price: 59.2, asOf: dec15 }, dec15)!.label, "Feb 2027");
  // Live cattle: December trades to Dec 31.
  const cattle = { points: [{ symbol: "LEZ26.CME", label: "Dec 2026", price: 215.1, date: "2026-12-07", month: "2026-12" }, { symbol: "LEG27.CME", label: "Feb 2027", price: 217.4, date: "2026-12-07", month: "2027-02" }] };
  assert.equal(basisFuture("LE", cattle, { price: 217.4, asOf: dec7 }, dec7)!.label, "Dec 2026");
  // No curve: the continuous price, said to be an unnamed front month; nothing at all: null.
  const fallback = basisFuture("HE", null, { price: 59.2, asOf: dec7 }, dec7)!;
  assert.equal(fallback.named, false);
  assert.match(fallback.label, /continuous front month/);
  assert.equal(basisFuture("HE", { points: [] }, { price: null, asOf: null }, dec7), null);
});
