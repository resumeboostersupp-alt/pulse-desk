// algo28: one name for one game, a game put off, and the starts of whole lists. Every date is made up. No network.
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { addStart, bookFacts, emptyBook, gameKeys, leagueOfSeries, sameGame, standing, startBounds, type StartFact } from "../game-start.ts";
import { codesOf, listFacts, namesFor, realStart, type GameList } from "./lists.ts";

aliasImports();
const { keepStarts, seasonFacts, startBook, startsFor, writeStarts } = await import("../game-start.server.ts");
const { keepHeldStarts, keptLists } = await import("./lists.server.ts");

const T = (s: string) => new Date(s).toISOString();

test("a series is its league with a known ending taken off; women's, second-division and e-sports leagues stay apart", () => {
  const same: Record<string, string> = {
    KXNFLTD: "NFL", KXNFLTDPROT: "NFL", KXNFLESCALATORRECYDS: "NFL", KXNBAPRA: "NBA", KXNBA3DPROT: "NBA", KXNBAWINMARGIN: "NBA", KXNHL1PTOTAL: "NHL", KXNHLF10G: "NHL", KXNCAAFTEAMRSHYDS: "NCAAF", KXNCAAMBRACE: "NCAAMB",
    KXEPLCORNERS: "EPL", KXUCLSCORE: "UCL", KXSAUDIPLGAME: "SAUDIPL", KXSAUDIPL1HSPREAD: "SAUDIPL", KXITFMATCH: "ITF", KXITFSETWINNER: "ITF", KXCS2TOTALMAPS: "CS2", KXCS2GAME: "CS2", KXUFCMOV: "UFC", KXUFCFIGHT: "UFC",
    KXLALIGA2H: "LALIGA", KXLALIGA2HTOTAL: "LALIGA",
  };
  for (const [series, league] of Object.entries(same)) assert.equal(leagueOfSeries(series), league, series);
  const apart: Record<string, string> = { KXUCLWGAME: "UCLW", KXBUNDESLIGAWGAME: "BUNDESLIGAW", KXSERIEAWTOTAL: "SERIEAW", KXLALIGA2GAME: "LALIGA2", KXLALIGA2BTTS: "LALIGA2", KXBUNDESLIGA2TOTAL: "BUNDESLIGA2", KXITFWMATCH: "ITFW", KXNCAAFDIIGAME: "NCAAFDII", KXNBA2KGAME: "NBA2K", KXNCAAWBTOTAL: "NCAAWB", KXWNBAPTS: "WNBA" };
  for (const [series, league] of Object.entries(apart)) assert.equal(leagueOfSeries(series), league, series);
  assert.equal(leagueOfSeries("KXFOOTD"), "FOOTD", "a short ending is read only after a big American league");
  assert.equal(sameGame("KXNFLTD|26DEC13BUFGB"), "NFL|26DEC13BUFGB", "a key kept before this round");
  assert.equal(sameGame("polymarket|501"), "polymarket|501");
});

test("a game put off: a later statement replaces an earlier one only if it was made before the earlier start", () => {
  const a = { source: "rules", saidOf: "NFL|26DEC13BUFGB", startsAt: T("2026-12-13T18:00:00Z"), at: T("2026-12-10T00:00:00Z") };
  const b = { ...a, startsAt: T("2026-12-13T21:25:00Z"), at: T("2026-12-12T00:00:00Z") };
  assert.deepEqual(standing([a, b]), [b.startsAt]);
  assert.deepEqual(standing([b, a]), [b.startsAt], "the order of reading does not matter");
  assert.deepEqual(standing([a, { ...b, at: T("2026-12-13T18:00:00Z") }]), [a.startsAt, b.startsAt], "said when the first start had come: both stand");
  assert.deepEqual(standing([a, { ...b, source: "the-odds-api" }]), [a.startsAt, b.startsAt], "nothing is replaced between sources");
  assert.deepEqual(standing([a, { ...b, saidOf: "NFL|26DEC132125BUFGB" }]), [a.startsAt, b.startsAt], "two games on one day stay two");
  assert.deepEqual(standing([a, { ...b, saidOf: null }]), [a.startsAt, b.startsAt]);
  assert.deepEqual(standing([a, { ...b, at: null }]), [a.startsAt, b.startsAt]);
  // Said again after the change: the newest word stands.
  assert.deepEqual(standing([a, b, { ...a, at: T("2026-12-12T12:00:00Z") }]), [a.startsAt]);
  const book = emptyBook();
  for (const x of [a, b]) addStart(book, "NFL|26DEC13BUFGB", x.startsAt, x);
  assert.equal(new Date(startBounds(bookFacts(book, "kalshi", "KXNFLTD-26DEC13BUFGB-JALLEN")).lo).toISOString(), b.startsAt);
  // Put off to another day than the ticker's: not known, as before.
  addStart(book, "NFL|26DEC13NYGSEA", "2026-12-14T21:00:00Z", { source: "rules", saidOf: "NFL|26DEC13NYGSEA", at: b.at });
  assert.equal(startBounds(bookFacts(book, "kalshi", "KXNFLGAME-26DEC13NYGSEA-SEA")).known, "clash");
});

const side = (series: string, teams: string, code: string, outcome: string) => ({ id: `${series}-${teams}-${code}`, outcome });
const CBB = [
  side("KXNCAAMBGAME", "26DEC30RIDCONN", "RID", "Rider"), side("KXNCAAMBGAME", "26DEC30RIDCONN", "CONN", "Connecticut"),
  side("KXNCAAMBGAME", "26DEC30KANKSU", "KAN", "Kansas"), side("KXNCAAMBGAME", "26DEC30KANKSU", "KSU", "Kansas St."),
];
const list = (o: Partial<GameList>): GameList => ({ source: "s", league: "NCAAMB", names: "school", at: T("2026-12-29T12:00:00Z"), games: [], ...o });

test("a list gives a start only where both teams are one team each and meet once that day", () => {
  const codes = codesOf(CBB);
  const start = "2026-12-31T00:00:00Z"; // 7 PM on 30 December in New York
  const facts = (games: GameList["games"], o: Partial<GameList> = {}) => listFacts(list({ games, ...o }), codes).map((f) => f.game).sort();
  const both = ["NCAAMB|26DEC30CONNRID", "NCAAMB|26DEC30RIDCONN"];
  assert.deepEqual(facts([{ start, a: "UConn", b: "Rider" }]), both);
  assert.deepEqual(facts([{ start, a: "UConn Huskies", b: "Rider Broncs" }], { names: "school and nickname" }), both);
  assert.deepEqual(facts([{ start, a: "Kansas State Wildcats", b: "Rider Broncs" }], { names: "school and nickname" }), ["NCAAMB|26DEC30KSURID", "NCAAMB|26DEC30RIDKSU"], "Kansas State is not Kansas");
  assert.deepEqual(facts([{ start, a: "UConn", b: "Duke" }]), [], "a team the exchange has not named");
  assert.deepEqual(facts([{ start, a: "UConn", b: "Rider" }, { start: "2026-12-30T17:00:00Z", a: "Rider", b: "UConn" }]), [], "twice on one day");
  assert.deepEqual(facts([{ start, a: "UConn", b: "Rider" }, { start: "2026-12-30T17:00:00Z", a: "Rider", b: "UConn", notSet: true }]), [], "twice on one day, one without a time");
  assert.deepEqual(facts([{ start, a: "UConn", b: "Rider", notSet: true }]), []);
  assert.deepEqual(facts([{ start, a: "UConn", b: "Rider" }], { league: "NCAAWB" }), [], "a men's list says nothing of the women's game");
  assert.equal(realStart({ start: "2026-12-30T05:00:00Z", a: "", b: "" }), null, "midnight in New York is no time");
  assert.equal(realStart({ start: "2027-07-04T04:00:00Z", a: "", b: "" }), null, "in summer too");
});

test("letters that split in two ways give nothing, and a code with two names is nobody's", () => {
  const rows = [side("KXNCAAMBGAME", "26DEC30ABCD", "AB", "Alpha"), side("KXNCAAMBGAME", "26DEC30ABCD", "CD", "Beta"), side("KXNCAAMBGAME", "26DEC30ABCDE", "ABC", "Gamma"), side("KXNCAAMBGAME", "26DEC30DXYZ", "D", "Delta")];
  const start = "2026-12-31T00:00:00Z";
  assert.deepEqual(listFacts(list({ games: [{ start, a: "Alpha", b: "Beta" }] }), codesOf(rows)).map((f) => f.game), ["NCAAMB|26DEC30CDAB"], "ABCD is also Gamma against Delta");
  assert.equal(codesOf([...rows, side("KXNCAAMBGAME", "26DEC30ABEF", "AB", "Another")]).get("NCAAMB")!.has("AB"), false);
  assert.equal(codesOf([side("KXEPLGAME", "26DEC30ARSCHE", "TIE", "Tie"), side("KXEPLSPREAD", "26DEC30ARSCHE", "ARS", "Arsenal")]).size, 0, "only the winner question's sides");
});

test("NBA names with one city, and soccer clubs, one to one", () => {
  const nba = namesFor("nba", ["Los Angeles Lakers", "LA Clippers", "Boston Celtics"], ["Los Angeles L", "Los Angeles C", "Boston"]);
  assert.deepEqual([...nba].sort(), [["Boston Celtics", "Boston"], ["LA Clippers", "Los Angeles C"], ["Los Angeles Lakers", "Los Angeles L"]]);
  const fd = namesFor("football-data", ["Man United", "Man City", "Nott'm Forest"], ["Manchester United", "Manchester City", "Nottingham Forest"]);
  assert.deepEqual([fd.get("Man United"), fd.get("Man City"), fd.get("Nott'm Forest")], ["Manchester United", "Manchester City", "Nottingham Forest"]);
  const club = namesFor("club", ["Inter Milan", "AC Milan"], ["Inter", "AC Milan"]);
  assert.equal(club.get("AC Milan"), "AC Milan");
});

test("the kept college lists: an old basketball copy is not read, a time not set is carried as such", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  const game = { start: Date.parse("2026-12-31T00:00:00Z"), tbd: true, home: { team: "Connecticut" }, away: { team: "Rider" } };
  const got = keptLists([
    { key: "bp15-cbb-dry:2026-12-29", value: JSON.stringify({ at: "2026-12-29T12:00:00Z", list: [game] }) },
    { key: "bp15-cbb-dry:2026-12-01", value: { at: "2026-12-01T12:00:00Z", list: [game] } },
    { key: "feed:s4-cfbd-ref", value: { at: now, data: { fetchedAt: now, rows: [{ start: "2026-12-31T20:00:00Z", home: "Texas", away: "Ohio State" }] } } },
    { key: "feed:s4-cfbd-ref", value: "{" },
  ], now);
  assert.deepEqual(got.map((l) => [l.league, l.games.length, l.games[0].notSet ?? false]), [["NCAAMB", 1, true], ["NCAAF", 1, false]]);
});

const NFL = "NFL|26DEC13BUFGB";
const said = (startsAt: string, o: Partial<StartFact> = {}): StartFact => ({ game: NFL, source: "rules", startsAt: T(startsAt), saidOf: NFL, ...o });

test("kept starts carry who spoke and when; a start said again after another is moved on, and nothing is removed", async () => {
  const sql = await migratedDb();
  const early = said("2026-12-13T18:00:00Z", { first: "2026-12-08T00:00:00Z", last: "2026-12-09T00:00:00Z" });
  const late = said("2026-12-13T21:25:00Z", { first: "2026-12-10T00:00:00Z", last: "2026-12-11T00:00:00Z" });
  assert.equal(await writeStarts(sql, [early]), 1);
  assert.equal(await writeStarts(sql, [early, late]), 1);
  const known = async () => new Date(startBounds(bookFacts(await startsFor(sql, "kalshi", ["KXNFLTD-26DEC13BUFGB-JALLEN"]), "kalshi", "KXNFLTD-26DEC13BUFGB-JALLEN")).lo).toISOString();
  assert.equal(await known(), late.startsAt);
  await writeStarts(sql, [{ ...early, last: "2026-12-12T00:00:00Z" }]);
  assert.equal(await known(), early.startsAt, "put back");
  assert.equal(((await sql.query(`select 1 from game_start_facts`)) as unknown[]).length, 2);
});

test("rows kept before this round, under a whole series and with no speaker, still count; before the migration it all still works", async () => {
  const sql = (await migratedDb()) as Sql;
  await sql.query(`insert into game_start_facts (game, source, starts_at) values ('KXNFLTD|26DEC16BUFGB', 'rules', '2026-12-16T21:25:00Z')`);
  for (const id of ["KXNFLTD-26DEC16BUFGB-JALLEN"]) assert.equal(startBounds(bookFacts(await startsFor(sql, "kalshi", [id]), "kalshi", id)).known, "time");
  assert.equal(startBounds(bookFacts(await startBook(sql), "kalshi", "KXNFLSPREAD-26DEC16BUFGB-BUF3")).known, "time");
  await sql.query(`alter table game_start_facts drop column said_of, drop column said_at`);
  await sql.query(`drop table game_time_says`);
  assert.ok((await keepStarts(sql)) > 0, "the season file's kick-offs");
  assert.equal(await keepStarts(sql), 0);
  assert.equal(startBounds(bookFacts(await startsFor(sql, "kalshi", ["KXNFLTD-26DEC16BUFGB-JALLEN"]), "kalshi", "KXNFLTD-26DEC16BUFGB-JALLEN")).known, "time");
});

test("the season file speaks as of the day it was built, under every code the exchange uses", () => {
  const f = seasonFacts({ builtAt: "2026-12-20T20:45:54Z", games: [{ kickoff: "2026-12-13T18:00:00Z", home: "WSH", away: "HOU" }, { kickoff: null, home: "BUF", away: "GB" }] });
  assert.ok(f.some((x) => x.game === "NFL|26DEC13HOUWAS") && f.some((x) => x.game === "NFL|26DEC13HOUWSH"), JSON.stringify(f.map((x) => x.game)));
  assert.ok(f.every((x) => x.first === T("2026-12-20T20:45:54Z") && !x.last));
});

test("a held list settles a game the site was never asked about, from the exchange's own names, with no request", async () => {
  const sql = await migratedDb();
  for (const s of [side("KXNBAGAME", "26DEC30LALBOS", "LAL", "Los Angeles L"), side("KXNBAGAME", "26DEC30LALBOS", "BOS", "Boston")])
    await sql.query(`insert into bets (venue, id, event_id, event, outcome) values ('kalshi', $1, 'e', 'x', $2)`, [s.id, s.outcome]);
  const held: GameList[] = [{ source: "the-odds-api", league: "NBA", names: "nba", at: T("2026-12-30T12:00:00Z"), games: [{ start: "2026-12-31T00:30:00Z", a: "Boston Celtics", b: "Los Angeles Lakers" }] }];
  assert.equal(await keepHeldStarts(sql, held), 2, "the pair in either order");
  const id = "KXNBAPTS-26DEC30LALBOS-LALLDONCIC77-30";
  assert.equal(new Date(startBounds(bookFacts(await startsFor(sql, "kalshi", [id]), "kalshi", id)).lo).toISOString(), T("2026-12-31T00:30:00Z"));
  assert.equal(await keepHeldStarts(sql, held), 0);
  assert.equal(gameKeys("kalshi", id)?.own, "NBA|26DEC30LALBOS");
});
