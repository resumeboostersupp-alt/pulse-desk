import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { noteState } from "./collector-budget.ts";
import {
  collectNflDesk, CORE_KEEP_MS, CORE_RETRY_MS, PAUSE_MS, WEATHER_KEEP_MS, depthUrl, gamesUrl, injuriesUrl, loadNflCore, loadNflDesk, loadNflExchanges, loadNflWeather, recordNflForward, teamWeekUrl,
  type FetchLike,
} from "./nfl-data.server.ts";

// The fixtures are real rows trimmed from nflverse's files read on 2026-12-05 (see nfl-data.test.ts).
const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/nfl-game-${name}.csv`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-05T21:00:00Z");
const gz = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")), { headers: { "content-type": "application/octet-stream" } });

/** A fake GitHub serving the fixtures gzipped, as the real files are, counting every request. */
function github(overrides: Record<string, () => Response> = {}) {
  const asked: string[] = [];
  const files: Record<string, string> = {
    [gamesUrl()]: fixture("games"),
    [teamWeekUrl(2026)]: fixture("team-week"),
    [injuriesUrl(2026)]: fixture("injuries"),
    [depthUrl(2026)]: fixture("depth"),
  };
  const fetch: FetchLike = async (url, init) => {
    asked.push(url);
    assert.equal(init?.headers?.["User-Agent"], "PulseDesk/1.0 (personal research)");
    if (overrides[url]) return overrides[url]();
    if (url.startsWith("https://api.open-meteo.com/")) {
      const n = new URL(url).searchParams.get("latitude")!.split(",").length;
      return new Response(JSON.stringify(Array.from({ length: n }, () => ({ hourly: { time: ["2026-12-06T18:00", "2026-12-06T21:00", "2026-12-07T01:00", "2026-12-06T17:00"], temperature_2m: [33, 40, 45, 31], wind_speed_10m: [10, 4, 3, 2] } }))), { headers: { "content-type": "application/json" } });
    }
    assert.ok(url.startsWith("https://github.com/nflverse/nflverse-data/releases/download/"), url);
    return files[url] != null ? gz(files[url]) : new Response("Not Found", { status: 404 });
  };
  return { fetch, asked };
}

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table bets (venue text not null, id text not null, event_id text not null default '', event text not null default '', outcome text not null default '', category text not null default '', price double precision, bid double precision, ask double precision, volume_day double precision not null default 0, volume double precision not null default 0, closes_at timestamptz, url text not null default '', seen_at timestamptz not null default now(), exclusive boolean not null default false, other text not null default '', match_key text not null default '', change_day float8, primary key (venue, id));`);
  const sql = Object.assign(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      let text = strings[0];
      values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
      return (await pg.query(text, values)).rows;
    },
    { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows },
  ) as never;
  return { sql, pg };
}
const kv = async (pg: Awaited<ReturnType<typeof memory>>["pg"], key: string) => (await pg.query<{ value: Record<string, unknown> }>("select value from kv where key = $1", [key])).rows[0]?.value;

test("the core loader: one read every 6 hours, the depth chart cut short, kept figures on failure", async () => {
  const { sql, pg } = await memory();
  const hub = github();
  const v = await loadNflCore(NOW, { sql, fetch: hub.fetch });
  assert.equal(v.note, null);
  assert.equal(v.readAt, new Date(NOW).toISOString());
  assert.equal(v.data?.week, 13);
  assert.equal(v.data?.matchups.length, 14);
  assert.equal(v.data?.depthAt, "2026-12-05T07:00:59Z");
  assert.deepEqual(v.data?.leftOut, ["Team statistics for 2025: no file yet"]);
  assert.deepEqual(hub.asked, [gamesUrl(), teamWeekUrl(2025), teamWeekUrl(2026), injuriesUrl(2026), depthUrl(2026)], "one file at a time, in order");
  const stored = await kv(pg, "nfl-desk-core");
  assert.equal((stored.data as { week: number }).week, 13, "the reduced figures are kept, never the files");

  // Fresh: no request.
  await loadNflCore(NOW + CORE_KEEP_MS - 60_000, { sql, fetch: hub.fetch });
  assert.equal(hub.asked.length, 5);

  // Stale and the host is down: the old figures stay, with a note; no retry for half an hour.
  const down = github({ [gamesUrl()]: () => new Response("oops", { status: 502 }) });
  const later = NOW + CORE_KEEP_MS + 60_000;
  const failed = await loadNflCore(later, { sql, fetch: down.fetch });
  assert.equal(failed.data?.week, 13);
  assert.equal(failed.readAt, new Date(NOW).toISOString(), "the read time is the old one");
  assert.match(failed.note ?? "", /last figures read/);
  await loadNflCore(later + CORE_RETRY_MS - 60_000, { sql, fetch: down.fetch });
  assert.equal(down.asked.length, 1, "not tried again inside half an hour");

  // A refusal pauses github.com for a day, keeping the figures.
  const refusing = github({ [gamesUrl()]: () => new Response("slow down", { status: 429 }) });
  const r = await loadNflCore(later + CORE_RETRY_MS + 60_000, { sql, fetch: refusing.fetch });
  assert.match(r.note ?? "", /turned a request down just now \(answer 429\)/);
  assert.equal(r.data?.week, 13);
  const again = await loadNflCore(later + CORE_RETRY_MS + 2 * 3600_000, { sql, fetch: refusing.fetch });
  assert.equal(refusing.asked.length, 1, "no request while paused");
  assert.match(again.note ?? "", /not asking it again for a day/);
  await loadNflCore(later + CORE_RETRY_MS + PAUSE_MS + 120_000, { sql, fetch: hub.fetch });
  assert.equal(hub.asked.length, 10, "asked again after the day");
});

test("the core loader respects the player-usage loader's pause on github.com, and a web page counts as a refusal", async () => {
  const { sql, pg } = await memory();
  await pg.query("insert into kv (key, value) values ('nflverse-usage', $1::jsonb)", [JSON.stringify({ pausedAt: NOW - 3600_000 })]);
  const hub = github();
  const v = await loadNflCore(NOW, { sql, fetch: hub.fetch });
  assert.equal(hub.asked.length, 0);
  assert.equal(v.data, null);
  assert.match(v.note ?? "", /not asking it again for a day/);

  const fresh = await memory();
  const page = github({ [gamesUrl()]: () => new Response("<html>rate limited</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }) });
  const p = await loadNflCore(NOW, { sql: fresh.sql, fetch: page.fetch });
  assert.match(p.note ?? "", /turned a request down/);
  assert.equal(((await kv(fresh.pg, "nfl-desk-core")) as { pausedAt: number }).pausedAt, NOW);
});

test("optional files left out by name; a time budget that runs out keeps the last figures", async () => {
  const { sql } = await memory();
  const partial = github({ [depthUrl(2026)]: () => new Response("boom", { status: 500 }), [injuriesUrl(2026)]: () => new Response("Not Found", { status: 404 }) });
  const v = await loadNflCore(NOW, { sql, fetch: partial.fetch });
  assert.ok(v.data);
  assert.ok(v.data.leftOut.includes("Depth charts: could not be read in time"));
  assert.ok(v.data.leftOut.includes("Injury report: no file for this season yet"));
  assert.equal(v.data.depthAt, null);

  const slow: FetchLike = (url, init) =>
    new Promise((resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      void url;
    });
  const s = await loadNflCore(NOW + CORE_KEEP_MS + 1000, { sql, fetch: slow, budgetMs: 50 });
  assert.equal(s.data?.week, 13, "the kept figures");
  assert.match(s.note ?? "", /could not be read in time/);
});

test("weather: one Open-Meteo request for every outdoor game, kept 3 hours, a refusal pauses it, the weather pages' pause respected", async () => {
  const { sql, pg } = await memory();
  const hub = github();
  const core = (await loadNflCore(NOW, { sql, fetch: hub.fetch })).data!;
  const w = await loadNflWeather(core, NOW, { sql, fetch: hub.fetch });
  const meteo = hub.asked.filter((u) => u.startsWith("https://api.open-meteo.com/"));
  assert.equal(meteo.length, 1);
  assert.equal(w.data?.["2026_13_JAX_CHI"]?.tempF, 33);
  assert.equal(w.data?.["2026_13_GB_NO"], undefined, "no forecast for a dome");
  await loadNflWeather(core, NOW + WEATHER_KEEP_MS - 60_000, { sql, fetch: hub.fetch });
  assert.equal(hub.asked.filter((u) => u.includes("open-meteo")).length, 1);
  const refusing: FetchLike = async () => new Response("no", { status: 429 });
  const r = await loadNflWeather(core, NOW + WEATHER_KEEP_MS + 60_000, { sql, fetch: refusing });
  assert.match(r.note ?? "", /answer 429/);
  assert.equal(r.data?.["2026_13_JAX_CHI"]?.tempF, 33, "the last forecast stays");

  const other = await memory();
  await other.pg.query("insert into kv (key, value) values ('weather-forward-refusals', $1::jsonb)", [JSON.stringify({ "api.open-meteo.com": `${new Date(NOW - 3600_000).toISOString()} status 429` })]);
  const counted = github();
  const p = await loadNflWeather(core, NOW, { sql: other.sql, fetch: counted.fetch });
  assert.equal(counted.asked.length, 0);
  assert.match(p.note ?? "", /weather pages/);
  void pg;
});

test("exchange prices come from the stored bets only, and the forward record is written once per half hour", async () => {
  const { sql, pg } = await memory();
  const hub = github();
  const core = (await loadNflCore(NOW, { sql, fetch: hub.fetch })).data!;
  await pg.query(`insert into bets (venue, id, event, outcome, other, price, seen_at, closes_at) values
    ('kalshi', 'KXNFLGAME-26DEC06DETATL-ATL', 'Detroit at Atlanta', 'Atlanta', '', 0.27, '2026-12-05T20:00:00Z', null),
    ('polymarket', 'p1', 'Lions vs. Falcons', 'Lions', 'Falcons', 0.72, '2026-12-05T20:30:00Z', '2026-12-06T18:00:00Z'),
    ('kalshi', 'KXNBAGAME-26DEC06DETATL-ATL', 'x', 'Atlanta', '', 0.5, '2026-12-05T20:00:00Z', null)`);
  const ex = await loadNflExchanges(core, { sql });
  assert.equal(ex.data?.["2026_13_DET_ATL"].kalshi?.home, 0.27);
  assert.ok(Math.abs(ex.data!["2026_13_DET_ATL"].polymarket!.home - 0.28) < 1e-9);
  assert.equal(ex.readAt, "2026-12-05T20:30:00.000Z");
  assert.ok(hub.asked.every((u) => !/kalshi|polymarket/.test(u)), "no exchange is asked anything");

  const tally = await recordNflForward(core, ex.data, NOW, { sql });
  assert.equal(tally?.written, 0, "week 13 is before the registered start");
  assert.equal(tally?.status, "filling in");

  const all = await loadNflDesk(NOW + 60_000, { sql, fetch: hub.fetch });
  assert.equal(all.core.data?.week, 13);
  assert.ok(all.weather.data);
  assert.ok(all.exchanges.data);
  assert.ok(all.forward);
  // The market-anchored figure: one per matchup, within 5 points of the market's chance, and no row before 2026 week 14.
  assert.equal(Object.keys(all.anchored).length, all.core.data!.matchups.length);
  for (const a of Object.values(all.anchored)) if (a.home != null && a.market != null) assert.ok(Math.abs(a.home - a.market) <= 0.05 + 1e-12);
  assert.equal(all.anchoredForward?.written, 0, "week 13 is before the registered start");
});

test("the collector step's note reads as routine, or degraded when paused, never as a failure for a refusal", async () => {
  const { sql, pg } = await memory();
  const realFetch = globalThis.fetch;
  const hub = github();
  globalThis.fetch = hub.fetch as typeof fetch;
  try {
    const ok = await collectNflDesk(sql, NOW);
    assert.match(ok, /^nfl desk 2026 week 13, 14 games, forward 0 written, 0 graded, anchored 0 written, 0 graded$/);
    assert.equal(noteState(ok), "ok");
    await pg.query("update kv set value = jsonb_set(value, '{at}', '0'::jsonb) where key = 'nfl-desk-core'");
    globalThis.fetch = (async () => new Response("no", { status: 403 })) as typeof fetch;
    const paused = await collectNflDesk(sql, NOW + 3600_000);
    assert.match(paused, /paused for a day/);
    assert.equal(noteState(paused), "degraded");
  } finally {
    globalThis.fetch = realFetch;
  }
});
