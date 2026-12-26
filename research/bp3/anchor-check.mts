// bp3 (2026-12-26): how far props-book-v1's bisection anchor lands from the sportsbook chance, on SYNTHETIC anchors: every
// committed season-record history (src/lib/nfl-season.ts) with a mean of at least 20 yards or 2 catches, the rung at the
// rounded mean, a chance drawn uniformly in 0.3-0.7 (fixed seed). No price, no outcome, no network.
//   node --experimental-strip-types research/bp3/anchor-check.mts
const root = new URL("../../src/lib/", import.meta.url).href;
const { nflSeason } = await import(root + "nfl-season.ts");
const { solveRatio, scaled, historyOf } = await import(root + "bp3/props-book.ts");
const { propsResults } = await import(root + "props-results.ts");
const cal = propsResults.calibration;
const pids = new Set<string>();
for (const g of nflSeason.games) for (const l of g.lines) pids.add(l.pid);
const gaps: number[] = []; let held = 0, n = 0;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (const pid of pids) for (const stat of ["rush", "recyds", "rec"] as const) {
  const h = historyOf(nflSeason, pid, stat);
  if (h.length < 3) continue;
  const mean = h.reduce((a, b) => a + b, 0) / h.length;
  if (mean < (stat === "rec" ? 2 : 20)) continue;
  const rung = Math.max(1, Math.round(mean));
  const pb = 0.3 + 0.4 * rnd();
  const r = solveRatio(h, rung, pb, stat, cal);
  if (!r) continue;
  n++; if (r.held) { held++; continue; }
  gaps.push(Math.abs(scaled(h, r.s, rung, stat, cal)! - pb));
}
gaps.sort((a, b) => a - b);
const q = (p: number) => gaps[Math.floor(p * (gaps.length - 1))].toFixed(4);
console.log({ throughWeek: nflSeason.throughWeek, n, held, solved: gaps.length, p50: q(0.5), p90: q(0.9), max: q(1), within01: gaps.filter((g) => g <= 0.01).length });
