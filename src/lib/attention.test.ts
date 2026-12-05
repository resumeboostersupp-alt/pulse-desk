// Fixtures here are written by hand from the documented response shapes: no live answer was seen on this machine.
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

test("the loader: tone and count first, headlines on the next view, five seconds between GDELT requests, kept six hours", async () => {
  const { sql } = await memory();
  const w = world();
  const deps = { sql, fetchImpl: w.fetchImpl, clock: w.clock, sleep: w.sleep, gate: w.gate };
  const v = await loadAttention("acme", "Acme Rockets", NOW, deps);
  assert.deepEqual(v.article, { title: "Acme Rockets", url: "https://en.wikipedia.org/wiki/Acme_Rockets" });
  assert.equal(v.views?.times, 3);
  assert.deepEqual([v.news?.perDay7, v.news?.tone7], [40, -2]);
  assert.deepEqual([v.headlines.length, v.headlinesPending], [0, true], "the headlines did not fit in the budget");
  assert.deepEqual(w.calls.map((c) => c.what).sort(), ["search", "timelinetone", "timelinevolraw", "views"]);
  assert.ok(w.calls.every((c) => c.ua === ATTENTION_UA));
  assert.ok(w.of("timelinevolraw")[0].at - w.of("timelinetone")[0].at >= 5000, "five seconds between GDELT requests");
  assert.ok(w.clock() - 1_000_000 <= 12_000, "inside the server budget");

  // The next view, a few seconds on, reads only the headlines, after the gap.
  await w.sleep(2000);
  const lastGdelt = w.calls[w.calls.length - 1].at;
  const v2 = await loadAttention("ACME", "Acme Rockets", NOW + 8000, deps);
  assert.equal(w.calls.length, 5);
  assert.equal(w.calls[4].what, "artlist");
  assert.ok(w.calls[4].at - lastGdelt >= 5000);
  assert.deepEqual([v2.headlines.length, v2.headlinesPending, v2.headlines[0].url], [2, false, "https://news.example.com/a"]);
  assert.equal(v2.views?.latest.n, 300);

  // Kept six hours: nothing is asked. Then the three data parts are read again; the title is kept 90 days.
  await loadAttention("ACME", "Acme Rockets", NOW + 3600_000, deps);
  assert.equal(w.calls.length, 5);
  await w.sleep(60_000);
  await loadAttention("ACME", "Acme Rockets", NOW + 7 * 3600_000, deps);
  assert.equal(w.of("search").length, 1);
  assert.equal(w.of("views").length, 2);
  assert.ok(w.calls.filter((c) => c.what !== "search" && c.what !== "views").length <= 3 + 3, "at most three GDELT requests a view");
});

test("a refusal pauses that host for a day and the other source still shows", async () => {
  const { sql, get } = await memory();
  const w = world({ timelinetone: { status: 429, body: "slow down" } });
  const deps = { sql, fetchImpl: w.fetchImpl, clock: w.clock, sleep: w.sleep, gate: w.gate };
  const v = await loadAttention("ACME", "Acme Rockets", NOW, deps);
  assert.equal(v.views?.times, 3, "Wikipedia is still shown");
  assert.equal(v.news, null);
  assert.match(v.newsNote ?? "", /GDELT turned a request down/);
  assert.equal(v.newsPausedUntil, new Date(NOW + DAY).toISOString());
  assert.deepEqual(w.calls.filter((c) => c.what.startsWith("timeline") || c.what === "artlist").length, 1, "nothing more asked of GDELT after the refusal");
  assert.deepEqual(Object.keys((await get(ATTENTION_PAUSE_KEY)) as object), ["api.gdeltproject.org"]);
  const before = w.calls.length;
  const again = await loadAttention("OTHR", "Other Company", NOW + 3600_000, deps);
  assert.equal(w.calls.slice(before).filter((c) => c.what !== "search" && c.what !== "views").length, 0, "paused for every stock");
  assert.ok(again.newsPausedUntil);
  await w.sleep(60_000);
  await loadAttention("ACME", "Acme Rockets", NOW + 25 * 3600_000, deps);
  assert.ok(w.of("timelinetone").length === 2, "asked again after a day");

  // Wikipedia refusing: a web page where data was asked for counts as a refusal; GDELT still shows.
  const m2 = await memory();
  const w2 = world({ views: { status: 200, body: "<!DOCTYPE html><html>blocked</html>" } });
  const r = await loadAttention("ACME", "Acme Rockets", NOW, { sql: m2.sql, fetchImpl: w2.fetchImpl, clock: w2.clock, sleep: w2.sleep, gate: w2.gate });
  assert.equal(r.views, null);
  assert.match(r.wikiNote ?? "", /Wikipedia turned a request down/);
  assert.ok(r.wikiPausedUntil);
  assert.equal(r.article?.title, "Acme Rockets", "the matched article is still named");
  assert.equal(r.news?.perDay7, 40);
});

test("no article found shows nothing rather than a guess; odd answers and bad input never throw", async () => {
  const m = await memory();
  const w = world({ search: { body: { query: { search: [] } } }, timelinetone: { body: "The specified phrase is too short." }, timelinevolraw: { body: { timeline: [] } }, artlist: { body: {} } });
  const deps = { sql: m.sql, fetchImpl: w.fetchImpl, clock: w.clock, sleep: w.sleep, gate: w.gate, budgetMs: 60_000 };
  const v = await loadAttention("ACME", "Acme Rockets", NOW, deps);
  assert.deepEqual([v.article, v.views, v.news, v.headlines.length], [null, null, null, 0]);
  assert.match(v.wikiNote ?? "", /found no article/);
  assert.equal(w.of("views").length, 0, "no page views asked for without a title");
  assert.equal(w.calls.filter((c) => c.what !== "search").length, 3, "with room in the budget all three GDELT reads run, five seconds apart");
  assert.ok(w.of("artlist")[0].at - w.of("timelinevolraw")[0].at >= 5000);
  assert.ok(v.newsNote);
  await loadAttention("ACME", "Acme Rockets", NOW + 60_000, deps);
  assert.equal(w.of("search").length, 1, "the empty search is remembered");
  assert.equal(w.calls.filter((c) => c.what !== "search").length, 3, "parts that did not answer wait 15 minutes");

  const bad = await loadAttention("not a symbol!", "x", NOW, deps);
  assert.equal(bad.views, null);
  const short = await loadAttention("AMD", "AMD", NOW, { ...deps, sql: (await memory()).sql });
  assert.match(short.newsNote ?? "", /too short/);
  const noStore = await loadAttention("ACME", "Acme Rockets", NOW, { ...deps, sql: null });
  assert.match(noStore.wikiNote ?? "", /nothing was asked/);
  assert.doesNotMatch(JSON.stringify([v, bad, short, noStore]), /NaN|undefined|Invalid Date/);
});
