// commodities4 (2026-12-20): the Commodities tab's weekly petroleum while EIA refuses (petroleum-kept.ts,
// commodities.server.ts loadPetroleumBest), a refusing feed's "since" (feed-cache.server.ts refusedSince) and the
// overview's Curve word (commodity-overview.ts curveWords). Every time below is injected; nothing reads the clock.
//
//   node --experimental-strip-types --test src/lib/commodities4.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPetroleumBest } from "./commodities.server.ts";
import { loadFeed, FeedRefused } from "./feed-cache.server.ts";
import { curveWords, overviewRows } from "./commodity-overview.ts";
import { supplyFacts } from "./commodity-reads.ts";
import { COMMODITIES } from "./outside/commodities.ts";
import { KEPT_SOURCE, MACRO_EIA_PAUSE_KEY, MACRO_STOCKS_KEY, keptNote, petroleumFromMacro, wpsrUsualDay } from "./petroleum-kept.ts";
import { fakeFetch, memory } from "./__fixtures__/free-feeds/kit.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;
// A Sunday after the week ending Friday 12-11 was published (Wednesday 12-16), before the next report.
const NOW = Date.parse("2026-12-20T23:00:00Z");
const MACRO_READ = "2026-12-18T14:20:00.000Z";

const macroCopy = (over: Record<string, unknown> = {}) => ({
  v: 1,
  readAt: MACRO_READ,
  data: {
    page: "https://www.eia.gov/petroleum/supply/weekly/",
    lines: [
      { id: "crude", name: "Crude oil", latest: { period: "2026-12-11", value: 422_500 }, prior: { period: "2026-12-04", value: 424_600 } },
      { id: "gasoline", name: "Gasoline", latest: { period: "2026-12-11", value: 226_300 }, prior: { period: "2026-12-04", value: 223_200 } },
      { id: "distillate", name: "Distillate", latest: { period: "2026-12-11", value: 113_300 }, prior: { period: "2026-11-20", value: 112_700 } },
    ],
    ...over,
  },
});

async function put(sql: unknown, key: string, value: unknown) {
  await (sql as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)`insert into kv (key, value) values (${key}, ${JSON.stringify(value)}::jsonb)`;
}
const eiaRefuses = (): [RegExp, (u: string) => Response] => [/www\.eia\.gov/, () => new Response("Access Denied", { status: 403 })];

test("the Macro tab's kept copy of EIA's API becomes the week's stats; a week change only across exactly 7 days", () => {
  const k = petroleumFromMacro(macroCopy())!;
  assert.equal(k.week, "2026-12-11");
  assert.equal(k.readAt, MACRO_READ);
  assert.equal(k.data.crude!.value, 422_500);
  assert.equal(k.data.crude!.weekChange, -2_100);
  assert.equal(k.data.gasoline!.weekChange, 3_100);
  assert.equal(k.data.distillate!.weekChange, null, "the week before is three weeks back: no week change");
  for (const id of ["crude", "gasoline", "distillate"] as const) {
    const s = k.data[id]!;
    assert.deepEqual([s.avg5, s.min5, s.max5, s.yearAgo, s.vsAvg5, s.vsYear], [null, null, null, null, null, null], "nothing the two-week copy cannot know");
  }
  assert.equal(petroleumFromMacro(macroCopy({ via: "FRED" })), null, "a FRED copy is not EIA's own");
  assert.equal(petroleumFromMacro({ ...macroCopy(), v: 2 }), null);
  assert.equal(petroleumFromMacro(JSON.stringify(macroCopy()))!.week, "2026-12-11", "kv may answer text");
  assert.equal(petroleumFromMacro(null), null);
  assert.equal(wpsrUsualDay("2026-12-11"), "2026-12-16", "EIA publishes the Wednesday after the week ends");
});

test("while EIA's pages refuse, the block shows EIA's own kept figures with when, since when and what is missing, and asks no other host", async () => {
  const sql = await memory();
  await put(sql, MACRO_STOCKS_KEY, macroCopy());
  await put(sql, MACRO_EIA_PAUSE_KEY, { until: new Date(NOW + 6 * HOUR).toISOString(), why: "refused" });
  const ff = fakeFetch([eiaRefuses()]);
  const v = await loadPetroleumBest({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(v.source, KEPT_SOURCE);
  assert.equal(v.data!.crude!.value, 422_500);
  assert.equal(v.readAt, MACRO_READ);
  assert.equal(v.everyMs, 7 * DAY, "a weekly report is judged on a week");
  assert.match(v.note ?? "", /week ending Fri, Dec 11 \(EIA publishes that week on Wed, Dec 16, 10:30 a\.m\. ET\)/);
  assert.match(v.note ?? "", /at 2026-12-18 14:20 UTC/);
  assert.match(v.note ?? "", /history pages have refused the site since 2026-12-20 23:00 UTC/);
  assert.match(v.note ?? "", /EIA's API is refusing too/);
  assert.match(v.note ?? "", /FRED does not republish these weekly series/);
  assert.ok(v.refusedSince, "the refusal's start rides along");
  assert.ok(ff.calls.every((c) => /www\.eia\.gov/.test(c.url)), "no request to any host but EIA's own (FRED is never asked)");
  assert.equal(ff.calls.length, 1, "EIA's refusal is asked once, then paused");
});

test("EIA's own current history wins; with no kept copy EIA's own refusal note stands", async () => {
  const sql = await memory();
  await put(sql, MACRO_STOCKS_KEY, macroCopy());
  const leaf = "<tr><td class='B6'>&nbsp;&nbsp;2026-Dec</td><td class='B5'>12/11&nbsp;</td><td class='B3'>431,000</td><td class='B5'>12/18&nbsp;</td><td class='B3'>430,000</td></tr>";
  const ff = fakeFetch([[/www\.eia\.gov/, leaf]]);
  const own = await loadPetroleumBest({ sql, fetch: ff.fetch, now: NOW });
  assert.notEqual(own.source, KEPT_SOURCE);
  assert.equal(own.data!.crude!.value, 430_000);
  const sql2 = await memory();
  const none = await loadPetroleumBest({ sql: sql2, fetch: fakeFetch([eiaRefuses()]).fetch, now: NOW });
  assert.equal(none.data, null);
  assert.match(none.note ?? "", /turned a request down/);
});

test("a refusing feed keeps the start of its refusals across pauses; a good read ends it", async () => {
  const sql = await memory();
  let refuse = true;
  const spec = { key: "feed:c4-test", source: "Test host", refreshMs: 6 * HOUR, read: async () => {
    if (refuse) throw new FeedRefused(403, "test.example");
    return { n: 1 };
  } };
  const first = await loadFeed(spec, { sql, now: NOW });
  assert.equal(first.refusedSince, new Date(NOW).toISOString());
  const later = await loadFeed(spec, { sql, now: NOW + DAY + HOUR });
  assert.equal(later.refusedSince, new Date(NOW).toISOString(), "the second refusal a day later keeps the first time");
  refuse = false;
  const good = await loadFeed(spec, { sql, now: NOW + 2 * DAY + 2 * HOUR });
  assert.deepEqual(good.data, { n: 1 });
  assert.equal(good.refusedSince, undefined);
});

test("the Curve word and its number describe the same months", () => {
  // Live 2026-12-20: natural gas read "Backw. −20.7%", heating oil "Contango +14.8%", RBOB "Flat +16.0%".
  assert.deepEqual(curveWords("backwardation", -0.207), { word: "Contango", near: "next month backw." });
  assert.deepEqual(curveWords("contango", 0.148), { word: "Backw.", near: "next month contango" });
  assert.deepEqual(curveWords("flat", 0.16), { word: "Backw.", near: "next month flat" });
  assert.deepEqual(curveWords("backwardation", 0.165), { word: "Backw.", near: null });
  assert.deepEqual(curveWords("contango", -0.05), { word: "Contango", near: null });
  assert.deepEqual(curveWords("contango", 0.002), { word: "Flat", near: "next month contango" });
  assert.deepEqual(curveWords("backwardation", null), { word: "Backw.", near: "next month" }, "no month a year out: says which months it is");
  assert.deepEqual(curveWords(null, null), { word: null, near: null });
  // The overview row still carries both measures for the cell.
  const ng = COMMODITIES.find((c) => c.id === "NG")!;
  const row = overviewRows({ rows: null, curves: { NG: { points: [], frontToNext: -0.02, frontToFar: null, shape: "backwardation", roll12: -0.207 } }, cot: null, seasons: null, now: NOW }, [ng])[0];
  assert.equal(curveWords(row.shape, row.roll12).word, "Contango");
});

test("a card's stock fact from the two-week copy says what it lacks instead of a row of dashes", () => {
  const k = petroleumFromMacro(macroCopy())!;
  const cl = COMMODITIES.find((c) => c.supply === "crude")!;
  const facts = supplyFacts(cl, { petroleum: k.data } as never);
  const crude = facts.find((f) => /crude stocks/i.test(f.label))!;
  assert.equal(crude.value, "422.5 M bbl");
  assert.match(crude.compare, /^−2\.10 M on the week \(no five-year or year-ago figures in this copy\)$/);
  assert.equal(keptNote(k, { pagesRefusedSince: null, apiPausedUntil: null }).includes("since"), false, "no 'since' without a recorded time");
});

test("each last close is checked against Marketstack's stored price for the same session, and the line names the gaps", async () => {
  const { secondSourceCheck, secondSourceLine } = await import("./commodity-second.ts");
  // The tab's Friday 2026-12-18 bars (stamped at 00:00 New York) and Marketstack's rows for that day (first read, 2026-12-20).
  const at = Date.parse("2026-12-18T05:00:00Z");
  const row = (id: string, price: number) => ({ id, changes: { price, lastAt: at, d1: 0, w1: 0, m1: 0, y1: 0, lo52: null, hi52: null, place52: null, closes: 400 } });
  const rows = [row("ZC", 441.25), row("BZ", 87.8), row("KC", 279.3), row("ZS", 1269), row("CT", 91.81), { id: "SB", changes: { ...row("SB", 17.76).changes, lastAt: Date.parse("2026-12-17T05:00:00Z") } }];
  const ms = [
    { id: "corn", asOf: "2026-12-18T00:00:00.000Z", value: 441.25 },
    { id: "brent", asOf: "2026-12-18T00:00:00.000Z", value: 90.02 },
    { id: "coffee", asOf: "2026-12-18T00:00:00.000Z", value: 286.3 },
    { id: "soybeans", asOf: "2026-12-18T00:00:00.000Z", value: 1271.25 },
    { id: "cotton", asOf: "2026-12-17T00:00:00.000Z", value: 90 },
    { id: "cotton", asOf: "2026-12-18T00:00:00.000Z", value: 91.82 },
    { id: "sugar", asOf: "2026-12-18T00:00:00.000Z", value: 17.75 },
    { id: "nickel", asOf: "2026-12-18T00:00:00.000Z", value: 15000 },
  ];
  const c = secondSourceCheck(rows as never, ms)!;
  assert.equal(c.day, "2026-12-18");
  assert.equal(c.checked, 5, "sugar's close is another session: not compared");
  assert.equal(c.otherDay, 1);
  assert.equal(c.agree, 3, "corn, soybeans (0.18%) and cotton (its newest row) agree");
  assert.deepEqual(c.apart.map((g) => [g.id, g.gap]), [["BZ", 0.0253], ["KC", 0.0251]]);
  assert.match(secondSourceLine(c), /^Second source: Marketstack's stored price for Dec 18 agrees within 0\.5% on 3 of 5 markets; apart: Brent crude oil 87\.80 here, 90\.02 there \(\+2\.5%\); Coffee \(arabica\) 279\.30 here, 286\.30 there \(\+2\.5%\)\. Marketstack does not name/);
  assert.equal(secondSourceCheck(rows as never, []), null);
  assert.equal(secondSourceCheck(null, ms), null);
});

test("a row with a price and no changes says why on the row", async () => {
  const { emptyWhy } = await import("./commodity-overview.ts");
  assert.equal(emptyWhy({ price: 5658, closes: 1, d1: null, w1: null }), "no changes: too few daily closes", "cocoa on 2026-12-20");
  assert.equal(emptyWhy({ price: 5658, closes: 400, barOff: true, d1: null, w1: null }), "no changes: Yahoo's daily closes are off its price");
  assert.equal(emptyWhy({ price: 5658, closes: 400, d1: 0.01, w1: null }), null);
  assert.equal(emptyWhy({ price: null, closes: 0 }), null, "no price: the row's dashes need no reason beyond the price's own");
});
