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
import { agree, gamesSeen, keptGames, ratingChecks } from "../bp15/cbb-dry.ts";
import { pairGames, pairsSeen, type QuoteRow } from "../bp15/cbb-pairs.ts";
import { NAMES_BAR, schoolNamed, scoreNames, unmatched } from "../bp15/names.ts";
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

type Dry = Extract<Awaited<ReturnType<typeof cbbDry>>, { names: unknown }>;
const full = (r: Awaited<ReturnType<typeof cbbDry>>): Dry => {
  assert.ok("names" in r, "note" in r ? r.note : "no answer");
  return r as Dry;
};
const over = (o: Record<string, unknown> = {}) => game({ startDate: at(-20), status: "final", homePoints: 70, awayPoints: 60, homeTeamEloEnd: 1605, awayTeamEloEnd: 1495, ...o });

test("the owner's dry read: three calls once a day, no rating in the answer, its own copy and nothing else stored", async () => {
  const sql = (await migratedDb()) as Sql;
  await sql`insert into bets (venue, id, event_id, event, outcome) values ('kalshi', 'KXNCAAMBGAME-27JAN06GTMSST-GT', 'e', 'Georgia Tech at Mississippi St.', 'Georgia Tech'), ('kalshi', 'KXNCAAMBGAME-27JAN06GTMSST-MSST', 'e', 'x', 'Mississippi St.'), ('kalshi', 'KXNCAAMBGAME-27JAN06XY-X', 'f', 'x', 'Nowhere Tech')`;
  // The first read's copy, as the release before this one stored it: ratings, and no game.
  const first = JSON.stringify({ at: new Date(NOW - DAY).toISOString(), elo: { "Georgia Tech": 1500, "Mississippi State": 1590 }, games: {} });
  await sql`insert into kv (key, value, at) values (${DRY_KEY}, ${first}::jsonb, now())`;
  const f = fake({ ...FULL, "/games": [game(), game({ id: 2, homeTeamEloStart: null }), over({ id: 3 })] });
  const deps = { sql, fetch: f.fetch, now: NOW, env };
  assert.equal((await cbbDry(deps, false)).asked, 0);
  assert.equal(f.asked.length, 0, "without go=1 nothing is asked");
  // Two runs at the same moment: one asks, the other does not.
  const both = await Promise.all([cbbDry(deps, true), cbbDry(deps, true)]);
  assert.deepEqual(both.map((r) => r.asked).sort(), [0, 3]);
  assert.deepEqual(f.asked.map((x) => x.url.pathname), ["/teams", "/ratings/elo", "/games"]);
  const a = full(both.find((r) => r.asked === 3)!);
  assert.deepEqual([a.ok, a.ratings.teams, a.ratings.again, a.ratings.moved], [true, 2, 2, 1]);
  assert.deepEqual(a.names, { exchange: 3, matched: 2, unmatched: ["Nowhere Tech"], schoolsNotReached: [], byAnotherForm: { "Mississippi St.": "Mississippi State" }, gameTeamsNotOnTheList: 0 });
  assert.deepEqual(a.games.sinceEachRead, [], "the first read kept no game to compare with");
  assert.ok(!/1[456]\d\d\b(?!-)|test-key/.test(JSON.stringify(a)), "no rating and no key in the answer");
  assert.equal((await cbbDry({ ...deps, now: NOW + 3600_000 }, true)).asked, 0, "once a UTC day");
  const later = await cbbDry({ ...deps, now: NOW + 3600_000 }, false);
  assert.ok("pairs" in later && later.pairs);
  assert.deepEqual([later.pairs.kalshiGames, later.pairs.notPaired], [2, { notTwoSides: 1, nameNotFound: 0, noSuchGame: 0, twoSuchGames: 1 }], "store only: two games of one pair on one day are no pair");
  assert.equal(f.asked.length, 3);
  const keys = (await sql<{ key: string }>`select key from kv where key like 'bp15%' order by key`).map((r) => r.key);
  assert.deepEqual(keys, ["bp15-cbb-dry", "bp15-cbb-dry-day", "bp15-cbb-dry:2027-01-06"]);
  assert.equal((await sql<{ v: string }>`select value::text as v from kv where key = ${DRY_KEY}`)[0].v, (await sql<{ v: string }>`select ${first}::jsonb::text as v`)[0].v, "the first read's copy stands");
  const no = fake({}, 401);
  const c = await cbbDry({ ...deps, fetch: no.fetch, now: NOW + DAY }, true);
  assert.deepEqual([c.ok, no.asked.length], [false, 1], "a first call that fails is the last");
  assert.equal((await cbbDry({ ...deps, fetch: no.fetch, now: NOW + DAY + 60_000 }, true)).asked, 0, "a failed read has used its day too");
});

test("the next day's read tells the three cases apart: fixed, moving, filled in only after the game", async () => {
  const sql = (await migratedDb()) as Sql;
  for (const [name, before, after, want] of [
    ["fixed", 1500, 1500, { same: 2, further: 0, emptyThenFilled: 0 }],
    ["moves", 1500, 1512, { same: 1, further: 1, emptyThenFilled: 0 }],
    ["late", null, 1500, { same: 1, further: 0, emptyThenFilled: 1 }],
  ] as const) {
    await sql`delete from kv`;
    await sql`delete from api_quota`;
    const one = fake({ ...FULL, "/games": [game({ awayTeamEloStart: before })] });
    full(await cbbDry({ sql, fetch: one.fetch, now: NOW, env }, true));
    const two = fake({ ...FULL, "/games": [over({ startDate: at(9), awayTeamEloStart: after })] });
    const [r] = full(await cbbDry({ sql, fetch: two.fetch, now: NOW + DAY, env }, true)).games.sinceEachRead;
    const { same, further, emptyThenFilled } = r.nowFinished;
    assert.deepEqual({ same, further, emptyThenFilled }, want, name);
    assert.equal(r.nowFinished.games, 1);
    assert.equal(r.stillAhead.games, 0);
  }
});

test("why a window holds no game ahead: nothing handed over, or rows a filter dropped", () => {
  const empty = gamesSeen([], NOW);
  assert.deepEqual([empty.handed, empty.firstStart, empty.ahead], [0, null, 0]);
  const s = gamesSeen([game({ neutralSite: null }), game({ status: "weird word 7", homePoints: 0 }), game({ homePoints: 0, awayPoints: 0 }), over()], NOW);
  assert.deepEqual([s.handed, s.firstStart, s.lastStart, s.startAhead], [4, at(-20), at(9), 3]);
  assert.deepEqual(s.statusWords, { scheduled: 2, "weird word ": 1, final: 1 });
  assert.deepEqual(s.leftOut, { all: 1, floorNotStated: 1 });
  assert.deepEqual([s.ahead, s.aheadWithAScore, s.finished], [1, 2, 1], "a coming game with a 0-0 score is still a coming game");
  assert.deepEqual(s.eloBefore.finished, { both: 1, one: 0, none: 0 });
});

test("the fallback: the rating held now against the last game's end, the next game's start, and the earlier read", () => {
  const list = keptGames([over({ id: 1, startDate: at(-40), homeTeamEloEnd: 1602, awayTeamEloEnd: 1498 }), over({ id: 2, homeTeamEloStart: 1602, awayTeamEloStart: 1498 }), game({ id: 3, homeTeamEloStart: 1605, awayTeamEloStart: 1495.5 })], NOW);
  const r = ratingChecks({ "Mississippi State": 1605, "Georgia Tech": 1495 }, list, { at: at(-30), elo: { "Mississippi State": 1602, "Georgia Tech": 1400 } });
  assert.deepEqual(r.lastGame, { compared: 2, same: 2, withinOne: 0, further: 0 });
  assert.deepEqual(r.nextGame, { compared: 2, same: 1, withinOne: 1, further: 0 });
  assert.deepEqual(r.sinceRead, { since: at(-30), compared: 2, same: 1, withinOne: 0, further: 1 });
  // A game under way at the earlier read leaves its teams out.
  assert.equal(ratingChecks({}, list, { at: at(-19), elo: { "Mississippi State": 1602 } }).sinceRead!.compared, 0);
  assert.deepEqual(agree([]), { compared: 0, same: 0, withinOne: 0, further: 0 });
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
  assert.equal(parseGames([game({ homePoints: 70, status: null })])[0].played, true);
  assert.equal(parseGames([game({ homePoints: 0, awayPoints: 0 })])[0].played, false, "a scheduled game may carry a 0-0 score");
  for (const status of ["final", "in_progress", "cancelled", "postponed"]) assert.equal(parseGames([game({ status })])[0].played, true, status);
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
  assert.deepEqual(r.missed, []);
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

test("names: the 33 the first dry read left over, against each way a source may write the real ones", () => {
  // How the source spells these seven is not known before the second read, so each is tried under every name it may carry.
  const real: Record<string, string[]> = { American: ["American", "American University"], "Appalachian St.": ["Appalachian State", "App State"], "Grambling St.": ["Grambling State", "Grambling"], FDU: ["Fairleigh Dickinson"], Seattle: ["Seattle", "Seattle U", "Seattle University"], "Southern University": ["Southern", "Southern U"], "University at Albany": ["Albany", "UAlbany"] };
  const rest = SCHOOLS.map((s) => s.school).filter((s) => !["American", "Appalachian State", "Grambling State", "Fairleigh Dickinson", "Seattle", "Southern", "Albany"].includes(s));
  const small = ["Aquinas College", "Bowie St.", "Cairn", "College of Biblical Studies", "Columbia College", "Concordia (NE)", "Culver-Stockton", "Emerson", "Evergreen St.", "Florida Tech", "Fort Lauderdale", "Georgian Court", "Johns Hopkins", "Life Pacific", "Lynchburg", "Manhattanville", "Morris College", "Park University-Gilbert", "Regent", "Roberts Wesleyan", "Saint Elizabeth", "Sarah Lawrence", "Southern University at New Orleans", "Spartanburg Methodist", "St. Thomas (FL)", "Truett-McConnell"];
  assert.equal(small.length + Object.keys(real).length, 33);
  for (let i = 0; i < 3; i++) {
    const at = (n: string) => real[n][Math.min(i, real[n].length - 1)];
    const teams = [...rest, ...Object.keys(real).map(at)];
    for (const n of Object.keys(real)) assert.deepEqual([schoolNamed(n, teams), schoolOf(n, teams)], [at(n), at(n)], n);
    for (const n of small) assert.deepEqual([schoolNamed(n, teams), schoolOf(n, teams)], [null, null], n);
  }
});

test("names: a stored chance takes a whole name only; every school is found and no leftover word is taken for a nickname", () => {
  const teams = SCHOOLS.map((s) => s.school);
  for (const t of teams) assert.deepEqual([schoolNamed(t, teams), schoolNamed(t.replace(/\bState\b/, "St."), teams)], [t, t]);
  for (const n of ["Southern Virginia", "Southern Nazarene", "American International", "Seattle Pacific", "Kansas Jayhawks", "Columbia International", "Washington Adventist", ""]) assert.equal(schoolNamed(n, teams), null, n);
  assert.equal(schoolNamed("Duke", ["Duke", "Duke"]), "Duke");
});

test("a Kalshi game is paired by its Eastern day and both whole names, or not at all; the price must be two-sided and fresh", () => {
  const teams = ["Georgia Tech", "Mississippi State", "Duke"];
  const list = keptGames([game({ startDate: at(2) })], NOW);
  const row = (code: string, outcome: string, o: Partial<QuoteRow> = {}): QuoteRow => ({ id: `KXNCAAMBGAME-27JAN06GTMSST-${code}`, event_id: "KXNCAAMBGAME-27JAN06GTMSST", outcome, bid: 0.6, ask: 0.64, seen_at: at(-0.2), ...o });
  const two = (o: Partial<QuoteRow> = {}) => [row("GT", "Georgia Tech", o), row("MSST", "Mississippi St.", o)];
  const { pairs } = pairGames(two(), list, teams);
  assert.deepEqual([pairs.length, pairs[0].home.outcome, pairs[0].away.outcome], [1, "Mississippi St.", "Georgia Tech"], "home is the source's home side");
  const soon = (o: Partial<QuoteRow>) => { const { games, twoSidedQuote, andReadInTheLastHalfHour } = pairsSeen(two(o), list, teams, NOW).startSoon; return [games, twoSidedQuote, andReadInTheLastHalfHour]; };
  assert.deepEqual(soon({}), [1, 1, 1]);
  assert.deepEqual(soon({ seen_at: at(-1) }), [1, 1, 0]);
  assert.deepEqual(soon({ ask: 0.75 }), [1, 0, 0]);
  assert.deepEqual(soon({ bid: null }), [1, 0, 0]);
  assert.equal(pairsSeen(two(), keptGames([game({ startDate: at(0.4) })], NOW), teams, NOW).startSoon.games, 0, "under half an hour to tip-off");
  const why = (rows: QuoteRow[], l = list) => pairGames(rows, l, teams).left.map((x) => x.why);
  assert.deepEqual(why([row("GT", "Georgia Tech")]), ["notTwoSides"]);
  assert.deepEqual(why([row("GT", "Georgia Southern"), row("MSST", "Mississippi St.")]), ["nameNotFound"]);
  assert.deepEqual(why([row("GT", "Duke"), row("MSST", "Mississippi St.")]), ["noSuchGame"]);
  assert.deepEqual(why(two(), keptGames([game({ startDate: at(26) })], NOW)), ["noSuchGame"], "the next day's game is another game");
  // 03:30Z on 7 January is still the evening of the 6th in the east.
  assert.equal(pairGames(two(), keptGames([game({ startDate: "2027-01-07T03:30:00Z" })], NOW), teams).pairs.length, 1);
});
