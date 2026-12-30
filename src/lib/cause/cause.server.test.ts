// cause1: the asking half, on a made-up feed and store. No request leaves here.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { SEARCH_HOLD_KEY } from "../bet-media/search.server.ts";
import { setSwitch } from "../history/switches.ts";
import type { Sql } from "../db.ts";
import { clockCheck } from "./clock.server.ts";
import { asker, HOLD_KEY, OPTIONS_PAUSE_KEY, readKv, withLease, writeKv, type Deps } from "./feed.server.ts";
import { mayHold, PROBE_KEY, runProbe, type Probe } from "./probe.server.ts";
import { newsPart, newsStatus, runNews, unitsNow } from "./reader.server.ts";

const KEYS = { id: "test-id", secret: "test-secret" }, NOW = Date.parse("2026-12-30T19:02:00Z"), FIRST = "2026-04-29T02:31:00Z";
type Raw = { id: number; created_at: string; updated_at: string; headline: string; symbols: string[]; source: string; url: string };
const story = (id: number, at: string, symbols: string[], headline = `HIDDEN words ${id}`): Raw => ({ id, created_at: at, updated_at: at, headline, symbols, source: "feed", url: "https://site.example/a" });
/** A made-up feed that sorts by the time of change and pages by 50, as the documentation says; its clock moves only when waited on. */
function world(all: Raw[], status: (n: number) => number = () => 200, left = 190, minutes = 200) {
  let t = NOW; const asked: URL[] = [], times: number[] = [], tokens = new Map<string, number>();
  const deps: Deps = { keys: KEYS, now: () => t, wait: async (ms) => { t += ms; }, fetch: (async (u: string, init: RequestInit) => {
    const q = new URL(u); asked.push(q); times.push(t); assert.equal((init.headers as Record<string, string>)["APCA-API-KEY-ID"], KEYS.id); assert.ok(!u.includes("test-"), "the key is never in the address");
    const code = status(asked.length);
    if (code !== 200) return new Response("no", { status: code });
    if (q.pathname === "/v2/stocks/bars") return minutes === 200 ? Response.json({ bars: { SPY: [{ t: "2016-01-05T09:00:00Z", c: 777.77 }, { t: "2016-01-05T23:59:00Z", c: 777.77 }] }, next_page_token: null }) : new Response("no", { status: minutes });
    const p = q.searchParams, sy = p.get("symbols")?.split(","), hit = all.filter((s) => Date.parse(s.updated_at) >= Date.parse(p.get("start")!) && Date.parse(s.updated_at) <= Date.parse(p.get("end")!) && (!sy || s.symbols.some((x) => sy.includes(x)))).sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id - b.id);
    const at = p.get("page_token") ? tokens.get(p.get("page_token")!)! : 0, next = at + 50 < hit.length ? `${asked.length}-t` : null; if (next) tokens.set(next, at + 50);
    return Response.json({ news: hit.slice(at, at + 50), next_page_token: next }, { headers: { "x-ratelimit-remaining": String(left), "x-ratelimit-limit": "200" } });
  }) as unknown as typeof fetch };
  return { deps, asked, times, until: (ms: number) => t + ms };
}
const probed = (sql: Sql, p: Partial<Probe> = {}) => writeKv(sql, PROBE_KEY, { at: "x", requests: 16, complete: true, stopped: null, earliest: FIRST, emptyYears: ["2015", "2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025"], pages: [], minutes: [], ...p } satisfies Probe);

test("the probe: dry it asks nothing; told to go it asks 18 pages, two seconds apart, once, and gives back no headline", async () => {
  const sql = await migratedDb(), w = world([story(1, FIRST, ["AAPL"]), ...Array.from({ length: 70 }, (_, i) => story(10 + i, `2026-10-14T13:${String(i % 60).padStart(2, "0")}:00Z`, ["MSFT", "BTCUSD"]))]);
  const dry = await runProbe(sql, { go: false, until: w.until(200_000), deps: w.deps });
  assert.equal(w.asked.length, 0); assert.equal((dry.wouldAsk as unknown[]).length, 16); assert.equal(dry.held, null);
  const r = await runProbe(sql, { go: true, until: w.until(200_000), deps: w.deps }) as unknown as Probe & { asked: number };
  assert.equal(r.asked, 18); assert.equal(w.asked.length, 18); assert.ok(w.times.every((t, i) => !i || t - w.times[i - 1] >= 2000));
  assert.equal(r.earliest, "2026-04-29T02:31:00.000Z"); assert.deepEqual(r.emptyYears, ["2015", "2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025"]); assert.equal(r.complete, true);
  const autumn = r.pages[13]; assert.equal(autumn.stories, 50); assert.equal(autumn.more, true); assert.deepEqual(autumn.tickers, ["MSFT"]); assert.equal(autumn.sources["feed|site.example"], 50);
  assert.doesNotMatch(JSON.stringify([r, await readKv(sql, PROBE_KEY)]), /HIDDEN|test-secret|777/);
  assert.deepEqual(r.minutes.map((m) => [m.day, m.status, m.minutes]), [["2016-01-05", 200, 2], ["2026-11-03", 200, 2]]);
  const shut = world([], () => 200, 190, 403), z = await runProbe(sql, { go: true, again: true, until: shut.until(200_000), deps: shut.deps }) as unknown as Probe;
  assert.equal(z.complete, true); assert.equal(z.minutes[0].status, 403); assert.equal(shut.asked.length, 17); assert.equal(await readKv(sql, HOLD_KEY), null, "a no to past prices pauses nobody");
  assert.equal((await runProbe(sql, { go: true, until: w.until(200_000), deps: w.deps })).asked, 0, "once");
  assert.ok(mayHold(r, "2026-05-01T00:00:00Z", "2026-05-02T00:00:00Z")); assert.ok(!mayHold(r, "2025-05-01T00:00:00Z", "2025-05-02T00:00:00Z"));
  assert.ok(mayHold({ earliest: "2015-01-02T00:00:00Z", emptyYears: ["2016"] }, "2016-01-05T00:00:00Z", "2016-01-06T00:00:00Z"), "a year's page speaks from its own first day"); assert.ok(!mayHold({ earliest: "2015-01-02T00:00:00Z", emptyYears: ["2016"] }, "2016-06-05T00:00:00Z", "2016-06-06T00:00:00Z"));
});

test("a refusal stops the probe, is kept, holds this reader six hours and the live readers by their own rule", async () => {
  const sql = await migratedDb(), w = world([], (n) => (n === 3 ? 429 : 200));
  await writeKv(sql, SEARCH_HOLD_KEY, { gnews: { until: "2026-12-31T00:05:00.000Z", status: 403 }, alpaca: { until: new Date(0).toISOString(), status: null, lastOk: "kept" } });
  const r = await runProbe(sql, { go: true, until: w.until(200_000), deps: w.deps });
  assert.equal(w.asked.length, 3); assert.match(String(r.stopped), /refused \(429\)/); assert.equal(r.complete, false);
  const own = await readKv<{ until: string; status: number }>(sql, HOLD_KEY), live = await readKv<Record<string, { until: string; status: number; lastOk?: string }>>(sql, SEARCH_HOLD_KEY), opt = await readKv<{ until: string }>(sql, OPTIONS_PAUSE_KEY), h = (x: string) => Math.round((Date.parse(x) - NOW) / 3_600_000);
  assert.equal(own?.status, 429); assert.equal(h(own!.until), 6); assert.equal(h(live!.alpaca.until), 1); assert.equal(live!.alpaca.lastOk, "kept"); assert.equal(live!.gnews.status, 403, "another reader's pause stays"); assert.equal(h(opt!.until), 1);
  assert.equal((await runProbe(sql, { go: true, until: w.until(200_000), deps: w.deps })).asked, 0); assert.equal(w.asked.length, 3, "nothing while it holds");
});

test("off until switched on, and not before the probe; then drawn windows only, no closed or empty year", async () => {
  const sql = await migratedDb(), w = world([story(1, FIRST, ["AAPL"])]);
  assert.match((await runNews(sql, w.until(170_000), w.deps)).note, /off/); await setSwitch(sql, "cause-news", true);
  assert.match((await runNews(sql, w.until(170_000), w.deps)).note, /waits for the probe/); await probed(sql);
  const r = await runNews(sql, w.until(170_000), w.deps);
  assert.ok(r.requests > 60 && r.requests <= 77, `${r.requests}`); assert.equal(r.stopped, "out of time"); assert.equal(w.asked.length, r.requests);
  assert.ok(w.asked.every((q) => q.searchParams.get("symbols") && q.searchParams.get("start")! >= "2026-04-29" && q.searchParams.get("include_content") === "false"));
  const s = await newsStatus(sql, NOW); assert.equal(s.drawn.windows - s.drawn.left, r.done); assert.ok(s.drawn.notHeldByTheFeed > 900); assert.equal(s.setAside, 0); assert.ok(s.days.windows > 200, "counted, not asked");
  await runNews(sql, w.until(170_000), w.deps); assert.equal(new Set(w.asked.map((q) => q.search)).size, w.asked.length, "nothing is asked twice");
});

test("a window left half read goes on where it stopped and ends whole, each story once", async () => {
  const sql = await migratedDb(); await setSwitch(sql, "cause-news", true); await probed(sql);
  const u = (await unitsNow(NOW, (await readKv<Probe>(sql, PROBE_KEY)), false)).picks[0], t0 = Date.parse(u.from);
  const all = [...Array.from({ length: 230 }, (_, i) => story(100 + i, new Date(t0 + i * 60_000).toISOString(), [u.symbols[0]])), story(900, new Date(t0 + 5).toISOString(), [u.symbols[0], "BTCUSD"])];
  const low = world(all, () => 200, 60); // the feed says little is left: one page a run
  const a = await runNews(sql, low.until(170_000), low.deps); assert.equal(a.requests, 1); assert.match(a.stopped ?? "", /less than half/);
  const w = world(all); await runNews(sql, w.until(170_000), w.deps);
  assert.notEqual(w.asked[0].searchParams.get("start"), u.from, "on from the last change seen");
  const part = JSON.parse(gunzipSync(await newsPart(sql, "")).toString("utf8")) as { windows: Array<{ unit: string; done: boolean; stories: Array<{ id: number; h: string }> }> }, mine = part.windows.find((x) => x.unit === u.id)!;
  assert.equal(mine.done, true); assert.equal(mine.stories.length, 231); assert.equal(new Set(mine.stories.map((x) => x.id)).size, 231);
  for (const x of [a.note, JSON.stringify(await newsStatus(sql, NOW))]) assert.doesNotMatch(x, /HIDDEN/);
});

test("a wrong request sets one window aside; silence ends the run; a refusal keeps what was read; one run at a time", async () => {
  const sql = await migratedDb(); await setSwitch(sql, "cause-news", true); await probed(sql);
  const w = world([], (n) => (n === 1 ? 400 : n >= 3 ? 500 : 200)), r = await runNews(sql, w.until(170_000), w.deps);
  assert.equal(r.done, 1); assert.match(r.stopped ?? "", /without a usable answer/); assert.equal(r.requests, 5); assert.equal((await newsStatus(sql, NOW)).setAside, 1);
  const x = world([], (n) => (n === 2 ? 403 : 200)), q = await runNews(sql, x.until(170_000), x.deps);
  assert.equal(q.done, 1); assert.match(q.stopped ?? "", /refused \(403\)/); assert.equal(await readKv(sql, OPTIONS_PAUSE_KEY), null, "a 403 is about the news alone");
  assert.match((await runNews(sql, x.until(170_000), x.deps)).note, /this reader was refused \(403\)/); assert.equal(x.asked.length, 2);
  assert.equal(await withLease(sql, NOW, () => withLease(sql, NOW + 1000, async () => "second")), null); assert.equal(await withLease(sql, NOW + 2000, async () => "next"), "next");
});

test("whole days need the second switch and come after the drawn windows, newest first", async () => {
  const sql = await migratedDb(); await setSwitch(sql, "cause-news", true); await setSwitch(sql, "cause-news-days", true); await probed(sql);
  for (const u of (await unitsNow(NOW, await readKv<Probe>(sql, PROBE_KEY), false)).picks) await sql`insert into cause_news (unit, kind, from_at, to_at, done) values (${u.id}, 'pick', ${u.from}::timestamptz, ${u.to}::timestamptz, true)`;
  const w = world([story(5, "2026-12-28T10:00:00Z", []), story(6, "2026-12-28T10:00:00Z", ["AAPL"])]); await runNews(sql, w.until(30_000), w.deps);
  assert.equal(w.asked[0].searchParams.get("start"), "2026-12-28T00:00:00.000Z"); assert.equal(w.asked[1].searchParams.get("start"), "2026-12-27T00:00:00.000Z"); assert.equal(w.asked[0].searchParams.get("symbols"), null);
  const [d] = await sql<{ stories: number; none: number }>`select stories, no_ticker as none from cause_news where unit = 'd:2026-12-28'`; assert.deepEqual([d.stories, d.none], [1, 1], "a story with no stock is counted, not kept");
});

test("the clock check joins stories to the SEC's own minute and to the newswire, and gives back minutes only", async () => {
  const sql = await migratedDb(); await setSwitch(sql, "cause-news", true); await probed(sql);
  assert.match(String((await clockCheck(sql, NOW + 100_000, () => NOW)).note), /no window/);
  const units = (await unitsNow(NOW, await readKv<Probe>(sql, PROBE_KEY), false)).picks.slice(0, 60), all: Raw[] = [], sym = new Map<string, number>();
  for (const [i, u] of units.entries()) {
    const s = u.symbols[0], at = Date.parse(u.from) + 40 * 3_600_000 + i * 60_000;
    if (!sym.has(s)) { sym.set(s, 1000 + sym.size); await sql`insert into securities (security_id, kind, name, cik, active, first_seen, last_seen) values (${`t${i}`}, 's', ${s}, ${String(sym.get(s))}, true, '2020-01-01', '2026-12-30')`; await sql`insert into security_ids (security_id, scheme, value, valid_from) values (${`t${i}`}, 'yahoo', ${s.replace(".", "-")}, '2020-01-01')`; }
    await sql`insert into sec_filings (cik, accession, form, filed, accepted_at, accepted_raw, items) values (${String(sym.get(s))}, ${`a${i}`}, '8-K', ${new Date(at).toISOString().slice(0, 10)}::date, ${new Date(at).toISOString()}::timestamptz, ${new Date(at).toISOString()}, '2.02,9.01')`;
    all.push(story(100 + i, new Date(at + 3 * 60_000).toISOString(), [s]));
  }
  const w = world(all); await runNews(sql, w.until(170_000), w.deps);
  const r = await clockCheck(sql, NOW + 100_000, () => NOW) as { againstTheSec: Record<string, { summer: { papers: number; verdict: string; minutesOff: { middle: number } } }>; use: Record<string, string> };
  const y = r.againstTheSec["2026"]; assert.ok(y.summer.papers >= 40, `${y.summer.papers}`); assert.equal(y.summer.verdict, "passes"); assert.equal(y.summer.minutesOff.middle, 3);
  assert.doesNotMatch(JSON.stringify(r), /HIDDEN/);
});

test("the asker keeps its pace whoever calls it", async () => {
  const w = world([]), f = asker(KEYS, w.deps); for (let i = 0; i < 3; i++) await f.ask({ start: "2026-12-01T00:00:00Z", end: "2026-12-02T00:00:00Z" });
  assert.deepEqual(w.times.map((t) => t - w.times[0]), [0, 2000, 4000]);
});
