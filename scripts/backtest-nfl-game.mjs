// Scores register entry 2026-12-05-nfl-game-model-history and writes src/lib/nfl-game-results.ts.
//   node --experimental-strip-types scripts/backtest-nfl-game.mjs
// Reads nflverse's games file and team statistics by week (github.com release files) into data/cache/nfl-game/,
// one file at a time; a 403, 418, 429 or 451 stops the run (no retry, no other host). Files already there are reused.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  FEATURE_NAMES, calibrationFit, eloChance, logLoss, brier, marketChance, ols, parseGamesCsv, parseTeamWeekCsv, partA, partC, partD,
  played, predict, reliability, seeded, shuffleWithinWeek, vector, walk,
} from "../src/lib/nfl-game-model.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = `${ROOT}data/cache/nfl-game/`;
const BASE = "https://github.com/nflverse/nflverse-data/releases/download";
const UA = "PulseDesk/1.0 (personal research)";
const REGISTER_ID = "2026-12-05-nfl-game-model-history";
const TRAIN = [2006, 2017];
const TEST = [2018, 2025];
const SEEDS = 200;

mkdirSync(CACHE, { recursive: true });
async function file(name, url) {
  const path = `${CACHE}${name}`;
  if (!existsSync(path)) {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if ([403, 418, 429, 451].includes(res.status)) throw new Error(`github.com refused (${res.status}); stopping for a day`);
    if (res.status !== 200) throw new Error(`${url}: ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
    await new Promise((r) => setTimeout(r, 500));
  }
  return gunzipSync(readFileSync(path)).toString("utf8");
}

const games = parseGamesCsv(await file("games.csv.gz", `${BASE}/schedules/games.csv.gz`)).filter((g) => g.season <= TEST[1]);
const stats = [];
for (let y = 1999; y <= TEST[1]; y++) stats.push(...parseTeamWeekCsv(await file(`stats_team_week_${y}.csv.gz`, `${BASE}/stats_team/stats_team_week_${y}.csv.gz`)));
const { rows } = walk(games, stats);

// ---- fit on the training seasons
const train = rows.filter(({ game: g }) => played(g) && g.season >= TRAIN[0] && g.season <= TRAIN[1]);
const fit = ols(train.map((r) => vector(r.f)), train.map((r) => r.game.homeScore - r.game.awayScore));
if (!fit) throw new Error("the fit failed");

// ---- the test seasons
const drops = { noMoneyline: 0, tie: 0, missingStadium: 0, missingEpa: 0, notPlayed: 0 };
const test = [];
for (const { game: g, f } of rows) {
  if (g.season < TEST[0] || g.season > TEST[1]) continue;
  if (!played(g)) { drops.notPlayed++; continue; }
  const result = g.homeScore - g.awayScore;
  if (result === 0) { drops.tie++; continue; }
  const q = marketChance(g.homeMl, g.awayMl);
  if (q == null) { drops.noMoneyline++; continue; }
  if (f.missingStadium) drops.missingStadium++;
  if (!f.epaHome || !f.epaAway) drops.missingEpa++;
  const pr = predict(fit, f);
  test.push({
    id: g.id, season: g.season, week: g.week, key: `${g.season}-${String(g.week).padStart(2, "0")}`, p: pr.home, q, elo: eloChance(f), y: result > 0 ? 1 : 0, margin: pr.margin, result,
    spread: g.spread, homeMl: g.homeMl, awayMl: g.awayMl, homeSpreadOdds: g.homeSpreadOdds, awaySpreadOdds: g.awaySpreadOdds, type: g.type,
  });
}

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const score = (list, pick) => ({ logLoss: mean(list.map((r) => logLoss(pick(r), r.y))), brier: mean(list.map((r) => brier(pick(r), r.y))) });
const bySeason = [];
for (let s = TEST[0]; s <= TEST[1]; s++) {
  const list = test.filter((r) => r.season === s);
  bySeason.push({ season: s, games: list.length, model: score(list, (r) => r.p), market: score(list, (r) => r.q), elo: score(list, (r) => r.elo) });
}

const A = partA(test);
const cal = calibrationFit(test.map((r) => ({ p: r.p, y: r.y })));
const marketCal = calibrationFit(test.map((r) => ({ p: r.q, y: r.y })));
const B = { slope: cal?.slope ?? null, intercept: cal?.intercept ?? null, pass: !!cal && cal.slope >= 0.85 && cal.slope <= 1.15 && Math.abs(cal.intercept) <= 0.1 };
const C = partC(test);
const D = partD(test);

// ---- placebos
let aNull = 0;
for (let seed = 1; seed <= SEEDS; seed++) {
  const rand = seeded(seed);
  if (partA(test, test.map((r) => (rand() < r.q ? 1 : 0))).pass) aNull++;
}
let cShuf = 0;
let dShuf = 0;
for (let seed = 1; seed <= SEEDS; seed++) {
  const shuffled = shuffleWithinWeek(test, seeded(1000 + seed));
  if (partC(shuffled).pass) cShuf++;
  if (partD(shuffled).pass) dShuf++;
}
const aVoid = aNull / SEEDS > 0.05;
const cVoid = cShuf / SEEDS > 0.05;
const dVoid = dShuf / SEEDS > 0.05;

// ---- also reported
const differ = test.filter((r) => r.p >= 0.5 !== r.q >= 0.5);
const fmt = (x, d = 4) => (x == null ? null : Number(x.toFixed(d)));
const word = (pass, isVoid) => (isVoid ? "void" : pass ? "passed" : "did not pass");
const parts = [
  { id: "A", label: "Win chances better than the market's", pass: A.pass && !aVoid, verdict: word(A.pass, aVoid) },
  { id: "B", label: "Win chances calibrated", pass: B.pass, verdict: word(B.pass, false) },
  { id: "C", label: "Moneyline picks where model and market differ by 5 points", pass: C.pass && !cVoid, verdict: word(C.pass, cVoid) },
  { id: "D", label: "Spread picks where the margin differs from the line by 2 points", pass: D.pass && !dVoid, verdict: word(D.pass, dVoid) },
];
const mm = score(test, (r) => r.p);
const mk = score(test, (r) => r.q);
const headline = A.pass && !aVoid
  ? `On ${test.length.toLocaleString("en-US")} games from ${TEST[0]} to ${TEST[1]} the model's win chances beat the betting market's (log loss ${mm.logLoss.toFixed(4)} against ${mk.logLoss.toFixed(4)}).`
  : `On ${test.length.toLocaleString("en-US")} games from ${TEST[0]} to ${TEST[1]} the betting market's win chances were better than the model's (log loss ${mk.logLoss.toFixed(4)} against the model's ${mm.logLoss.toFixed(4)}; lower is better). The model is shown as 'being tested', never as an edge.`;

const results = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  train: TRAIN,
  test: TEST,
  verdict: parts.every((p) => p.pass) ? "passed" : parts.some((p) => p.pass) ? "passed in part" : parts.some((p) => p.verdict === "void") && !parts.some((p) => p.pass) && parts.every((p) => p.verdict !== "did not pass") ? "void" : "did not pass",
  passed: parts.filter((p) => p.pass).map((p) => p.id),
  parts,
  fit: { names: [...FEATURE_NAMES], coef: fit.coef.map((c) => fmt(c, 5)), s: fmt(fit.s, 4), n: fit.n },
  games: test.length,
  drops,
  overall: { model: { logLoss: fmt(mm.logLoss), brier: fmt(mm.brier) }, market: { logLoss: fmt(mk.logLoss), brier: fmt(mk.brier) }, elo: (() => { const e = score(test, (r) => r.elo); return { logLoss: fmt(e.logLoss), brier: fmt(e.brier) }; })() },
  partA: { mean: fmt(A.mean, 5), se: fmt(A.se, 5), t: fmt(A.t, 2), firstHalf: fmt(A.first, 5), secondHalf: fmt(A.second, 5), placeboPassShare: aNull / SEEDS },
  partB: { slope: fmt(B.slope, 3), intercept: fmt(B.intercept, 3), marketSlope: fmt(marketCal?.slope ?? null, 3), marketIntercept: fmt(marketCal?.intercept ?? null, 3) },
  partC: { ...Object.fromEntries(Object.entries(C).map(([k, v]) => [k, typeof v === "number" ? fmt(v, 4) : v])), placeboPassShare: cShuf / SEEDS },
  partD: { ...Object.fromEntries(Object.entries(D).map(([k, v]) => [k, typeof v === "number" ? fmt(v, 4) : v])), placeboPassShare: dShuf / SEEDS },
  bySeason: bySeason.map((s) => ({ season: s.season, games: s.games, model: { logLoss: fmt(s.model.logLoss), brier: fmt(s.model.brier) }, market: { logLoss: fmt(s.market.logLoss), brier: fmt(s.market.brier) }, elo: { logLoss: fmt(s.elo.logLoss), brier: fmt(s.elo.brier) } })),
  reliability: {
    model: reliability(test.map((r) => ({ p: r.p, y: r.y }))).map((b) => ({ ...b, said: fmt(b.said, 3), happened: fmt(b.happened, 3) })),
    market: reliability(test.map((r) => ({ p: r.q, y: r.y }))).map((b) => ({ ...b, said: fmt(b.said, 3), happened: fmt(b.happened, 3) })),
  },
  favouritesDiffer: { games: differ.length, modelRight: differ.filter((r) => (r.p >= 0.5 ? r.y === 1 : r.y === 0)).length, marketRight: differ.filter((r) => (r.q >= 0.5 ? r.y === 1 : r.y === 0)).length },
  headline,
  note: "The games file names each side's starting quarterback after the game; starters are almost always announced before kickoff. The moneylines are the ones nflverse records for each game, treated as the market's closing price.",
};

const out = `// Generated by \`node --experimental-strip-types scripts/backtest-nfl-game.mjs\`. Do not edit by hand.
/** Results of register entry ${REGISTER_ID}: the NFL game model against the betting market, ${TEST[0]}-${TEST[1]}. */
export type NflGamePart = { id: "A" | "B" | "C" | "D"; label: string; pass: boolean; verdict: "passed" | "did not pass" | "void" };
export type NflGameScore = { logLoss: number | null; brier: number | null };
export type NflGameBand = { from: number; to: number; n: number; said: number | null; happened: number | null };
export type NflGameTally = { picks: number; wins: number; pushes: number; mean: number; se: number; t: number; firstHalf: number; secondHalf: number; pass: boolean; placeboPassShare: number };
export const nflGameResults: {
  generatedAt: string;
  registerId: string;
  train: number[];
  test: number[];
  verdict: "passed" | "passed in part" | "did not pass" | "void";
  passed: string[];
  parts: NflGamePart[];
  fit: { names: string[]; coef: number[]; s: number; n: number };
  games: number;
  drops: Record<string, number>;
  overall: { model: NflGameScore; market: NflGameScore; elo: NflGameScore };
  partA: { mean: number; se: number; t: number; firstHalf: number; secondHalf: number; placeboPassShare: number };
  partB: { slope: number | null; intercept: number | null; marketSlope: number | null; marketIntercept: number | null };
  partC: NflGameTally;
  partD: NflGameTally;
  bySeason: Array<{ season: number; games: number; model: NflGameScore; market: NflGameScore; elo: NflGameScore }>;
  reliability: { model: NflGameBand[]; market: NflGameBand[] };
  favouritesDiffer: { games: number; modelRight: number; marketRight: number };
  headline: string;
  note: string;
} = ${JSON.stringify(results, null, 1)};
`;
writeFileSync(`${ROOT}src/lib/nfl-game-results.ts`, out);
console.log(JSON.stringify({ verdict: results.verdict, parts, fit: results.fit, overall: results.overall, partA: results.partA, partB: results.partB, partC: results.partC, partD: results.partD, drops, games: test.length, favouritesDiffer: results.favouritesDiffer }, null, 1));
