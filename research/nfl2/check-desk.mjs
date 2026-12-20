// nfl2 accuracy audit (2026-12-20): the NFL desk's own pure code run on saved nflverse files, checked against a direct
// count from the same files and against the second stored source, the ESPN-built season file of 2026-12-01 (weeks
// 1-12). No request: pass the folder holding games.csv.gz, stats_player_week_<y>.csv.gz, injuries_<y>.csv.gz and the
// old file's JSON.
//   node --experimental-strip-types research/nfl2/check-desk.mjs <dir> <old-season.json>
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const [dir, oldPath] = process.argv.slice(2);
const at = (p) => new URL(`../../src/lib/${p}`, import.meta.url).href;
const { parseCsv } = await import(at("outside/nflverse-usage.ts"));
const { gamesFromRows } = await import(at("nfl-game-model.ts"));
const { buildCore } = await import(at("nfl-data.ts"));
const { standings } = await import(at("nfl-standings.ts"));
const { nflGameResults } = await import(at("nfl-game-results.ts"));
const gz = (f) => gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8");
const games = gamesFromRows(parseCsv(gz("games.csv.gz")));
const now = Date.parse("2026-12-20T15:00:00Z");
const core = buildCore({ games, stats: [], injuries: [], depth: null, fit: nflGameResults.fit, now });
const out = { season: core.season, week: core.week };
// 1. Standings: the desk's W-L-T against a direct count of final scores.
const rows = standings(core.teams);
const direct = new Map();
for (const g of games.filter((g) => g.season === core.season && g.homeScore != null && g.awayScore != null && g.type === "REG")) {
  for (const [t, us, them] of [[g.home, g.homeScore, g.awayScore], [g.away, g.awayScore, g.homeScore]]) {
    const r = direct.get(t) ?? { w: 0, l: 0, t: 0 };
    if (us > them) r.w++; else if (us < them) r.l++; else r.t++;
    direct.set(t, r);
  }
}
out.standingsTeams = rows.length;
out.standingsWrong = rows.filter((r) => { const d = direct.get(r.team); return !d || d.w !== r.overall.w || d.l !== r.overall.l || d.t !== r.overall.t; }).map((r) => r.team);
// 2. Scores, weeks and kickoff dates against the ESPN-built file (its date is the UTC day of kickoff).
const old = JSON.parse(readFileSync(oldPath, "utf8"));
const espnOf = new Map(parseCsv(gz("games.csv.gz")).slice(1).map((r) => [r[0], r[20]]));
const byEspn = new Map(old.games.map((g) => [g.id, g]));
const toSeason = { LA: "LAR", WAS: "WSH" };
let compared = 0;
const wrong = { score: [], week: [], team: [], kickoffDay: [] };
// The desk reads its games, scores and kickoffs through gamesFromRows (core.matchups holds only the current week).
for (const m of games.filter((g) => g.season === core.season && g.homeScore != null)) {
  const o = byEspn.get(espnOf.get(m.id));
  if (!o) continue;
  compared++;
  if (o.homePts !== m.homeScore || o.awayPts !== m.awayScore) wrong.score.push(m.id);
  if (o.week !== m.week) wrong.week.push(m.id);
  if ((toSeason[m.home] ?? m.home) !== o.home || (toSeason[m.away] ?? m.away) !== o.away) wrong.team.push(m.id);
  if (m.kickoff != null && new Date(m.kickoff).toISOString().slice(0, 10) !== o.date) wrong.kickoffDay.push(`${m.id} desk ${new Date(m.kickoff).toISOString()} espn ${o.date}`);
}
out.comparedWithEspn = compared;
out.wrong = Object.fromEntries(Object.entries(wrong).map(([k, v]) => [k, { n: v.length, ex: v.slice(0, 5) }]));
// 3. Kickoff instants: every played game's kickoff is 09:30-20:30 US Eastern (as written) on its gameday.
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const offDay = games.filter((g) => g.season === core.season && Number.isFinite(g.kickoff)).filter((m) => m.kickoff != null && fmt.format(new Date(m.kickoff)).slice(0, 10) !== m.day).map((m) => m.id);
out.kickoffOffItsEasternDay = offDay.length;
console.log(JSON.stringify(out, null, 1));
