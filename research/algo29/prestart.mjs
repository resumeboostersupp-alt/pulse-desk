// algo29: our chance before the start against the plain share of past games (register 2026-12-30-algo29-before-start-history).
//   node --experimental-strip-types research/algo29/prestart.mjs <out dir> [--made-up]
// Reads <tag>-games.json of history.mjs (our view before each game, the final scores) and the frozen numbers in fit.ts.
import { readFileSync, writeFileSync } from "node:fs";
import * as S from "../../src/lib/algo29/score-chance.ts";
import { FITS } from "../../src/lib/algo29/fit.ts";
const [OUT, flag] = process.argv.slice(2), MADE = flag === "--made-up", round = (x, k = 5) => Math.round(x * 10 ** k) / 10 ** k, avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const PLAN = { NFL: { aside: [2022, 2023, 2024, 2025], spread: [3.5, 6.5, 9.5, 13.5], total: [37.5, 41.5, 44.5, 47.5, 51.5] }, NHL: { aside: [2023, 2024, 2025, 2026], spread: [1.5, 2.5], total: [4.5, 5.5, 6.5, 7.5] } };
const out = { registerId: "2026-12-30-algo29-before-start-history", at: new Date().toISOString(), base: {}, kinds: [] };
for (const league of ["NFL", "NHL"]) {
  const P = PLAN[league], fit = FITS[league].score, games = JSON.parse(readFileSync(`${OUT}/${league.toLowerCase()}${MADE ? "-made-up" : ""}-games.json`, "utf8")).map(([id, season, bh, ba, home, away]) => ({ id, season, before: { home: bh, away: ba }, final: { home, away } }));
  const asks = [{ kind: "winner", side: "home", line: 0 }, ...P.spread.flatMap((line) => [{ kind: "spread", side: "home", line }, { kind: "spread", side: "away", line }]), ...P.total.map((line) => ({ kind: "total", side: "over", line }))];
  const past = games.filter((g) => g.season >= 2012 && g.season <= 2019);
  const base = asks.map((q) => { const ys = past.map((g) => S.cameTrue(q, g.final)).filter((y) => y != null); return ys.filter(Boolean).length / ys.length; });
  out.base[league] = asks.map((q, i) => [q.kind, q.side, q.line, round(base[i], 6)]);
  const aside = games.filter((g) => P.aside.includes(g.season)).map((g) => ({ g, p: S.beforeChances(league, fit, g.before, asks) }));
  for (const kind of S.KINDS) {
    const per = [], t = Array.from({ length: 10 }, () => ({ n: 0, said: 0, came: 0, games: new Set() }));
    for (const { g, p } of aside) {
      const ours = [], plain = [];
      asks.forEach((q, i) => { const y = q.kind === kind ? S.cameTrue(q, g.final) : null; if (y == null) return; ours.push(S.logLoss(p[i], y)); plain.push(S.logLoss(base[i], y)); const c = t[Math.min(9, Math.floor(p[i] * 10))]; c.n++; c.said += p[i]; c.came += y; c.games.add(g.id); });
      if (ours.length) per.push([g.season, avg(ours), avg(plain)]);
    }
    const d = per.map(([, a, b]) => b - a), gain = avg(d), se = Math.sqrt(d.reduce((a, x) => a + (x - gain) ** 2, 0) / (d.length - 1) / d.length), seasons = Object.fromEntries(P.aside.map((y) => [y, round(avg(per.filter((x) => x[0] === y).map((x) => x[2] - x[1])))]));
    const rows = t.reduce((a, c) => a + c.n, 0), meanGap = t.reduce((a, c) => a + Math.abs(c.said - c.came), 0) / rows, worstGap = Math.max(...t.filter((c) => c.games.size >= 100).map((c) => Math.abs(c.said - c.came) / c.n));
    const better = gain / se >= 3 && Object.values(seasons).every((x) => x > 0), calibrated = meanGap <= 0.025 && worstGap <= 0.06;
    out.kinds.push({ league, kind, games: per.length, rows, loss: round(avg(per.map((x) => x[1]))), plain: round(avg(per.map((x) => x[2]))), gain: round(gain), t: round(gain / se, 2), seasons, meanGap: round(meanGap, 4), worstGap: round(worstGap, 4), better, calibrated, passes: better && calibrated, tenths: t.map((c, i) => ({ from: i / 10, rows: c.n, games: c.games.size, said: c.n ? round(c.said / c.n, 4) : null, came: c.n ? round(c.came / c.n, 4) : null })) });
  }
}
writeFileSync(`${OUT}/prestart${MADE ? "-made-up" : ""}-ts.json`, JSON.stringify(out, null, 1) + "\n");
for (const k of out.kinds) console.log(k.league, k.kind, k.games, k.loss, k.plain, k.gain, `t ${k.t}`, JSON.stringify(k.seasons), k.meanGap, k.worstGap, k.passes ? "PASSES" : "does not pass");
