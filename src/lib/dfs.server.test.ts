// The DFS reader, store and grader against an in-memory Postgres (PGLite) with every migration applied. A fake fetch
// serves saved real pages (Daily Fantasy Fuel, the NHL, nflverse); no network.
//   node --experimental-strip-types --test src/lib/dfs.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { collectDfs, gradeDfs, loadDfsView, READER_KEY, DFS_REFRESH_MS } = await import("./dfs.server.ts");
const { dkNflPoints } = await import("./dfs.ts");

const raw = (name: string) => readFileSync(new URL(`./__fixtures__/dfs/${name}`, import.meta.url));
const html = (name: string) => gunzipSync(raw(name)).toString("utf8");
const PAGES: Record<string, string> = {
  "https://www.dailyfantasyfuel.com/nfl/projections/draftkings": html("dff-nfl-draftkings-2026-12-07.html.gz"),
  "https://www.dailyfantasyfuel.com/nhl/projections/draftkings": html("dff-nhl-draftkings-2026-12-07.html.gz"),
  "https://www.dailyfantasyfuel.com/mlb/projections/draftkings": html("dff-mlb-draftkings-2026-12-07.html.gz"),
  "https://www.dailyfantasyfuel.com/nba/projections/fanduel": html("dff-nba-fanduel-2026-12-07.html.gz"),
};
const NOW = Date.parse("2026-12-07T20:30:00Z");

type Answer = { status: number; body: string | Uint8Array; type?: string };
function fakeFetch(answer: (url: string) => Answer, seen: string[]) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    assert.ok(!/draftkings\.com/.test(new URL(url).host), "never a draftkings.com host");
    const ua = new Headers(init?.headers).get("User-Agent");
    assert.equal(ua, "PulseDesk/1.0 (personal research)");
    const a = answer(url);
    return new Response(a.body as BodyInit, { status: a.status, headers: { "Content-Type": a.type ?? "text/html" } });
  }) as typeof fetch;
}
const dffAnswer = (url: string): Answer => (PAGES[url] ? { status: 200, body: PAGES[url] } : { status: 200, body: "<html><title>x</title><script>window.sport = 'NBA'; window.platform = 'draftkings';</script></html>" });

test("each page is read once, stored per player and kept; not asked again inside 2 hours", async () => {
  const sql = await migratedDb();
  const seen: string[] = [];
  const fetch = fakeFetch((u) => {
    // The NBA DraftKings stand-in is not the real sport/page pair for other URLs; serve a wrong-sport page for them.
    if (/nba\/projections\/draftkings|nfl\/projections\/fanduel|nhl\/projections\/fanduel|mlb\/projections\/fanduel/.test(u)) return { status: 200, body: "<html><script>window.sport = 'XX';</script></html>" };
    return dffAnswer(u);
  }, seen);
  const note = await collectDfs({ sql, fetch, now: NOW, budgetMs: 60_000 });
  assert.equal(seen.length, 8, note);
  assert.ok(seen.every((u) => u.startsWith("https://www.dailyfantasyfuel.com/")));
  const counts = (await sql.query(`select sport, site, count(*)::int as n from dfs_snapshots group by 1, 2 order by 1, 2`)) as Array<{ sport: string; site: string; n: number }>;
  assert.deepEqual(counts, [
    { sport: "nba", site: "fanduel", n: 25 },
    { sport: "nfl", site: "draftkings", n: 25 },
    { sport: "nhl", site: "draftkings", n: 25 },
  ]);
  const [jsn] = (await sql.query(`select salary, proj, team, opp, slate_id, slate_date::text as d, extra from dfs_snapshots where name = 'Jaxon Smith-Njigba'`)) as Array<Record<string, unknown>>;
  assert.deepEqual({ ...jsn, proj: Number(jsn.proj) }, { salary: 9600, proj: 28.6, team: "SEA", opp: "DAL", slate_id: "266F8", d: "2026-12-07", extra: {} });

  const again = await collectDfs({ sql, fetch, now: NOW + DFS_REFRESH_MS - 60_000 });
  assert.equal(seen.length, 8);
  assert.match(again, /within 2 hours/);
  // After 2 hours the full pages are read again and appended (a history); the empty MLB page waits 12 hours.
  await collectDfs({ sql, fetch, now: NOW + DFS_REFRESH_MS + 1, budgetMs: 60_000 });
  assert.ok(!seen.slice(8).includes("https://www.dailyfantasyfuel.com/mlb/projections/draftkings"));
  const [{ n }] = (await sql.query(`select count(*)::int as n from dfs_snapshots where sport = 'nfl'`)) as Array<{ n: number }>;
  assert.equal(n, 50);
});

test("a 403 stops the host for good: nothing is asked again, and the page says so", async () => {
  const sql = await migratedDb();
  const seen: string[] = [];
  const fetch = fakeFetch(() => ({ status: 403, body: "denied" }), seen);
  const note = await collectDfs({ sql, fetch, now: NOW });
  assert.equal(seen.length, 1);
  assert.match(note, /answered 403: host stopped/);
  const later = await collectDfs({ sql, fetch, now: NOW + 30 * 86400_000 });
  assert.equal(seen.length, 1);
  assert.match(later, /paused for good/);
  const view = await loadDfsView(["nfl"], { sql, now: NOW });
  assert.equal(view.stopped?.status, 403);
});

test("a bot-check page stops the host too", async () => {
  const sql = await migratedDb();
  const seen: string[] = [];
  const fetch = fakeFetch(() => ({ status: 200, body: "<html><head><title>Just a moment...</title></head></html>" }), seen);
  await collectDfs({ sql, fetch, now: NOW });
  await collectDfs({ sql, fetch, now: NOW + 5 * 3600_000 });
  assert.equal(seen.length, 1);
  const [{ value }] = (await sql.query(`select value from kv where key = $1`, [READER_KEY])) as Array<{ value: { stopped?: { why: string } } }>;
  assert.match(value.stopped!.why, /bot check/);
});

test("a failed read is quiet and tried again on the next due pass", async () => {
  const sql = await migratedDb();
  const seen: string[] = [];
  const fetch = (async (u: string) => {
    seen.push(String(u));
    throw new TypeError("network down");
  }) as unknown as typeof globalThis.fetch;
  const note = await collectDfs({ sql, fetch, now: NOW, budgetMs: 60_000 });
  assert.equal(seen.length, 8);
  assert.doesNotMatch(note, /failed|stopped/);
  const [{ value }] = (await sql.query(`select value from kv where key = $1`, [READER_KEY])) as Array<{ value: { stopped?: unknown } }>;
  assert.equal(value.stopped, undefined);
});

async function insertSnap(sql: Awaited<ReturnType<typeof migratedDb>>, sport: string, day: string, readAt: string, rows: Array<[string, string, string, string, string, number, number]>) {
  for (const [id, first, last, pos, team, salary, proj] of rows) {
    await sql.query(
      `insert into dfs_snapshots (sport, site, slate_date, slate_id, player_id, read_at, name, first_name, last_name, pos, team, opp, loc, salary, proj) values ($1, 'draftkings', $2::date, 'S1', $3, $4::timestamptz, $5, $6, $7, $8, $9, $10, 'vs', $11, $12)`,
      [sport, day, id, readAt, `${first} ${last}`, first, last, pos, team, sport === "nhl" ? (team === "SJS" ? "PIT" : "SJS") : team === "SEA" ? "SF" : "SEA", salary, proj],
    );
  }
}

test("an NHL slate is graded from the NHL's own box scores, on the last read before the first game", async () => {
  const sql = await migratedDb();
  const pre = [
    ["1", "Will", "Smith", "C", "SJS", 5000, 10],
    ["2", "Kiefer", "Sherwood", "W", "SJS", 4000, 8],
    ["3", "Yaroslav", "Askarov", "G", "SJS", 8000, 9],
    ["4", "Sergei", "Murashov", "G", "PIT", 7500, 12],
    ["5", "Rutger", "McGroarty", "W", "PIT", 3500, 6],
    ["6", "Bryan", "Rust", "W", "PIT", 6000, 11],
    ["7", "Nobody", "Here", "W", "PIT", 3000, 4],
  ] as Array<[string, string, string, string, string, number, number]>;
  await insertSnap(sql, "nhl", "2026-12-06", "2026-12-06T18:00:00Z", pre);
  // A read AFTER the 20:00Z start must not be used: its projections differ.
  await insertSnap(sql, "nhl", "2026-12-06", "2026-12-06T21:00:00Z", pre.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5], 99 - Number(r[0])]));
  const seen: string[] = [];
  const fetch = fakeFetch((u) => {
    if (u === "https://api-web.nhle.com/v1/score/2026-12-06") return { status: 200, body: gunzipSync(raw("nhl-score-2026-12-06.json.gz")), type: "application/json" };
    if (u === "https://api-web.nhle.com/v1/gamecenter/2026020476/boxscore") return { status: 200, body: gunzipSync(raw("nhl-box-2026020476.json.gz")), type: "application/json" };
    return { status: 404, body: "" };
  }, seen);
  const note = await gradeDfs({ sql, fetch, now: Date.parse("2026-12-07T15:00:00Z") });
  assert.match(note, /nhl 2026-12-06 graded \(6 players\)/);
  assert.deepEqual(seen, ["https://api-web.nhle.com/v1/score/2026-12-06", "https://api-web.nhle.com/v1/gamecenter/2026020476/boxscore"]);
  const [g] = (await sql.query(`select status, n, unmatched, lock_at::text as lock_at, frozen_read_at, players, k from dfs_slate_grades`)) as Array<{ status: string; n: number; unmatched: number; lock_at: string; frozen_read_at: string; players: Array<{ name: string; proj: number; actual: number }>; k: number }>;
  assert.equal(g.status, "graded");
  assert.equal(g.n, 6);
  assert.equal(g.unmatched, 1);
  assert.equal(new Date(g.lock_at).toISOString(), "2026-12-06T20:00:00.000Z");
  assert.equal(new Date(g.frozen_read_at).toISOString(), "2026-12-06T18:00:00.000Z");
  const by = Object.fromEntries(g.players.map((p) => [p.name, p]));
  assert.equal(by["Will Smith"].actual, 11.5);
  assert.equal(by["Kiefer Sherwood"].actual, 10.5);
  assert.equal(by["Yaroslav Askarov"].actual, 12.5);
  assert.equal(by["Sergei Murashov"].actual, 19.3);
  assert.equal(by["Will Smith"].proj, 10);
  assert.ok(Math.abs(g.k - 1.5) < 1e-6);
  // Graded once; a later pass leaves it alone and asks nothing.
  await gradeDfs({ sql, fetch, now: Date.parse("2026-12-08T15:00:00Z") });
  assert.equal(seen.length, 2);
  const view = await loadDfsView(["nhl"], { sql, now: Date.parse("2026-12-08T15:00:00Z") });
  assert.equal(view.graded.nhl.graded, 1);
  assert.equal(view.verdicts[0].state, "running");
  assert.equal(view.verdicts[0].counted, 0); // 6 players: fewer than the 10 a slate needs to count
});

test("an NHL slate whose games are not final waits, and is tried again after 3 hours", async () => {
  const sql = await migratedDb();
  await insertSnap(sql, "nhl", "2026-12-06", "2026-12-06T18:00:00Z", [["1", "Will", "Smith", "C", "SJS", 5000, 10]]);
  const day = JSON.parse(gunzipSync(raw("nhl-score-2026-12-06.json.gz")).toString("utf8"));
  day.games[0].gameState = "LIVE";
  const seen: string[] = [];
  const fetch = fakeFetch(() => ({ status: 200, body: JSON.stringify(day), type: "application/json" }), seen);
  const t = Date.parse("2026-12-06T21:00:00Z");
  assert.match(await gradeDfs({ sql, fetch, now: t }), /waiting \(games not final\)/);
  await gradeDfs({ sql, fetch, now: t + 3600_000 });
  assert.equal(seen.length, 1);
  await gradeDfs({ sql, fetch, now: t + 3 * 3600_000 + 1 });
  assert.equal(seen.length, 2);
});

test("an NFL slate is graded from nflverse's weekly statistics once the stored schedule shows its games final", async () => {
  const sql = await migratedDb();
  const kickoff = Date.parse("2026-11-29T21:25:00Z");
  await sql.query(`insert into kv (key, value, at) values ('nfl-desk-core', $1::jsonb, now())`, [JSON.stringify({ at: 1, data: { matchups: [{ day: "2026-11-29", week: 12, season: 2026, kickoff, played: true, home: { team: "SF" }, away: { team: "SEA" } }] } })]);
  await insertSnap(sql, "nfl", "2026-11-29", "2026-11-29T17:00:00Z", [
    ["a", "Jaxon", "Smith-Njigba", "WR", "SEA", 8800, 24],
    ["b", "Sam", "Darnold", "QB", "SEA", 6000, 18],
    ["c", "Christian", "McCaffrey", "RB", "SF", 8500, 21],
    ["d", "Deebo", "Samuel Sr.", "WR", "SF", 5000, 11],
    ["e", "Seahawks", "", "DST", "SEA", 3000, 7],
    ["f", "Not", "Aplayer", "WR", "SF", 3000, 5],
  ]);
  const seen: string[] = [];
  const fetch = fakeFetch((u) => {
    if (u === "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_2026.csv.gz") return { status: 200, body: raw("nflverse-week12-SEA-SF.csv.gz"), type: "application/gzip" };
    return { status: 404, body: "" };
  }, seen);
  const note = await gradeDfs({ sql, fetch, now: Date.parse("2026-12-01T15:00:00Z") });
  assert.match(note, /nfl 2026-11-29 graded \(4 players\)/);
  assert.equal(seen.length, 1);
  const [g] = (await sql.query(`select status, n, unmatched, players from dfs_slate_grades where sport = 'nfl'`)) as Array<{ status: string; n: number; unmatched: number; players: Array<{ name: string; actual: number }> }>;
  assert.equal(g.status, "graded");
  assert.equal(g.unmatched, 1); // the made-up name; the DST is left out by rule, not counted as unmatched
  const by = Object.fromEntries(g.players.map((p) => [p.name, p.actual]));
  assert.equal(by["Jaxon Smith-Njigba"], 29.8);
  assert.equal(by["Sam Darnold"], 17.04);
  assert.equal(by["Christian McCaffrey"], 19.1);
  assert.equal(typeof by["Deebo Samuel Sr."], "number");
  assert.equal(dkNflPoints({ passYds: 0, passTd: 0, int: 0, rushYds: 55, rushTd: 0, rec: 5, recYds: 26, recTd: 1, fumLost: 0, twoPt: 0, stTd: 0, fumRecTd: 0 }), 19.1);
});

test("an NFL slate waits while a game is not final", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into kv (key, value, at) values ('nfl-desk-core', $1::jsonb, now())`, [JSON.stringify({ data: { matchups: [{ day: "2026-12-07", week: 13, season: 2026, kickoff: Date.parse("2026-12-08T01:15:00Z"), played: false, home: { team: "SEA" }, away: { team: "DAL" } }] } })]);
  await insertSnap(sql, "nfl", "2026-12-07", "2026-12-07T17:00:00Z", [["a", "Jaxon", "Smith-Njigba", "WR", "SEA", 9600, 28.6]]);
  const seen: string[] = [];
  const note = await gradeDfs({ sql, fetch: fakeFetch(() => ({ status: 404, body: "" }), seen), now: Date.parse("2026-12-07T23:00:00Z") });
  assert.match(note, /waiting \(games not final\)/);
  assert.equal(seen.length, 0);
});

test("a slate read only after its first game started is recorded as having no pre-lock read, never graded", async () => {
  const sql = await migratedDb();
  await insertSnap(sql, "nhl", "2026-12-06", "2026-12-06T20:30:00Z", [["1", "Will", "Smith", "C", "SJS", 5000, 10]]);
  const fetch = fakeFetch((u) => (u.includes("/score/") ? { status: 200, body: gunzipSync(raw("nhl-score-2026-12-06.json.gz")), type: "application/json" } : { status: 200, body: gunzipSync(raw("nhl-box-2026020476.json.gz")), type: "application/json" }), []);
  assert.match(await gradeDfs({ sql, fetch, now: Date.parse("2026-12-07T15:00:00Z") }), /no pre-lock read/);
  const [g] = (await sql.query(`select status, n from dfs_slate_grades`)) as Array<{ status: string; n: number | null }>;
  assert.deepEqual(g, { status: "no pre-lock read", n: null });
});

test("the page view: the latest read per sport and site, lock from the stored schedule, untested", async () => {
  const sql = await migratedDb();
  const seen: string[] = [];
  await collectDfs({ sql, fetch: fakeFetch(dffAnswer, seen), now: NOW, budgetMs: 60_000 });
  await sql.query(`insert into kv (key, value, at) values ('nfl-desk-core', $1::jsonb, now())`, [JSON.stringify({ data: { matchups: [
    { day: "2026-12-07", week: 13, season: 2026, kickoff: Date.parse("2026-12-08T01:15:00Z"), played: false, home: { team: "SEA" }, away: { team: "DAL" } },
    { day: "2026-12-07", week: 13, season: 2026, kickoff: Date.parse("2026-12-08T01:00:00Z"), played: false, home: { team: "NE" }, away: { team: "MIN" } },
  ] } })]);
  const view = await loadDfsView(["nfl"], { sql, now: NOW });
  assert.equal(view.slates.length, 1);
  const s = view.slates[0];
  assert.equal(s.site, "draftkings");
  assert.equal(s.players.length, 25);
  assert.equal(s.players[0].name, "Jaxon Smith-Njigba");
  assert.deepEqual(s.games, ["DAL@SEA", "MIN@NE"]);
  assert.equal(s.lockAt, "2026-12-08T01:00:00.000Z");
  assert.equal(s.readAt, new Date(NOW).toISOString());
  assert.equal(view.verdicts[0].state, "running");
  assert.equal(view.stopped, null);
  assert.ok(view.pagesReadAt["nfl/draftkings"]);
});
