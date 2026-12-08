// Fixtures here are written by hand from the documented response shapes: no live answer was seen on this machine.
// Since 2026-12-08 GDELT is never asked (it refused this site); its parsers are still checked below for the record,
// and the card's news count comes from the site's own headlines (sources3.test.ts checks that part).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ATTENTION_PAUSE_KEY, loadAttention } from "./attention.server.ts";
import { ATTENTION_UA, gdeltUrl, newsStats, pageviewsUrl, parseGdeltArticles, parseGdeltTone, parseGdeltVolume, parsePageviews, parseWikiSearch, viewStats, wikiSearchUrl } from "./outside/attention.ts";

const NOW = Date.parse("2026-12-02T15:00:00Z");
const DAY = 86400_000;
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");

const searchJson = { batchcomplete: "", query: { searchinfo: { totalhits: 1 }, search: [{ ns: 0, title: "Acme Rockets", pageid: 7, snippet: "an <span>American</span> company" }] } };
// 60 days ending yesterday: 100 a day, 300 a day for the last 7, one day of 900.
const viewsJson = {
  items: Array.from({ length: 60 }, (_, i) => {
    const t = NOW - (60 - i) * DAY;
    return { project: "en.wikipedia", article: "Acme_Rockets", granularity: "daily", timestamp: `${stamp(t)}00`, access: "all-access", agent: "user", views: i === 20 ? 900 : i >= 53 ? 300 : 100 };
  }),
};
const timeline = (series: string, value: (i: number) => number) => ({
  query_details: { title: '"Acme Rockets"', date_resolution: "day" },
  timeline: [{ series, data: Array.from({ length: 31 }, (_, i) => ({ date: `${stamp(NOW - (30 - i) * DAY)}T000000Z`, value: value(i) })) }],
});
// 30 full days then today's part-day (index 30): 10 a day, 40 a day in the last 7 full days.
const volJson = timeline("Article Count", (i) => (i === 30 ? 3 : i >= 23 ? 40 : 10));
const toneJson = timeline("Average Tone", (i) => (i === 30 ? 9 : i >= 23 ? -2 : 1));
const artJson = {
  articles: [
    { url: "https://news.example.com/a", url_mobile: "", title: "Acme Rockets wins  contract", seendate: "20261202T101500Z", socialimage: "", domain: "news.example.com", language: "English", sourcecountry: "United States" },
    { url: "javascript:alert(1)", title: "bad link", seendate: "20261202T101500Z", domain: "x.example" },
    { url: "https://www.other.example/b", title: "Second story", seendate: "nonsense", domain: "" },
  ],
};

test("parsers: the documented shapes, and nothing from anything else", () => {
  assert.equal(parseWikiSearch(searchJson), "Acme Rockets");
  assert.equal(parseWikiSearch({ query: { search: [] } }), null);
  assert.equal(parseWikiSearch(null), null);
  assert.match(wikiSearchUrl("Acme Rockets"), /^https:\/\/en\.wikipedia\.org\/w\/api\.php\?action=query&list=search&srsearch=Acme\+Rockets\+company&srlimit=1&format=json&origin=\*|origin=%2A/);
  assert.equal(pageviewsUrl("Acme Rockets", NOW), "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/Acme_Rockets/daily/2026100300/2026120100");

  const days = parsePageviews(viewsJson);
  assert.equal(days.length, 60);
  assert.deepEqual(days[59], { day: "2026-12-01", n: 300 });
  const s = viewStats(days)!;
  assert.deepEqual([s.latest.day, s.latest.n, s.avg7, s.avg30, s.times], ["2026-12-01", 300, 300, 100, 3]);
  assert.deepEqual(s.busiest, { day: "2026-10-23", n: 900 });
  assert.equal(viewStats([]), null);
  assert.equal(viewStats(days.slice(-5))!.times, null, "too few days for a usual level");
  assert.deepEqual(parsePageviews({ items: [{ timestamp: "x", views: 3 }, { timestamp: "2026120100", views: "n/a" }] }), []);
  assert.deepEqual(parsePageviews({ type: "not found" }), []);

  const n = newsStats(parseGdeltVolume(volJson), parseGdeltTone(toneJson), NOW)!;
  assert.deepEqual([n.perDay7, n.tone7, n.days, n.through], [40, -2, 30, "2026-12-01"], "today's part-day is left out");
  assert.ok(Math.abs((n.perDay30 as number) - (23 * 10 + 7 * 40) / 30) < 1e-9);
  assert.ok(Math.abs((n.tone30 as number) - (23 * 1 + 7 * -2) / 30) < 1e-9);
  assert.equal(newsStats([], [], NOW), null);
  // Steps finer than a day fold into the day: counts add, tone averages.
  const hourly = { timeline: [{ series: "x", data: [{ date: "20261201T000000Z", value: 2 }, { date: "20261201T010000Z", value: 4 }] }] };
  assert.deepEqual(parseGdeltVolume(hourly), [{ day: "2026-12-01", n: 6 }]);
  assert.deepEqual(parseGdeltTone(hourly), [{ day: "2026-12-01", n: 3 }]);
  assert.deepEqual(parseGdeltVolume("The specified phrase is too short."), []);

  const heads = parseGdeltArticles(artJson);
  assert.deepEqual(heads.map((h) => [h.title, h.source, h.seen]), [["Acme Rockets wins contract", "news.example.com", "2026-12-02T10:15:00.000Z"], ["Second story", "other.example", null]]);
  assert.match(gdeltUrl("Acme Rockets", "artlist")!, /query=%22Acme\+Rockets%22&mode=artlist&timespan=30d&format=json&maxrecords=10&sort=datedesc$/);
  assert.equal(gdeltUrl("AMD", "timelinetone"), null, "too short to search as a phrase");
});

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
  return { sql, get: async (key: string) => ((await pg.query("select value from kv where key = $1", [key])).rows[0] as { value: unknown } | undefined)?.value };
}

/** A fake fetch that answers by host and mode, and a clock that only moves when the loader sleeps or a request is made. */
function world(answers: Partial<Record<"search" | "views" | "timelinetone" | "timelinevolraw" | "artlist", { status?: number; body: unknown }>> = {}) {
  let t = 1_000_000;
  const calls: Array<{ what: string; at: number; ua: string | null }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const what = url.hostname === "en.wikipedia.org" ? "search" : url.hostname === "wikimedia.org" ? "views" : url.hostname === "api.gdeltproject.org" ? (url.searchParams.get("mode") as string) : "other";
    calls.push({ what, at: t, ua: new Headers(init?.headers).get("user-agent") });
    t += 400;
    const a = (answers as Record<string, { status?: number; body: unknown }>)[what] ?? { search: { body: searchJson }, views: { body: viewsJson }, timelinetone: { body: toneJson }, timelinevolraw: { body: volJson }, artlist: { body: artJson } }[what];
    if (!a) return new Response("no", { status: 404 });
    return new Response(typeof a.body === "string" ? a.body : JSON.stringify(a.body), { status: a.status ?? 200 });
  }) as typeof fetch;
  return { fetchImpl, calls, clock: () => t, sleep: async (ms: number) => void (t += ms), gate: { last: 0 }, of: (what: string) => calls.filter((c) => c.what === what) };
}

test("the loader: Wikipedia once per host and kept six hours; GDELT is never asked (it refused this site, 2026-12-08)", async () => {
  const { sql } = await memory();
  const w = world();
  const deps = { sql, fetchImpl: w.fetchImpl, clock: w.clock, sleep: w.sleep, gate: w.gate };
  const v = await loadAttention("acme", "Acme Rockets", NOW, deps);
  assert.deepEqual(v.article, { title: "Acme Rockets", url: "https://en.wikipedia.org/wiki/Acme_Rockets" });
  assert.equal(v.views?.times, 3);
  assert.deepEqual([v.news, v.headlines.length, v.headlinesPending], [null, 0, false]);
  assert.deepEqual(w.calls.map((c) => c.what).sort(), ["search", "views"], "no GDELT request");
  assert.ok(w.calls.every((c) => c.ua === ATTENTION_UA));
  // This store has no news table, so the site's own count says it could not be read rather than showing zeros.
  assert.equal(v.house, null);
  assert.match(v.newsNote ?? "", /own news count could not be read/);

  await loadAttention("ACME", "Acme Rockets", NOW + 3600_000, deps);
  assert.equal(w.calls.length, 2, "kept six hours: nothing is asked");
  await loadAttention("ACME", "Acme Rockets", NOW + 7 * 3600_000, deps);
  assert.equal(w.of("search").length, 1, "the title is kept 90 days");
  assert.equal(w.of("views").length, 2);
  assert.equal(w.calls.filter((c) => c.what !== "search" && c.what !== "views").length, 0);
});

test("a Wikipedia refusal pauses that host for a day", async () => {
  const m2 = await memory();
  const w2 = world({ views: { status: 200, body: "<!DOCTYPE html><html>blocked</html>" } });
  const r = await loadAttention("ACME", "Acme Rockets", NOW, { sql: m2.sql, fetchImpl: w2.fetchImpl, clock: w2.clock, sleep: w2.sleep, gate: w2.gate });
  assert.equal(r.views, null);
  assert.match(r.wikiNote ?? "", /Wikipedia turned a request down/);
  assert.ok(r.wikiPausedUntil);
  assert.equal(r.article?.title, "Acme Rockets", "the matched article is still named");
  assert.deepEqual(Object.keys((await m2.get(ATTENTION_PAUSE_KEY)) as object), ["wikimedia.org"]);
  const before = w2.calls.length;
  await loadAttention("ACME", "Acme Rockets", NOW + 7 * 3600_000, { sql: m2.sql, fetchImpl: w2.fetchImpl, clock: w2.clock, sleep: w2.sleep, gate: w2.gate });
  assert.equal(w2.calls.length, before, "paused for a day");
});

test("no article found shows nothing rather than a guess; odd answers and bad input never throw", async () => {
  const m = await memory();
  const w = world({ search: { body: { query: { search: [] } } } });
  const deps = { sql: m.sql, fetchImpl: w.fetchImpl, clock: w.clock, sleep: w.sleep, gate: w.gate, budgetMs: 60_000 };
  const v = await loadAttention("ACME", "Acme Rockets", NOW, deps);
  assert.deepEqual([v.article, v.views, v.news, v.headlines.length], [null, null, null, 0]);
  assert.match(v.wikiNote ?? "", /found no article/);
  assert.equal(w.of("views").length, 0, "no page views asked for without a title");
  await loadAttention("ACME", "Acme Rockets", NOW + 60_000, deps);
  assert.equal(w.of("search").length, 1, "the empty search is remembered");
  assert.equal(w.calls.length, 1);

  const bad = await loadAttention("not a symbol!", "x", NOW, deps);
  assert.equal(bad.views, null);
  const noStore = await loadAttention("ACME", "Acme Rockets", NOW, { ...deps, sql: null });
  assert.match(noStore.wikiNote ?? "", /nothing was asked/);
  assert.doesNotMatch(JSON.stringify([v, bad, noStore]), /NaN|undefined|Invalid Date/);
});
