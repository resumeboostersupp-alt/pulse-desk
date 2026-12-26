// bp2: a disclosure check of props-role-v1's role ratio on the props gate's LEARN weeks only (2026 weeks 5 to 12 for
// the recent share; 9 to 12 for the share-out, the weeks of the committed LEARN injury lists). Every game of week 13
// or later is dropped BEFORE anything is read (weeks 13 on are the gate's exam weeks). No price, no exchange row, no
// network: the season file committed in the repo and the committed LEARN injury lists only.
// Question: for a player who played week t, does the frozen role ratio (computed from weeks before t, through the
// registered code src/lib/bp2/props-role.ts) predict his week-t share of the team's volume and his week-t stat better
// than his season share and his season mean (ratio 1)? Descriptive; it changes no registered figure.
// Usage: node --experimental-strip-types research/bp2/learn-check.mjs > out.json
import { nflSeason } from "../../src/lib/nfl-season.ts";
import { LEARN_INJURIES_2026 } from "../../src/lib/models7/injuries-learn-2026.ts";
import { roleChallenger, teamGames, shareOver, pidFor } from "../../src/lib/bp2/props-role.ts";
import { statOf } from "../../src/lib/props.ts";

const LAST_LEARN = 12;
const games = nflSeason.games.filter((g) => g.week <= LAST_LEARN);
const season = { pos: nflSeason.pos, reserve: {}, games };
const CAL = { a: 0, b: 1 };
const out = { rows: 0, ratio: { n: 0, moved2pct: 0, held: 0, shareOutWeeks9to12: 0, rowsWeeks9to12: 0 }, byStat: {} };
const acc = (k) => (out.byStat[k] ??= { n: 0, shareMaeSeason: 0, shareMaeRole: 0, statMaeSeason: 0, statMaeRole: 0, shareOutN: 0, shareOutMaeSeason: 0, shareOutMaeRole: 0, upN: 0, upActualOverMean: 0, downN: 0, downActualOverMean: 0 });
for (let t = 5; t <= LAST_LEARN; t++) {
  const before = { ...season, games: games.filter((g) => g.week < t) };
  const now = games.filter((g) => g.week === t);
  const report = [];
  if (t >= 9) for (const [key, list] of Object.entries(LEARN_INJURIES_2026)) {
    const [w, team] = key.split("|");
    if (Number(w) === t) for (const p of list) report.push({ name: p.name, team, pos: "", week: t, status: p.status });
  }
  for (const g of now) {
    for (const team of new Set(g.lines.map((l) => l.team))) {
      for (const stat of ["rush", "recyds", "rec"]) {
        const tgNow = teamGames({ games: [g] }, team, stat)[0];
        if (!tgNow || !(tgNow.teamV > 0)) continue;
        for (const l of g.lines.filter((x) => x.team === team)) {
          const pid = pidFor(before, l.name, `${g.home}${g.away}`);
          if (!pid) continue;
          const pos = nflSeason.pos[pid];
          if (stat === "rush" ? pos !== "RB" : !["WR", "TE", "RB"].includes(pos)) continue;
          const hist = before.games.flatMap((x) => x.lines.filter((y) => y.pid === pid).map((y) => statOf(y, stat)));
          if (hist.length < 3) continue;
          const row = { player: l.name, team, stat, threshold: 1, ours: 0.5, ticker: "x" };
          const r = roleChallenger([{ key: `d|${g.home}${g.away}`, rows: [row] }], before, report, t >= 9 ? 1 : null, CAL).get("x");
          if (!r || r.oursRole == null) continue;
          const actualShare = (tgNow.v.get(pid) ?? 0) / tgNow.teamV;
          const mean = hist.reduce((a, b) => a + b, 0) / hist.length;
          const actual = statOf(l, stat);
          out.ratio.n += 1;
          if (Math.abs(r.roleRatio - 1) >= 0.02) out.ratio.moved2pct += 1;
          if (/ratio held/.test(r.roleWhy)) out.ratio.held += 1;
          if (t >= 9) { out.ratio.rowsWeeks9to12 += 1; if (r.roleOut > 0) out.ratio.shareOutWeeks9to12 += 1; }
          const a = acc(stat);
          a.n += 1; out.rows += 1;
          a.shareMaeSeason += Math.abs(r.roleSeason - actualShare);
          a.shareMaeRole += Math.abs(r.roleSeason * r.roleRatio - actualShare);
          a.statMaeSeason += Math.abs(mean - actual);
          a.statMaeRole += Math.abs(mean * r.roleRatio - actual);
          if (r.roleOut > 0) { a.shareOutN += 1; a.shareOutMaeSeason += Math.abs(r.roleSeason - actualShare); a.shareOutMaeRole += Math.abs(r.roleSeason * r.roleRatio - actualShare); }
          if (r.roleRatio >= 1.1 && mean > 0) { a.upN += 1; a.upActualOverMean += actual / mean; }
          if (r.roleRatio <= 0.9 && mean > 0) { a.downN += 1; a.downActualOverMean += actual / mean; }
        }
      }
    }
  }
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;
for (const a of Object.values(out.byStat)) {
  for (const k of ["shareMaeSeason", "shareMaeRole", "statMaeSeason", "statMaeRole"]) a[k] = r4(a[k] / a.n);
  for (const k of ["shareOutMaeSeason", "shareOutMaeRole"]) a[k] = a.shareOutN ? r4(a[k] / a.shareOutN) : null;
  a.upActualOverMean = a.upN ? r4(a.upActualOverMean / a.upN) : null;
  a.downActualOverMean = a.downN ? r4(a.downActualOverMean / a.downN) : null;
}
out.note = "weeks 5-12 only (exam weeks 13+ dropped before reading); played week t only (a player who sat is not in it); MAE = mean absolute error";
console.log(JSON.stringify(out, null, 1));
