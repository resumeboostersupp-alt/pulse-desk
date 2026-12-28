// bp15: the college basketball reader is off and asks nothing; football's share of the shared pool is safe; the names,
// the chance and the owner's dry read. No network: every fetch here is a fake.
//   node --experimental-strip-types --test src/lib/outside/cbb.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { QUOTA_RULES } from "../ingest/quota.ts";
import { matchHoops, schoolForms, schoolOf } from "./college-hoops.ts";
import { CBB_ON, CBBD_HOST, cbbSeason, eloChance, FOOTBALL_UNCOUNTED, mayAsk, parseElo, parseGames, parseTeams, POOL, POOL_STOP, toMatchable } from "../bp15/cbb.ts";
import { NAMES_BAR, scoreNames, unmatched } from "../bp15/names.ts";
import { HARD, SCHOOLS } from "../bp15/schools.fixture.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { cbbDry, DRY_KEY, PAUSE_KEY, readGames } = await import("../bp15/cbb.server.ts");

const NOW = Date.parse("2027-01-06T15:00:00Z");
const DAY = 86_400_000;
const KEY = "test-key";
const env = { CFBD_API_KEY: KEY };
const at = (h: number) => new Date(NOW + h * 3600_000).toISOString();
const game = (over: Record<string, unknown> = {}) => ({ id: 1, startDate: at(9), homeTeam: "Mississippi State", awayTeam: "Georgia Tech", neutralSite: false, status: "scheduled", homeTeamEloStart: 1600, awayTeamEloStart: 1500, homePoints: null, awayPoints: null, ...over });

function fake(answers: Record<string, unknown>, status = 200, left?: number) {
  const asked: Array<{ url: URL; auth: string | null }> = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    asked.push({ url: u, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(answers[u.pathname] ?? []), { status, headers: { "content-type": "application/json", ...(left == null ? {} : { "x-calllimit-remaining": String(left) }) } });
  };
  return { fetch, asked };
}
const FULL = { "/teams": [{ school: "Georgia Tech" }, { school: "Mississippi State" }], "/ratings/elo": [{ team: "Georgia Tech", elo: 1500 }, { team: "Mississippi State", elo: 1600 }], "/games": [game(), game({ id: 2, homeTeamEloStart: null })] };

test("the switch is off: the reader asks nothing, and nothing outside its own files and the owner's route uses it", async () => {
  assert.equal(CBB_ON, false);
  const sql = (await migratedDb()) as Sql;
  const f = fake(FULL);
  assert.deepEqual(await readGames({ sql, fetch: f.fetch, now: NOW, env }), { games: [], why: "switched off" });
  assert.equal(f.asked.length, 0);
  const { readdirSync, readFileSync } = await import("node:fs");
  const src = new URL("../../", import.meta.url);
  const users = (readdirSync(src, { recursive: true }) as string[]).filter((p) => /\.tsx?$/.test(p) && !/\.test\.ts$/.test(p) && !/lib[\\/]bp15[\\/]/.test(p) && /bp15\/cbb|collegebasketballdata/.test(readFileSync(new URL(p, src), "utf8"))).map((p) => p.replaceAll("\\", "/")).sort();
  assert.deepEqual(users, ["lib/api-quotas.ts", "lib/connections.ts", "lib/ingest/quota.ts", "routes/api/jobs.ts"]);
});

test("football never loses its share: every cap spent together stays under the pool, and basketball stops first", () => {
  const cap = QUOTA_RULES.cbbd.perMonth!;
  assert.ok(FOOTBALL_UNCOUNTED + QUOTA_RULES.cfbd.perMonth! + cap <= POOL);
  assert.ok(QUOTA_RULES.cbbd.perDay! * 31 <= cap);
  const end = Date.parse("2027-01-31T12:00:00Z");
  assert.equal(mayAsk({ football: 0, basketball: 0 }, NOW).ok, true);
  assert.equal(mayAsk({ football: 140, basketball: cap }, end).ok, true, "a planned month fits");
  assert.equal(mayAsk({ football: 400, basketball: 0 }, NOW).ok, true);
  assert.equal(mayAsk({ football: 420, basketball: 0 }, NOW).ok, false);
  assert.equal(mayAsk({ football: 0, basketball: 0, providerUsed: POOL_STOP }, NOW).ok, false, "the provider's own count is believed when it is higher");
  assert.equal(mayAsk({ football: null, basketball: 0 }, NOW).ok, false, "an unread count stops it");
});

test("the budget is enforced on the request path: football's use, a failed store and a refusal each stop the call", async () => {
  const sql = (await migratedDb()) as Sql;
  const f = fake(FULL, 200, 900);
  const deps = { sql, fetch: f.fetch, now: NOW, env, on: true };
  assert.equal((await readGames(deps)).games.length, 2);
  assert.equal(f.asked[0].url.hostname, CBBD_HOST);
  assert.equal(f.asked[0].auth, `Bearer ${KEY}`);
  assert.ok(!f.asked[0].url.href.includes(KEY), "the key is never in the address");
  await sql`insert into api_quota (id, win, period, used, cap) values ('cfbd', 'month', '2027-01', 500, 600)`;
  assert.match((await readGames(deps)).why ?? "", /kept for football/);
  assert.equal(f.asked.length, 1);

  const broken = (async () => { throw new Error("down"); }) as unknown as Sql;
  assert.ok((await readGames({ ...deps, sql: broken })).why);
  assert.equal(f.asked.length, 1, "no store, no request");

  const fresh = (await migratedDb()) as Sql;
  const no = fake({}, 403);
  assert.match((await readGames({ ...deps, sql: fresh, fetch: no.fetch })).why ?? "", /refused \(403\)/);
  assert.match((await readGames({ ...deps, sql: fresh, fetch: no.fetch, now: NOW + DAY / 2 })).why ?? "", /^paused until/);
  assert.equal(no.asked.length, 1);
  assert.equal((await fresh<{ n: number }>`select count(*)::int as n from kv where key = ${PAUSE_KEY}`)[0].n, 1);
});

test("the owner's dry read: three calls once a day, counts and names only, and the second day says what moved", async () => {
  const sql = (await migratedDb()) as Sql;
  await sql`insert into bets (venue, id, event_id, event, outcome) values ('kalshi', 'KXNCAAMBGAME-27JAN06GTMSST-GT', 'e', 'Georgia Tech at Mississippi St.', 'Georgia Tech'), ('kalshi', 'KXNCAAMBGAME-27JAN06GTMSST-MSST', 'e', 'x', 'Mississippi St.'), ('kalshi', 'KXNCAAMBGAME-27JAN06XY-X', 'f', 'x', 'Nowhere Tech')`;
  const f = fake(FULL);
  const deps = { sql, fetch: f.fetch, now: NOW, env };
  const idle = await cbbDry(deps, false);
  assert.equal(idle.asked, 0);
  assert.equal(f.asked.length, 0, "without go=1 nothing is asked");
  const a = await cbbDry(deps, true);
  assert.deepEqual(f.asked.map((x) => x.url.pathname), ["/teams", "/ratings/elo", "/games"]);
  assert.ok("ratings" in a && "names" in a);
  assert.deepEqual([a.ok, a.ratings.teams, a.games.ahead, a.games.withBothRatings], [true, 2, 2, 1]);
  assert.deepEqual(a.names, { exchange: 3, matched: 2, unmatched: ["Nowhere Tech"] });
  assert.ok(!/1500|1600|test-key/.test(JSON.stringify(a)), "no rating and no key in the answer");
  assert.equal((await cbbDry(deps, true)).asked, 0, "once a UTC day");
  assert.equal(f.asked.length, 3);
  const g = fake({ ...FULL, "/ratings/elo": [{ team: "Georgia Tech", elo: 1510 }, { team: "Mississippi State", elo: 1600 }], "/games": [game({ startDate: at(40), awayTeamEloStart: 1510 })] });
  const b = await cbbDry({ ...deps, fetch: g.fetch, now: NOW + DAY }, true);
  assert.ok("ratings" in b);
  assert.deepEqual([b.ratings.again, b.ratings.moved], [2, 1]);
  assert.deepEqual(b.games.sinceLast, { again: 1, same: 0, changed: 1 });
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv where key = ${DRY_KEY}`)[0].n, 1);
  const no = fake({}, 401);
  const c = await cbbDry({ ...deps, fetch: no.fetch, now: NOW + 2 * DAY }, true);
  assert.equal(c.ok, false);
  assert.equal(no.asked.length, 1, "a first call that fails is the last");
});

test("the chance: both ratings, the home edge, none on a neutral floor, nothing without a rating", () => {
  assert.equal(eloChance({ homeElo: 1500, awayElo: 1500, neutral: true }), 0.5);
  const home = eloChance({ homeElo: 1500, awayElo: 1500, neutral: false })!;
  assert.ok(home > 0.59 && home < 0.6, String(home));
  assert.ok(Math.abs(eloChance({ homeElo: 1900, awayElo: 1500, neutral: true })! - 10 / 11) < 1e-9);
  assert.equal(eloChance({ homeElo: null, awayElo: 1500, neutral: true }), null);
  assert.equal(cbbSeason(NOW), 2027);
  assert.equal(cbbSeason(Date.parse("2026-11-20T00:00:00Z")), 2027);
});

test("the parsers: no floor stated, no game; other shapes give nothing", () => {
  assert.equal(parseGames([game()]).length, 1);
  assert.equal(parseGames([game({ neutralSite: undefined }), game({ startDate: "soon" }), game({ awayTeam: "" })]).length, 0);
  assert.equal(parseGames([game({ homePoints: 70 })])[0].played, true);
  for (const bad of [null, {}, "x", [1, null, []]]) {
    assert.deepEqual(parseGames(bad), []);
    assert.deepEqual(parseTeams(bad), []);
    assert.equal(parseElo(bad).size, 0);
  }
});

test("a Kalshi game takes its chance from its own two schools; a begun or unrated game takes none", () => {
  const q = { venue: "kalshi", title: "Georgia Tech at Mississippi St. (GT at MSST (Jan 6))", category: "Sports", closesAt: "2027-01-09T00:00:00Z", rules: "If Georgia Tech wins the Georgia Tech at Mississippi St. men's college basketball game originally scheduled for Jan 6, 2027, the market resolves to Yes.", outcomes: [{ label: "Georgia Tech", price: 0.3 }, { label: "Mississippi St.", price: 0.7 }] };
  const hit = matchHoops(q, toMatchable(parseGames([game()]), NOW), NOW);
  assert.ok(hit);
  const [gt, ms] = hit.picks;
  assert.equal(ms.team, "Mississippi State");
  assert.ok(Math.abs(gt.chance + ms.chance - 1) < 1e-9 && ms.chance > 0.7, `${gt.chance} ${ms.chance}`);
  assert.equal(matchHoops(q, toMatchable(parseGames([game()]), NOW + DAY / 2), NOW + DAY / 2), null, "begun");
  assert.equal(matchHoops(q, toMatchable(parseGames([game({ homeTeamEloStart: null })]), NOW), NOW), null, "unrated");
});

test("names: three ways of writing each of 365 schools, 38 other names and 10 absent schools; no wrong school", () => {
  const teams = SCHOOLS.map((s) => s.school);
  assert.equal(new Set(teams).size, 365);
  const short = (s: string) => s.replace(/\bState\b/, "St.");
  const labels = [...SCHOOLS.flatMap((s) => [s.school, short(s.school), `${s.school} ${s.nickname}`].map((name) => ({ name, school: s.school }))), ...HARD];
  const r = scoreNames(labels, teams);
  assert.deepEqual(r.wrong, []);
  assert.deepEqual(r.missed, ["Queens University Royals"]);
  assert.equal(r.pass, true);
  // The same names against the other habit of writing the list ("Kansas St.").
  const r2 = scoreNames(labels.map((l) => ({ ...l, school: l.school && short(l.school) })), teams.map(short));
  assert.deepEqual(r2.wrong, []);
  assert.equal(r2.pass, true);
  // No two schools share a form.
  const seen = new Map<string, string>();
  for (const t of teams) for (const f of schoolForms(t)) {
    assert.ok((seen.get(f) ?? t) === t, `${f}: ${seen.get(f)} and ${t}`);
    seen.set(f, t);
  }
});

test("names: the harness can fail (positive control)", () => {
  const bad = scoreNames([{ name: "Kansas Jayhawks", school: "Kentucky" }, { name: "Nobody", school: "Kansas" }], ["Kansas", "Kentucky"]);
  assert.deepEqual([bad.wrong.length, bad.missed.length, bad.pass], [1, 1, false]);
  assert.equal(scoreNames(SCHOOLS.slice(0, NAMES_BAR.names - 1).map((s) => ({ name: s.school, school: s.school })), SCHOOLS.map((s) => s.school)).pass, false, "too few names");
  assert.deepEqual(unmatched(["Kansas", "Nobody", "Nobody"], ["Kansas"]), ["Nobody"]);
  assert.equal(schoolOf("Texas Wesleyan Rams", ["Texas"]), null);
});
