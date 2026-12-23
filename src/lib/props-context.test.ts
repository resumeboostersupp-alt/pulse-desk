// The props page's context: week-by-week usage and defense against position from the nflverse rows the usage reader
// already streams, the trends, matchup ranks, weather and injury chips, the join to the exchange's rows, and the
// forward record of register entry 2026-12-07-props-usage-matchup-forward (pure rule, writes, freeze and grading).
// No network: fixtures are real rows trimmed from nflverse's 2026 files read on 2026-12-06 (Kansas City and the Rams,
// weeks 1 to 12, only the columns the reader asks for).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readNflverseUsage, snapsUrl, statsUrl, type FetchLike, type StatRow } from "./outside/nflverse-usage.ts";
import { defenceTable, packWeek, unpackWeek, type PlayerUse } from "./outside/nflverse-props.ts";
import { agreeSide, canonTeam, dirOf, matchupFor, matchupWord, modelLabel, nudged, playerContext, playerKey, roughWeather, teammatesOut, teamsOfLabel, weatherChips } from "./props-context.ts";
import { gameFor, rowContext, type BoardGame } from "./props-rows.ts";
import { redZoneByPlayer } from "./props-context.server.ts";
import { agreeUnits, AGREE_FROM, collectPropsAgree, gradePropsAgree, agreeTally } from "./props-agree.server.ts";
import { propsResults } from "./props-results.ts";
import { aliasImports, migratedDb } from "./test-pglite.ts";

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/nflverse-props-${name}.csv`, import.meta.url), "utf8");
const gz = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")));
const github: FetchLike = async (url) => (url === statsUrl(2026) ? gz(fixture("stats")) : url === snapsUrl(2026) ? gz(fixture("snaps")) : new Response("Not Found", { status: 404 }));

async function realUsage() {
  const s = (await readNflverseUsage(2026, { fetch: github }))!;
  assert.ok(s.props, "the reader hands over the props share");
  return s;
}

test("week-by-week usage from the real rows: last six games, shares of the team's totals, snap shares joined by name", async () => {
  const s = await realUsage();
  assert.equal(s.week, 12);
  const kelce = s.props!.players.find((p) => p.name === "Travis Kelce")!;
  assert.deepEqual([kelce.team, kelce.pos, kelce.season.games, kelce.weeks.length], ["KC", "TE", 11, 6]);
  const w = kelce.weeks.map(unpackWeek);
  assert.deepEqual(w.map((x) => x.w), [7, 8, 9, 10, 11, 12], "oldest first, the bye (week 5) skipped");
  // Week 12 against Buffalo: 7 of the team's 28 targets, 79% of the snaps.
  assert.deepEqual([w[5].opp, w[5].tgt, w[5].tShare, w[5].snap], ["BUF", 7, 0.25, 0.79]);
  assert.deepEqual([kelce.season.tgt, kelce.season.teamTgt], [64, 344]);
  const c = playerContext(kelce, null, []);
  assert.deepEqual(c.tShare, { last1: 0.25, last3: 0.167, season: 0.186, dir: "flat" });
  assert.deepEqual(c.snap, { last1: 0.79, last3: 0.607, season: 0.725, dir: "down" }, "a 31% week drags the last three down");
  assert.equal(c.spark.length, 6);
  const mahomes = playerContext(s.props!.players.find((p) => p.name === "Patrick Mahomes")!, null, []);
  assert.equal(mahomes.pos, "QB");
  assert.ok(mahomes.att.season! > 25 && mahomes.att.last1! > 0, "quarterbacks get pass attempts per game");
  // Nothing in the stored share prints badly, and the usage table's own copy is unchanged in shape.
  assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(s.props)));
  assert.equal(packWeek(unpackWeek(kelce.weeks[0])).length, 15);
});

test("defense against position from the real rows: the offense's rows for each week it faced that defense", async () => {
  const s = await realUsage();
  const buf = s.props!.defence.cells.BUF;
  // Only Kansas City and the Rams are in the fixture: Buffalo faced both (the Rams in week 5, Kansas City in week 12), 249 receiving yards to wide receivers and 557 passing yards in all.
  assert.deepEqual([buf.WR!.games, buf.WR!.season.recYds, buf.QB!.season.passYds, buf.WR!.last4.recYds], [2, 124.5, 278.5, 124.5]);
  assert.ok(s.props!.defence.teams >= 15 && s.props!.defence.throughWeek === 12);
});

test("defense table: per game, last four, rank 1 = gave up the most, ratio to the league, zero weeks count", () => {
  const row = (opp: string, week: number, pos: string, rushYards: number, recYards = 0): StatRow => ({ id: `${opp}${week}${pos}`, name: "x", pos, team: "OFF", opp, week, targets: 0, targetShare: null, carries: 0, airYards: 0, receptions: 0, recYards, rushYards, tds: 0, passAtt: 0, passYards: 0, passTds: 0 });
  const rows: StatRow[] = [];
  // AAA gives up 100 rushing yards to backs every week for 6 weeks; BBB 50, then 150 in its last four; CCC 80 but a WR row only in week 1.
  for (let w = 1; w <= 6; w++) rows.push(row("AAA", w, "RB", 100), row("BBB", w, "RB", w <= 2 ? 50 : 150));
  rows.push(row("CCC", 1, "WR", 0, 30), row("CCC", 2, "RB", 80));
  const t = defenceTable(rows, 6);
  assert.deepEqual([t.cells.AAA.RB!.season.rushYds, t.cells.BBB.RB!.season.rushYds, t.cells.BBB.RB!.last4.rushYds], [100, 116.7, 150]);
  assert.deepEqual([t.cells.BBB.RB!.rank.rushYds, t.cells.AAA.RB!.rank.rushYds, t.cells.CCC.RB!.rank.rushYds], [1, 2, 3]);
  // CCC played two weeks; its week without a back's row counts as zero: 80 / 2.
  assert.deepEqual([t.cells.CCC.RB!.games, t.cells.CCC.RB!.season.rushYds], [2, 40]);
  // League average per team-game: (100*6 + 116.7*6 + 40*2) / 14.
  const league = (100 * 6 + 116.7 * 6 + 40 * 2) / 14;
  assert.equal(t.cells.AAA.RB!.ratio.rushYds, Math.round((100 / league) * 100) / 100);
  assert.equal(defenceTable(rows, 0).teams, 0, "nothing after the cut is read");
});

test("trends, matchup words and the frozen forward rule (agree-v1)", () => {
  assert.equal(dirOf(0.25, 0.2, 0.03), "up");
  assert.equal(dirOf(0.215, 0.2, 0.03), "flat", "a small rise is flat");
  assert.equal(dirOf(0.62, 0.6, 0.01), "flat", "3% is under the 10% bar");
  assert.equal(dirOf(0.1, 0.2, 0.03), "down");
  assert.equal(dirOf(null, 0.2, 0.03), null);
  assert.deepEqual([1, 10, 11, 22, 23, 32].map((r) => matchupWord(r, 32)), ["soft", "soft", "average", "average", "tough", "tough"]);
  const base = { stat: "recyds" as const, pos: "WR" as const, games: 8, last3: 0.3, season: 0.22, rank: 4, defGames: 8, teams: 32 };
  assert.equal(agreeSide(base), "up");
  assert.equal(agreeSide({ ...base, rank: 15 }), null, "an average defense does not agree");
  assert.equal(agreeSide({ ...base, rank: 28 }), null, "share up but a tough defense: they disagree");
  assert.equal(agreeSide({ ...base, last3: 0.15, rank: 28 }), "down");
  assert.equal(agreeSide({ ...base, pos: "QB" }), null);
  assert.equal(agreeSide({ ...base, games: 3 }), null);
  assert.equal(agreeSide({ ...base, defGames: 3 }), null);
  assert.equal(agreeSide({ ...base, teams: 20 }), null);
  assert.ok(Math.abs(nudged(0.5, "up") - 0.5374) < 1e-3 && Math.abs(nudged(0.5, "down") - 0.4626) < 1e-3);
});

test("weather, injury and naming helpers", () => {
  assert.deepEqual(weatherChips("dome", null), ["Indoors"]);
  assert.deepEqual(weatherChips("closed", { tempF: 70, windMph: 0, gustMph: null, precipChance: 0, precipIn: 0, hour: "" }), ["Indoors"]);
  assert.deepEqual(weatherChips("outdoors", { tempF: 31.6, windMph: 18.2, gustMph: 29, precipChance: 60, precipIn: 0.1, hour: "" }), ["Wind 18 mph (gusts 29)", "Snow/rain 60%", "32°F"]);
  assert.deepEqual(weatherChips("open", { tempF: null, windMph: null, gustMph: null, precipChance: null, precipIn: null, hour: "" }), ["Wind – mph", "Rain –", "–°F"]);
  assert.deepEqual(weatherChips("outdoors", null), ["Weather –"]);
  assert.equal(roughWeather({ tempF: 50, windMph: 15, gustMph: null, precipChance: 0, precipIn: 0, hour: "" }), true);
  assert.equal(roughWeather(null), false);
  const out = [
    { name: "Rashee Rice", team: "KC", pos: "WR", status: "Out", injury: "Knee" },
    { name: "Travis Kelce", team: "KC", pos: "TE", status: "Doubtful", injury: "Ankle" },
    { name: "Joe Thuney", team: "KC", pos: "G", status: "Out", injury: "" },
    { name: "Puka Nacua", team: "LA", pos: "WR", status: "Out", injury: "" },
  ];
  assert.deepEqual(teammatesOut(out, "KC", "Travis Kelce"), ["Rashee Rice (WR, out)"]);
  assert.deepEqual([canonTeam("LAR"), canonTeam("wsh"), canonTeam("KC")], ["LA", "WAS", "KC"]);
  assert.deepEqual(teamsOfLabel("KC at LAR"), { away: "KC", home: "LA" });
  assert.equal(teamsOfLabel("Chiefs v Rams"), null);
  assert.equal(playerKey("Marvin Mims Jr."), playerKey("marvin mims"));
  const z = redZoneByPlayer([{ week: 2, lines: [{ name: "Kyren Williams", team: "LAR", rz: 3 }] }, { week: 1, lines: [{ name: "Kyren Williams", team: "LAR", rz: 5 }, { name: "No Rz", team: "LAR" }] }], 2);
  assert.deepEqual(z.get("LA|kyren williams")?.weeks, [{ w: 1, rz: 5 }, { w: 2, rz: 3 }]);
  assert.equal(z.size, 1);
});

test("the site's projection is labelled by its verdict, never as a pick", () => {
  const live = modelLabel(propsResults.headToHead, "running");
  assert.equal(live.short, "Did not beat the market", "the season-history model scored worse than the crowd head to head");
  assert.match(live.long, /never as a pick/);
  assert.equal(modelLabel({ crowd: 0.15, ours: 0.14 }, "running").short, "Untested");
  assert.equal(modelLabel({ crowd: null, ours: null }, "running").short, "Untested");
});

const player = (name: string, team: string, pos: PlayerUse["pos"], shares: number[], seasonShare: number): PlayerUse => ({
  id: name,
  name,
  team,
  pos,
  weeks: shares.map((s, i) => packWeek({ w: i + 1, opp: "XXX", snap: 0.8, tgt: Math.round(s * 30), tShare: s, car: 0, cShare: 0, air: 0, aShare: 0, rec: 0, recYds: 0, rushYds: 0, td: 0, att: 0, passYds: 0 })),
  season: { games: 8, snap: 0.8, tgt: seasonShare * 240, car: 0, air: 0, teamTgt: 240, teamCar: 200, teamAir: 0, rec: 0, recYds: 0, rushYds: 0, td: 0, att: 0, passYds: 0 },
});

function usageFixture() {
  const players = [player("Rising Receiver", "KC", "WR", [0.15, 0.15, 0.15, 0.3, 0.3, 0.3], 0.2), player("Flat Receiver", "LA", "WR", [0.2, 0.2, 0.2, 0.2, 0.2, 0.2], 0.2)];
  const rows: StatRow[] = [];
  // 32 defenses, eight weeks each; LA gives up the most receiving yards to wide receivers, KC the least.
  const teams = ["LA", ...Array.from({ length: 30 }, (_, i) => `T${String(i).padStart(2, "0")}`), "KC"];
  teams.forEach((t, i) => {
    for (let w = 1; w <= 8; w++) rows.push({ id: `${t}${w}`, name: "x", pos: "WR", team: "OFF", opp: t, week: w, targets: 0, targetShare: null, carries: 0, airYards: 0, receptions: 20 - i * 0.5, recYards: 300 - i * 5, rushYards: 0, tds: 0, passAtt: 0, passYards: 0, passTds: 0 });
  });
  return { players, defence: defenceTable(rows, 8) };
}

const kickoff = "2026-12-13T18:00:00.000Z";
const boardGame = (when = kickoff): BoardGame => ({
  key: "2026-12-13|KCLAR",
  day: "2026-12-13",
  label: "KC at LAR",
  when,
  rows: [
    { player: "Rising Receiver", team: "KC", stat: "recyds", threshold: 60, crowd: 0.48, ours: 0.55, games: 8, average: 61, ticker: "KXNFLRECYDS-26DEC13KCLAR-RR60", closes: null },
    { player: "Flat Receiver", team: "LAR", stat: "rec", threshold: 5, crowd: 0.52, ours: 0.5, games: 8, average: 5, ticker: "KXNFLREC-26DEC13KCLAR-FR5", closes: null },
    { player: "Nobody Known", team: "", stat: "rush", threshold: 40, crowd: 0.5, ours: null, games: 0, average: null, ticker: "KXNFLRSHYDS-26DEC13KCLAR-NK40", closes: null },
  ],
});

test("each exchange row joins to its player, opponent, matchup, game and stored sportsbook line", () => {
  const u = usageFixture();
  const view = {
    players: u.players.map((p) => playerContext(p, null, [{ name: "Rising Receiver", team: "KC", pos: "WR", status: "Questionable", injury: "Hamstring" }])),
    defence: u.defence.cells,
    defenceTeams: u.defence.teams,
    games: [{ id: "g", away: "KC", home: "LA", kickoff: Date.parse(kickoff), stadium: "SoFi Stadium", roof: "dome", weather: null, out: [{ name: "Other Wideout", team: "KC", pos: "WR", status: "Out", injury: "" }], questionable: [], qb: {} }],
    book: [{ player: "Rising Receiver", key: "rising receiver", stat: "recyds", threshold: 60, line: 59.5, book: 0.51, over: "-115", under: "-105", at: null }],
  };
  const g = boardGame();
  const rising = rowContext(g.rows[0], g, view);
  assert.deepEqual([rising.team, rising.opp, rising.matchup?.rank, rising.side, rising.book?.book, rising.player?.status], ["KC", "LA", 1, "up", 0.51, "Questionable"]);
  assert.deepEqual(rising.weather, ["Indoors"]);
  assert.deepEqual(rising.outMates, ["Other Wideout (WR, out)"]);
  const flat = rowContext(g.rows[1], g, view);
  assert.deepEqual([flat.team, flat.opp, flat.matchup?.rank, flat.side, flat.book], ["LA", "KC", 32, null, null]);
  const unknown = rowContext(g.rows[2], g, view);
  assert.deepEqual([unknown.player, unknown.matchup, unknown.side], [null, null, null]);
  assert.equal(gameFor("LAR at KC", view.games)?.id, "g", "either way round");
  assert.equal(rowContext(g.rows[0], g, null).side, null, "no context: nothing is joined");
  assert.equal(matchupFor(u.defence.cells, "NOPE", "WR", "recYds", 32), null);
});

test("the forward record: units only for week 14 on, 1 to 26 hours out; frozen an hour before kickoff; graded on settlement", async () => {
  aliasImports();
  const u = usageFixture();
  const now = Date.parse(kickoff) - 20 * 3600_000;
  const units = agreeUnits([boardGame()], u, 8, now);
  assert.equal(units.length, 3, "every row is kept, agreeing or not");
  assert.deepEqual(units.map((x) => x.detail.side), ["up", null, null]);
  assert.equal(units[0].subject, "2026-12-13|KCLAR|recyds|rising receiver");
  assert.equal(units[0].dueAt, "2026-12-14T00:00:00.000Z");
  assert.equal(agreeUnits([boardGame()], u, 8, Date.parse(kickoff) - 30 * 3600_000).length, 0, "more than 26 hours out");
  assert.equal(agreeUnits([boardGame()], u, 8, Date.parse(kickoff) - 30 * 60_000).length, 0, "less than an hour out");
  const early = new Date(AGREE_FROM - 3600_000).toISOString();
  assert.equal(agreeUnits([boardGame(early)], u, 8, AGREE_FROM - 10 * 3600_000).length, 0, "week 13 games are never written");

  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values ('nflverse-props', ${JSON.stringify({ at: now, season: 2026, week: 8, snapWeek: 8, props: u })}::jsonb, now())`;
  const board = async () => ({ games: [boardGame()] });
  assert.match(await collectPropsAgree(sql, now, { board, force: true }), /wrote 3 of 3 units [(]1 where/);
  assert.match(await collectPropsAgree(sql, now, { board }), /wrote 3 of 3/, "the first turn of the hour runs");
  assert.match(await collectPropsAgree(sql, now, { board }), /waits its turn/, "at most once an hour");
  const moved = async () => ({ games: [{ ...boardGame(), rows: boardGame().rows.map((r) => ({ ...r, crowd: r.crowd + 0.02 })) }] });
  await collectPropsAgree(sql, now + 3600_000, { board: moved, force: true });
  const [row] = await sql<{ quoted: number }>`select quoted from estimates where kind = 'props-agree' and subject like '%rising receiver'`;
  assert.equal(row.quoted, 0.5, "re-read before the freeze: the newest price is kept");
  // Inside the last hour nothing is written at all; and a row whose kickoff is within the hour of a read is frozen.
  const frozenAt = Date.parse(kickoff) - 3600_000;
  assert.match(await collectPropsAgree(sql, frozenAt + 60_000, { board, force: true }), /nothing due/);
  await sql`update estimates set detail = jsonb_set(detail, '{kickoff}', to_jsonb(${new Date(now + 3600_000 + 1800_000).toISOString()}::text)) where kind = 'props-agree'`;
  assert.match(await collectPropsAgree(sql, now + 3600_000, { board, force: true }), /wrote 0 of 3/);
  const [still] = await sql<{ quoted: number }>`select quoted from estimates where kind = 'props-agree' and subject like '%rising receiver'`;
  assert.equal(still.quoted, 0.5);
  assert.equal(await collectPropsAgree(sql, now, { board: async () => ({ games: [] }), force: true }), "props agree nothing due (no game on the board 1 to 26 hours away)");

  // Grading: nothing before kickoff plus six hours; then the exchange's settlement, a waiting one, and a stale one.
  const after = Date.parse(kickoff) + 7 * 3600_000;
  assert.match(await gradePropsAgree(sql, { now, kalshi: async () => ({}) }), /nothing due/);
  const results: Record<string, unknown> = { "KXNFLRECYDS-26DEC13KCLAR-RR60": { market: { result: "yes", status: "settled" } }, "KXNFLREC-26DEC13KCLAR-FR5": { market: { result: "", status: "closed" } }, "KXNFLRSHYDS-26DEC13KCLAR-NK40": { market: { result: "no" } } };
  const asked: string[] = [];
  // audit13: the due tickers are asked in one list (GET /markets?tickers=...).
  const listed = (path: string) => decodeURIComponent(new URL(`https://x${path}`).searchParams.get("tickers") ?? "").split(",").filter(Boolean);
  const kalshi = async (path: string) => {
    asked.push(path);
    return { markets: listed(path).filter((t) => results[t]).map((t) => ({ ticker: t, ...(results[t] as { market: object }).market })) };
  };
  assert.equal(await gradePropsAgree(sql, { now: after, kalshi }), "props agree graded 2");
  assert.equal(asked.length, 1, "three tickers, one request");
  assert.equal(await gradePropsAgree(sql, { now: after + 15 * 86400_000, kalshi: async (path: string) => ({ markets: listed(path).map((ticker) => ({ ticker, result: "" })) }) }), "props agree graded 1", "unsettled after 14 days is closed");
  const tally = await agreeTally(sql);
  assert.deepEqual([tally.units, tally.agree, tally.up, tally.down, tally.graded, tally.gradedAgree], [3, 1, 1, 0, 3, 1]);
  const [hit] = await sql<{ hit: boolean }>`select hit from estimates where kind = 'props-agree' and subject like '%rising receiver'`;
  assert.equal(hit.hit, true);
});

test("the usage loader stores the props share under its own key and the usage table's copy without it", async () => {
  aliasImports();
  const { loadNflverseUsage, readPropsUsage } = await import("./nflverse-usage.server.ts");
  const sql = await migratedDb();
  const now = Date.parse("2026-12-06T15:00:00Z");
  const v = await loadNflverseUsage(now, { sql, fetch: github });
  assert.equal(v.summary?.week, 12);
  assert.equal((v.summary as { props?: unknown }).props, undefined, "the usage table's copy stays small");
  const p = await readPropsUsage(sql);
  assert.deepEqual([p.week, p.readAt, p.usage?.defence.throughWeek], [12, "2026-12-06T15:00:00.000Z", 12]);
  assert.ok(p.usage!.players.some((x) => x.name === "Travis Kelce"));
  // Inside the 12 hours a refresh asks again (the props share was never stored); without it nothing is asked.
  let asked = 0;
  const counting: FetchLike = async (url, init) => {
    asked += 1;
    return github(url, init);
  };
  await loadNflverseUsage(now + 3600_000, { sql, fetch: counting });
  assert.equal(asked, 0);
  await loadNflverseUsage(now + 3600_000, { sql, fetch: counting, refresh: true });
  assert.ok(asked > 0);
});
