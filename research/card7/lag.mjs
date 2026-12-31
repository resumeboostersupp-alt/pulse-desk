// card7: a side sum on the FIT seasons only, no test: what is lost when the newest results are not in yet (the live step reads them
// every second day). Who played yesterday stays known. node --experimental-strip-types research/card7/lag.mjs <file.csv> <out folder>
import { readFileSync, writeFileSync } from "node:fs";
import { chance, emptyWalk, logLoss, look, RULE, takeDay, teamKey } from "../../src/lib/card7/nba.ts";
import { load } from "./read.mjs";
const [file, out] = process.argv.slice(2), { fit } = JSON.parse(readFileSync(`${out}/fit-ts.json`, "utf8")), days = load(file), no = (d) => Date.parse(d) / 864e5;
const ans = [0, 1, 2].map((lag) => {
  const w = emptyWalk(), wait = [], last = {}; let n = 0; const sum = [0, 0];
  for (const d of days) {
    if (d.season > 2017) break;
    while (wait.length && no(wait[0].day) < no(d.day) - lag) takeDay(w, wait.shift().games, fit);
    if (d.season >= 2009) for (const g of d.games) {
      const s = look(w, g, fit); if (g.neutral || s.games < RULE.games) continue;
      const yes = (t) => (last[teamKey(t)] === no(d.day) - 1 ? 1 : 0), stored = (t) => (w.teams[teamKey(t)]?.last && no(w.teams[teamKey(t)].last) === no(d.day) - 1 ? 1 : 0);
      s.margin += fit.B * (yes(g.away) - yes(g.home) - stored(g.away) + stored(g.home));
      const M = Math.floor(s.L) + 0.5;
      sum[0] += logLoss(chance(s, { kind: "winner", side: "home", line: 0 }), g.homePts > g.awayPts); sum[1] += logLoss(chance(s, { kind: "total", side: "over", line: M }), g.homePts + g.awayPts > M); n++;
    }
    for (const g of d.games) last[teamKey(g.home)] = last[teamKey(g.away)] = no(d.day);
    wait.push(d);
  }
  return { daysMissing: lag, games: n, winnerLoss: Math.round((sum[0] / n) * 1e5) / 1e5, totalLoss: Math.round((sum[1] / n) * 1e5) / 1e5 };
});
writeFileSync(`${out}/lag.json`, JSON.stringify(ans)); console.log(ans);
