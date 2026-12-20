// nfl2-qb (register 2026-12-20-nfl2-qb-starter-from-play-by-play): the effect of the corrected quarterback input on the
// two NFL forward records (frozen game model, market-anchored chance), described only. For each forward week (14 on),
// the desk's own pure code (buildCore, anchoredFor) is run as it would have run before that week's first kickoff: the
// week's and later scores hidden, the games file's named starters for the week itself, and earlier finished games'
// quarterbacks either from the games file (the recorded reading) or from play-by-play (the corrected reading). The
// market is the games file's closing moneyline, not the price stored in each recorded row, so this is a
// reconstruction, not the recorded rows. Weather is left out (no stored forecast offline). No request.
//   node --experimental-strip-types research/nfl2/qb-effect.mjs <dir with games.csv.gz, stats_team_week_<y>.csv.gz>
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const at = (p) => new URL(`../../src/lib/${p}`, import.meta.url).href;
const { parseCsv } = await import(at("outside/nflverse-usage.ts"));
const { gamesFromRows, teamGamesFromRows } = await import(at("nfl-game-model.ts"));
const { buildCore, startersOf } = await import(at("nfl-data.ts"));
const { anchoredFor } = await import(at("nfl-anchored.ts"));
const { nflGameResults } = await import(at("nfl-game-results.ts"));
const { nflSeason } = await import(at("nfl-season.ts"));
const dir = process.argv[2];
const gz = (f) => gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8");
const all = gamesFromRows(parseCsv(gz("games.csv.gz")));
const stats = [2025, 2026].flatMap((y) => teamGamesFromRows(parseCsv(gz(`stats_team_week_${y}.csv.gz`))));
const truth = new Map(all.filter((g) => g.season === 2026).map((g) => [g.id, g]));
const starters = startersOf(nflSeason);
const ll = (p, y) => -(y ? Math.log(p) : Math.log(1 - p));
const lastWeek = Math.max(...[...truth.values()].filter((g) => g.homeScore != null).map((g) => g.week));
const sum = { old: { m: 0, a: 0 }, fix: { m: 0, a: 0 }, n: 0 };
const lines = [];
for (let week = 14; week <= lastWeek; week++) {
  const hidden = all.map((g) => (g.season === 2026 && g.week >= week ? { ...g, homeScore: null, awayScore: null } : g));
  const first = Math.min(...hidden.filter((g) => g.season === 2026 && g.week === week).map((g) => g.kickoff));
  const run = (st) => buildCore({ games: hidden, stats, injuries: [], depth: null, fit: nflGameResults.fit, now: first - 3600_000, starters: st });
  const old = run(new Map());
  const fix = run(starters);
  for (const m of old.matchups) {
    const f = fix.matchups.find((x) => x.id === m.id);
    const g = truth.get(m.id);
    if (!f || !g || g.homeScore == null || g.homeScore === g.awayScore) continue;
    const y = g.homeScore > g.awayScore ? 1 : 0;
    const ao = anchoredFor(m, null).home;
    const af = anchoredFor(f, null).home;
    const diff = m.home.qbChange !== f.home.qbChange || m.away.qbChange !== f.away.qbChange;
    if (m.model && f.model && ao != null && af != null) {
      sum.n++;
      sum.old.m += ll(m.model.home, y); sum.fix.m += ll(f.model.home, y);
      sum.old.a += ll(ao, y); sum.fix.a += ll(af, y);
    }
    if (diff) lines.push(`${m.id}: qbChange home ${m.home.qbChange}->${f.home.qbChange}, away ${m.away.qbChange}->${f.away.qbChange}; model home ${m.model?.home.toFixed(3)} -> ${f.model?.home.toFixed(3)}; anchored ${ao?.toFixed(3)} -> ${af?.toFixed(3)}; market ${m.market.home?.toFixed(3)}; home won: ${y === 1}`);
  }
}
console.log(`forward weeks 14-${lastWeek}, games with model, anchored and a result: ${sum.n}`);
console.log(lines.length ? lines.join("\n") : "no game's quarterback-change flag differs");
console.log(`model mean log loss: recorded reading ${(sum.old.m / sum.n).toFixed(4)}, corrected ${(sum.fix.m / sum.n).toFixed(4)}`);
console.log(`anchored mean log loss: recorded reading ${(sum.old.a / sum.n).toFixed(4)}, corrected ${(sum.fix.a / sum.n).toFixed(4)}`);
