// Sources round 3 (2026-12-08). Fixtures in __fixtures__/sources3 are real answers recorded on 2026-12-08 (one
// polite request each), except where a test says it builds a shape from the provider's documentation (FRED's release
// dates and CoinGecko's /coins/{id}: the builder cannot use the owner's keys).
//   node --experimental-strip-types --test src/lib/sources3.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeFetch, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { changeOver, keepDays, parseDeribitOi } from "./outside/deribit-oi.ts";
import { closeOf, daysToAsk, parseBfxOiClose } from "./outside/bitfinex-oi.ts";
import { matchRespQuestion, nhsnUrl, parseNhsn, respRead } from "./outside/nhsn-resp.ts";
import { fredDatesUrl, matchBlsRelease, nextBlsDates, parseFredDates } from "./outside/bls-dates-fred.ts";
import { parseMpt, scriptVar, topRanges } from "./outside/atlanta-mpt.ts";
import { candidateCycles, headersIn, nextRange, parseNbmList, parseNbsBlock, type Probe } from "./outside/nbm-text.ts";
import { CRATES_UA, cratesUrl, parseCrates, weekDownloads } from "./outside/crates-io.ts";
import { cgDue, hasFigures, parseCgCommunity } from "./outside/coingecko-community.ts";
import { houseNews } from "./house-news.ts";
import { mptRead, nbmRead } from "./outside/sources3-readers.ts";
import { loadDeribitOi, loadBitfinexOi, loadNbm, loadNhsn, loadBlsDates, loadCgCommunity, loadSources3Part, NBM_STATIONS, warmSources3, S3_JOBS } from "./sources3.server.ts";
import { politeRequest } from "./polite-fetch.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name: string) => readFileSync(join(here, "__fixtures__/sources3", name), "utf8");
const json = (name: string) => JSON.parse(fx(name));
const NOW = Date.parse("2026-12-08T16:00:00Z");

test("Deribit: dollars as published, coins at the index, nearest expiry first, missing never zero", () => {
  const btc = parseDeribitOi(json("deribit-btc-future-2026-12-08.json"), "BTC", "2026-12-08")!;
  assert.equal(btc.perpUsd, 814_951_440);
  assert.equal(btc.totalUsd, 1_726_253_130);
  assert.equal(btc.futuresUsd, 1_726_253_130 - 814_951_440);
  assert.ok(Math.abs(btc.totalCoins! - 1_726_253_130 / 46630.21) < 1e-6);
  assert.deepEqual(btc.expiries.slice(0, 2).map((e) => e.name), ["BTC-9DEC26", "BTC-10DEC26"]);
  assert.ok(!btc.expiries.some((e) => e.name === "BTC-12DEC26"), "a zero-OI expiry is not listed");
  const eth = parseDeribitOi(json("deribit-eth-future-2026-12-08.json"), "ETH", "2026-12-08")!;
  assert.ok(eth.totalUsd > 0 && eth.perpUsd != null);
  assert.equal(parseDeribitOi({ result: [{ instrument_name: "BTC-PERPETUAL" }] }, "BTC", "d"), null, "no numeric OI at all is no read");
  assert.equal(parseDeribitOi({ error: "x" }, "BTC", "d"), null);
  const days = keepDays([{ ...btc, day: "2026-12-01", totalUsd: 1_500_000_000 }], [btc]);
  assert.deepEqual(days.map((d) => d.day), ["2026-12-08", "2026-12-01"]);
  assert.ok(Math.abs(changeOver(days, 7, (r) => r.totalUsd)!.change - (1_726_253_130 / 1.5e9 - 1)) < 1e-12);
  assert.equal(changeOver(days.slice(0, 1), 7, (r) => r.totalUsd), null);
});

test("Bitfinex: the newest row at or before midnight UTC is the day's close; backfill is paced and remembers empty days", () => {
  const end = Date.parse("2026-12-08T00:00:00Z");
  assert.equal(closeOf("2026-12-07"), end);
  const c = parseBfxOiClose(json("bitfinex-deriv-hist-2026-12-08.json"), end)!;
  assert.equal(c.at, 1796687998000, "the row a minute after midnight belongs to the next day");
  assert.ok(Math.abs(c.coins - 10153.50801198) < 1e-9);
  assert.equal(parseBfxOiClose([[end - 5 * 3600_000, ...Array(16).fill(null), 5]], end), null, "a row hours before midnight is not the close");
  assert.equal(parseBfxOiClose("nope", end), null);
  const ask = daysToAsk(["2026-12-07"], ["2026-12-06"], NOW, 3);
  assert.deepEqual(ask, ["2026-12-05", "2026-12-04", "2026-12-03"]);
  assert.equal(daysToAsk([], [], NOW, 500).length, 90);
});

test("CDC NHSN: weekly national admissions with the share reporting; a missing count stays null", () => {
  const weeks = parseNhsn(json("nhsn-usa-2026-12-08.json"));
  assert.equal(weeks[0].week, "2026-11-28");
  assert.deepEqual([weeks[0].flu, weeks[0].covid, weeks[0].rsv, weeks[0].reportingPct], [18732, 6675, 2280, 78.15]);
  assert.ok(weeks.length >= 50);
  assert.deepEqual(parseNhsn([{ weekendingdate: "2026-11-28T00:00:00.000", jurisdiction: "USA", totalconfflunewadm: "5", totalconfc19newadm: "" }])[0].covid, null);
  assert.equal(parseNhsn([{ weekendingdate: "2026-11-28T00:00:00.000", jurisdiction: "CA", totalconfflunewadm: "5" }]).length, 0);
  assert.match(nhsnUrl(), /ua7e-t2fy\.json\?%24select=.*jurisdiction%3D%27USA%27/);
  assert.equal(matchRespQuestion({ title: "Flu hospitalizations above 20,000 this week?", rules: "" }), "flu");
  assert.equal(matchRespQuestion({ title: "Will COVID hospital admissions rise?", rules: "" }), "covid");
  assert.equal(matchRespQuestion({ title: "Measles cases in 2026?", rules: "" }), null);
  const r = respRead("flu", weeks, "2026-12-08T12:00:00Z")!;
  assert.match(r.value, /^18,732 \(\+25% on the week before\)$/);
  assert.match(r.detail, /78% of hospitals/);
  assert.equal(r.chance, undefined);
});

test("BLS dates from FRED: the key is added only at request time; 8:30 a.m. Eastern in winter is 13:30 UTC", () => {
  const url = fredDatesUrl(10, "2026-12-08");
  assert.doesNotMatch(url, /api_key/);
  assert.match(url, /release_id=10&file_type=json&realtime_start=2026-12-08&include_release_dates_with_no_data=true/);
  // Shape from FRED's documentation (fred/release/dates); no live answer was seen by the builder.
  const doc = { release_dates: [{ release_id: 10, date: "2026-11-13" }, { release_id: 10, date: "2026-12-10" }, { release_id: 10, date: "2027-01-13" }, { release_id: 9, date: "2026-12-09" }] };
  assert.deepEqual(parseFredDates(doc, 10, "2026-12-08"), ["2026-12-10", "2027-01-13"]);
  assert.deepEqual(parseFredDates(null, 10, "2026-12-08"), []);
  const next = nextBlsDates({ cpi: ["2026-12-10"], jolts: ["2026-12-09"], jobs: ["2026-12-08", "2027-01-08"] }, NOW);
  assert.deepEqual(next.map((n) => [n.key, n.at]), [["jolts", "2026-12-09T15:00:00.000Z"], ["cpi", "2026-12-10T13:30:00.000Z"], ["jobs", "2027-01-08T13:30:00.000Z"]], "today's 8:30 release has passed, so the next one is shown");
  assert.equal(matchBlsRelease({ title: "CPI year-over-year in November?" }), "cpi");
  assert.equal(matchBlsRelease({ title: "Nonfarm payrolls above 150k?" }), "jobs");
  assert.equal(matchBlsRelease({ title: "PPI in November?" }), "ppi");
  assert.equal(matchBlsRelease({ title: "Bitcoin above 50k?" }), null);
});

test("Atlanta Fed tracker: the newest day's path, cut and hike odds and ranges from the page's script data", () => {
  const m = parseMpt(fx("atlanta-mpt-2026-12-08.html"))!;
  assert.equal(m.asOf, "2026-12-04");
  assert.equal(m.before, "2026-12-03");
  assert.equal(m.targetRange, "375 - 400");
  assert.equal(m.contracts.length, 4);
  assert.deepEqual([m.contracts[0].start, m.contracts[0].cut, m.contracts[0].hike, m.contracts[0].hikeBefore], ["2026-12-16", 0.005224212, 99.47559, 98.47621]);
  assert.equal(m.path[0].start, "2026-12-16");
  assert.deepEqual([m.path[0].median, m.path[0].p25, m.path[0].p75], [428.7293, 426.1414507, 431.3303491]);
  assert.equal(m.path.length, 11, "quarters without figures are left out");
  assert.deepEqual(topRanges(m.contracts[1], 1), [{ bucket: "450bps - 475bps", pct: 36.83658 }]);
  const sum = m.contracts[1].ranges.reduce((a, r) => a + r.pct, 0);
  assert.ok(Math.abs(sum - 100) < 0.01, `a contract's ranges add to 100 (${sum})`);
  assert.equal(parseMpt("<html>no data</html>"), null);
  assert.equal(scriptVar('var a = ["x;y", 1];', "a")?.toString(), "x;y,1", "a semicolon inside a string does not end the value");
  const r = mptRead(m, "2026-12-08T10:00:00Z")!;
  assert.match(r.value, /^cut 0\.0%, hike 99%$/);
  assert.match(r.detail, /not one meeting's decision/);
  assert.equal(r.chance, undefined);
});

test("NBM text: listing, station headers, the search's next range, and TXN/XND per local day", () => {
  assert.deepEqual(parseNbmList(fx("nbm-list-2026-12-08T12.xml").replace(/blend_nbetx|blend_nbhtx|blend_nbptx/g, "other")), { key: "blend.20261208/12/text/blend_nbstx.t12z", size: 29687045 });
  assert.equal(parseNbmList("<ListBucketResult></ListBucketResult>"), null);
  assert.deepEqual(candidateCycles(NOW, 2), [{ day: "20261208", hour: "14" }, { day: "20261208", hour: "13" }]);
  const block = fx("nbs-KNYC-2026-12-08T12.txt");
  const s = parseNbsBlock(block, "KNYC")!;
  assert.equal(s.cycle, "2026-12-08T12:00:00.000Z");
  assert.deepEqual(s.temps.map((t) => [t.kind, t.date, t.f, t.sd]), [["high", "2026-12-08", 47, 1], ["low", "2026-12-09", 38, 1], ["high", "2026-12-09", 49, 1], ["low", "2026-12-10", 38, 2], ["high", "2026-12-10", 49, 2], ["low", "2026-12-11", 41, 2]]);
  assert.equal(parseNbsBlock(block, "KLAX"), null, "another station's block is not read as this one");
  assert.equal(parseNbsBlock(block.replace(/ TXN .*\n/, ""), "KNYC"), null);
  assert.deepEqual(headersIn(`junk\n${block}`).map((h) => h.id), ["KNYC", "KNYG"], "the recorded range runs into the next station");
  // The search: narrows between the probes either side, then reads the whole gap.
  const probes: Probe[] = [{ at: 1000, id: "KAAA" }, { at: 900_000, id: "KZZZ" }];
  const r1 = nextRange("KNYC", probes, 30_000_000);
  assert.ok("from" in r1 && r1.from === Math.floor((1001 + 900_000) / 2));
  const r2 = nextRange("KNYC", [{ at: 1000, id: "KNXX" }, { at: 9000, id: "KNZZ" }], 30_000_000);
  assert.deepEqual(r2, { from: 801, to: 9200 });
  assert.deepEqual(nextRange("KNYC", [{ at: 5, id: "KNYC" }], 10), { found: 5 });
  const read = nbmRead("high", "2026-12-08", "Central Park, New York", s, "2026-12-08T14:00:00Z")!;
  assert.equal(read.value, "47°F ± 1°F (one standard deviation)");
  assert.equal(nbmRead("high", "2026-12-20", "x", s, "t"), null);
});

test("crates.io: counts per kit, a 7-day count only from two totals a week apart; the User-Agent names the site, not a person", () => {
  const rows = parseCrates(json("crates-2026-12-08.json"));
  assert.deepEqual(rows.find((r) => r.crate === "solana-sdk"), { crate: "solana-sdk", total: 16642257, last90: 2063061, updated: "2026-09-11", version: "5.0.0" });
  assert.ok(!rows.some((r) => r.crate === "ethers"), "only the listed kits");
  assert.equal(CRATES_UA, "PulseDesk/1.0 (https://pulse-desk-kappa-two.vercel.app)");
  assert.doesNotMatch(CRATES_UA, /@/);
  assert.match(cratesUrl(), /ids%5B%5D=solana-sdk&.*per_page=50$/);
  const day = (d: string, total: number) => ({ day: d, rows: [{ crate: "alloy", total, last90: null, updated: null, version: null }] });
  assert.equal(weekDownloads([day("2026-12-08", 100)], "alloy"), null);
  assert.deepEqual(weekDownloads([day("2026-12-08", 150), day("2026-12-04", 120), day("2026-12-01", 100)], "alloy"), { count: 50, from: "2026-12-01", to: "2026-12-08" });
});

test("CoinGecko community: zero counts are not known; coins read longest ago come first", () => {
  // Shape from CoinGecko's documentation for /coins/{id}; the Demo key's answer was not seen by the builder.
  const r = parseCgCommunity({ community_data: { telegram_channel_user_count: 0, reddit_subscribers: 1200, twitter_followers: null }, developer_data: { stars: 70000, commit_count_4_weeks: 0 } }, "bitcoin", "BTC", "2026-12-08");
  assert.deepEqual([r.telegram, r.reddit, r.twitter, r.stars, r.commits4w], [null, 1200, null, 70000, null]);
  assert.equal(hasFigures(r), true);
  assert.equal(hasFigures(parseCgCommunity({ community_data: null, developer_data: null }, "x", "X", "d")), false);
  assert.deepEqual(cgDue([{ ...r, readDay: "2026-12-08" }], 2).map((c) => c.id), ["ethereum", "solana"]);
});

test("house news: distinct headlines a day, lean from the word list, days the pipeline was off are not zeros", () => {
  const at = (d: number, h = 12) => new Date(Date.parse("2026-12-08T00:00:00Z") - d * 86400_000 + h * 3600_000).toISOString();
  const rows = [
    { title: "Acme beats estimates - Reuters", url: "u1", source: "a", at: at(1) },
    { title: "Acme beats estimates - Yahoo", url: "u2", source: "b", at: at(1, 14) },
    { title: "Acme raises guidance", url: "u3", source: "a", at: at(2) },
    { title: "Acme shares slump", url: "u4", source: "a", at: at(3) },
    { title: "Acme opens office", url: "u5", source: "a", at: at(0, 1) },
  ];
  const active = new Set(Array.from({ length: 30 }, (_, i) => new Date(Date.parse("2026-12-07T00:00:00Z") - i * 86400_000).toISOString().slice(0, 10)).filter((d) => d !== "2026-12-03"));
  const h = houseNews(rows, NOW, active);
  assert.equal(h.through, "2026-12-07");
  assert.equal(h.days.find((d) => d.day === "2026-12-07")!.n, 1, "the syndicated copy counts once");
  assert.equal(h.days.find((d) => d.day === "2026-12-03")!.n, null, "the pipeline kept nothing that day");
  assert.equal(h.days.find((d) => d.day === "2026-12-02")!.n, 0);
  assert.ok(Math.abs(h.perDay7! - 3 / 6) < 1e-12, "three headlines over six counted days");
  assert.equal(h.headlines7, 3);
  assert.ok(h.lean7! > 0);
  assert.equal(h.latest[0].url, "u5", "today's headline is listed though today is not counted");
  assert.equal(houseNews([], NOW, new Set()).perDay7, null, "no counted days, no rate");
});

test("polite-fetch: a 206 counts only when a range was asked for", async () => {
  const f = (async () => new Response("abc", { status: 206 })) as unknown as typeof fetch;
  const a = await politeRequest(f, "https://x.example/f", { timeoutMs: 1000, deadline: Date.now() + 5000, partial: true }, (r) => r.text(), { shareHolds: false });
  assert.deepEqual([a.kind, a.status], ["ok", 206]);
  const b = await politeRequest(f, "https://x.example/f", { timeoutMs: 1000, deadline: Date.now() + 5000 }, (r) => r.text(), { shareHolds: false });
  assert.equal(b.kind, "failed");
});

/** A fake ~1 MB bulletin: the recorded KNYC block, copied under every other id, in ASCII order of id. */
function fakeBulletin(): string {
  const whole = fx("nbs-KNYC-2026-12-08T12.txt");
  const block = whole.slice(0, headersIn(whole)[1].at); // the recorded range runs into the next station's block
  const ids = [...new Set([...NBM_STATIONS, ...Array.from({ length: 300 }, (_, i) => `K${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}X`), "086092", "2A1", "PAJN"])].sort();
  return ids.map((id) => block.replace(/^ KNYC   /m, ` ${id.padEnd(6)} `)).join("");
}

test("NBM loader: finds every station by small ranges, keeps the offsets, and the next run reads one range each", async () => {
  const file = fakeBulletin();
  const size = file.length;
  const ranges: string[] = [];
  const ff = fakeFetch([
    // Every hour's bulletin has the same layout here, as the real ones keep the same stations in the same order.
    [/list-type=2/, (url: string) => {
      const m = /blend\.(\d{8})%2F(\d{2})%2F/.exec(url)!;
      return new Response(`<ListBucketResult><Contents><Key>blend.${m[1]}/${m[2]}/text/blend_nbstx.t${m[2]}z</Key><Size>${size}</Size></Contents></ListBucketResult>`, { status: 200 });
    }],
    [/blend_nbstx/, (_u: string, init?: RequestInit) => {
      const h = (init?.headers as Record<string, string>).Range;
      ranges.push(h);
      const [a, b] = /bytes=(\d+)-(\d+)/.exec(h)!.slice(1).map(Number);
      return new Response(file.slice(a, b + 1), { status: 206 });
    }],
  ]);
  const sql = await memory();
  const v = await loadNbm({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(v.note, null);
  assert.deepEqual(v.data!.stations.map((s) => s.id), NBM_STATIONS);
  assert.ok(ranges.length <= 80, `${ranges.length} ranges`);
  assert.ok(ranges.every((r) => { const [a, b] = /bytes=(\d+)-(\d+)/.exec(r)!.slice(1).map(Number); return b - a <= 24_001; }), "never more than a small range");
  assert.ok(ff.calls.every((c) => c.headers["User-Agent"] === "PulseDesk/1.0 (personal research)"));
  ranges.length = 0;
  const again = await loadNbm({ sql, fetch: ff.fetch, now: NOW + 7 * 3600_000 });
  assert.equal(again.data!.stations.length, NBM_STATIONS.length);
  assert.equal(ranges.length, NBM_STATIONS.length, "one range per station from the kept offsets");
  const page = await loadSources3Part("nbm", { sql, fetch: (async () => { throw new Error("no request on a page view"); }) as never });
  assert.equal(page.data!.stations.length, NBM_STATIONS.length);
});

test("the collector step reads what is due, pages read the store only, and a refusal pauses that source for a day", async () => {
  const sql = await memory();
  const ff = fakeFetch([
    [/get_book_summary_by_currency\?currency=BTC/, json("deribit-btc-future-2026-12-08.json")],
    [/get_book_summary_by_currency\?currency=ETH/, status(403)],
    [/data\.cdc\.gov/, json("nhsn-usa-2026-12-08.json")],
  ]);
  const jobs = S3_JOBS.filter((j) => ["Deribit open interest", "CDC NHSN", "BLS dates (FRED)"].includes(j.name));
  const note = await warmSources3(Date.now() + 60_000, { sql, fetch: ff.fetch, now: NOW, env: {} }, jobs);
  assert.match(note, /^more keyless feeds partial: /);
  assert.match(note, /BLS dates \(FRED\) switched off/);
  assert.match(note, /Deribit open interest paused after a refusal/);
  assert.match(note, /CDC NHSN read/);
  assert.equal(ff.calls.filter((c) => /deribit/.test(c.url)).length, 2, "BTC answered, ETH refused, nothing after");
  assert.ok(!ff.calls.some((c) => /stlouisfed/.test(c.url)), "no key, no request");
  const n = ff.calls.length;
  const again = await warmSources3(Date.now() + 60_000, { sql, fetch: ff.fetch, now: NOW + 3600_000, env: {} }, jobs);
  assert.match(again, /CDC NHSN up to date/);
  assert.equal(ff.calls.length, n, "a paused source and a fresh one ask nothing");
  const page = await loadNhsn({ sql, fetch: ff.fetch, now: NOW, storeOnly: true });
  assert.equal(page.data![0].flu, 18732);
  assert.equal(ff.calls.length, n);
  const d = await loadDeribitOi({ sql, fetch: ff.fetch, now: NOW + 2 * 86400_000 });
  assert.match(d.note ?? "", /turned a request down/);
  // The FRED loader adds the key itself; the stored copy never holds it.
  const fred = fakeFetch([[/release\/dates/, (u: string) => new Response(JSON.stringify({ release_dates: [{ release_id: Number(/release_id=(\d+)/.exec(u)![1]), date: "2026-12-10" }] }), { status: 200 })]]);
  const sql2 = await memory();
  const b = await loadBlsDates({ sql: sql2, fetch: fred.fetch, now: NOW, env: { FRED_API_KEY: "k-12345678" } });
  assert.equal(Object.keys(b.data!.dates).length, 5);
  assert.ok(fred.calls.every((c) => /api_key=k-12345678/.test(c.url)));
  assert.doesNotMatch(JSON.stringify(await (sql2 as unknown as (s: TemplateStringsArray) => Promise<unknown[]>)`select value from kv`), /k-12345678/);
  // sources3 2026-12-20: FRED answering with no date still to come is an empty read, not a failure; an error answer still fails.
  const none = fakeFetch([[/release\/dates/, JSON.stringify({ release_dates: [{ release_id: 10, date: "2026-11-10" }] })]]);
  const sql3 = await memory();
  const e = await loadBlsDates({ sql: sql3, fetch: none.fetch, now: NOW, env: { FRED_API_KEY: "k-12345678" } });
  assert.deepEqual(e.data?.dates, {});
  assert.equal(e.note, null);
  const bad = fakeFetch([[/release\/dates/, JSON.stringify({ error_code: 400, error_message: "Bad Request" })]]);
  const sql4 = await memory();
  const f = await loadBlsDates({ sql: sql4, fetch: bad.fetch, now: NOW, env: { FRED_API_KEY: "k-12345678" } });
  assert.equal(f.data, null);
  assert.match(f.note ?? "", /could not be read/);
});

test("Bitfinex loader fills the 90 days a run at a time; CoinGecko stops after three empty reads", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/status\/deriv\/tBTCF0/, (u: string) => { const end = Number(/end=(\d+)/.exec(u)![1]); return new Response(JSON.stringify([[end - 2000, ...Array(16).fill(null), 10000 + (end / 86400_000) % 100]]), { status: 200 }); }], [/status\/deriv\/tETHF0/, "[]"]]);
  const v = await loadBitfinexOi({ sql, fetch: ff.fetch, now: NOW, gapMs: 0 });
  assert.equal(v.data!.BTC.length, 12);
  assert.equal(v.data!.ETH.length, 0);
  assert.equal(v.data!.tried.ETH.length, 12, "days with no row are remembered, not asked again");
  assert.equal(v.data!.BTC[0].day, "2026-12-07");
  const v2 = await loadBitfinexOi({ sql, fetch: ff.fetch, now: NOW + 7 * 3600_000, gapMs: 0 });
  assert.equal(v2.data!.BTC.length, 24);

  const sql3 = await memory();
  const cg = fakeFetch([[/coingecko/, { community_data: {}, developer_data: {} }]]);
  for (let i = 0; i < 4; i++) await loadCgCommunity({ sql: sql3, fetch: cg.fetch, now: NOW + i * 86400_000 + 1000, env: { COINGECKO_DEMO_API_KEY: "demo-key-1" } });
  const last = await loadCgCommunity({ sql: sql3, fetch: cg.fetch, now: NOW + 5 * 86400_000, env: { COINGECKO_DEMO_API_KEY: "demo-key-1" } });
  assert.equal(last.data!.stopped, true);
  assert.equal(cg.calls.length, 9, "three coins on each of three empty days, then nothing");
  assert.ok(cg.calls.every((c) => c.headers["x-cg-demo-api-key"] === "demo-key-1"));
});

test("attention card: GDELT is never asked; the news count comes from the kept headlines", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now()); create table news_items (id text primary key, source text not null, url text not null, title text not null, published timestamptz, fetched timestamptz not null, tickers text[] not null default '{}');");
  for (let d = 1; d <= 20; d++) {
    const t = new Date(NOW - d * 86400_000).toISOString();
    await pg.query("insert into news_items (id, source, url, title, published, fetched, tickers) values ($1, 'feed', $2, $3, $4, $4, $5)", [`o${d}`, `https://x/o${d}`, `Other news ${d}`, t, ["ZZZ"]]);
    if (d % 2 === 0) await pg.query("insert into news_items (id, source, url, title, published, fetched, tickers) values ($1, 'feed', $2, $3, $4, $4, $5)", [`a${d}`, `https://x/a${d}`, `Acme Rockets beats estimates ${d}`, t, ["ACME"]]);
  }
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
  const hosts: string[] = [];
  const fetchImpl = (async (u: string) => {
    hosts.push(new URL(String(u)).host);
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  const { loadAttention } = await import("./attention.server.ts");
  const v = await loadAttention("ACME", "Acme Rockets", NOW, { sql, fetchImpl });
  assert.ok(!hosts.includes("api.gdeltproject.org"), hosts.join());
  assert.equal(v.news, null);
  assert.ok(v.house);
  assert.equal(v.house!.perDay30, 10 / 20, "ten headlines over the twenty days the pipeline ran");
  assert.ok(v.house!.lean30! > 0);
  assert.doesNotMatch(JSON.stringify(v), /NaN|undefined/);
});
