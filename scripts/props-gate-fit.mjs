// models7 (prediction models round 7, 2026-12-25): the fit of register entry 2026-12-02-props-model-gate's player model,
// as amended by 2026-12-25-models7-props-gate-freeze-trigger (version gate-v1, src/lib/models7/props-model.ts).
//
//   node scripts/props-gate-fit.mjs --cache <dir>                 fit on 2024, check on 2025, write the model files
//   node scripts/props-gate-fit.mjs --cache <dir> --learn-injuries <injuries_2026.csv.gz>
//                                                                 also write the LEARN weeks' injury lists (weeks 9-12 only)
//   node scripts/props-gate-fit.mjs --record <write-route answer.json>
//                                                                 after the one-time freeze: copy b, frozenAt, n and hash
//                                                                 into data/props-gate-model.json (refuses on a params mismatch)
//
// <dir> holds nflverse's release files (github.com/nflverse/nflverse-data, CC BY 4.0), read once by hand and never by
// this script: stats_player_week_2024.csv.gz, stats_player_week_2025.csv.gz, injuries_2024.csv.gz, injuries_2025.csv.gz
// and games.csv.gz (schedules, with the closing spread and total). The script asks no host.
//
// FIT (2024 regular season only): the share decay, each stat and position's efficiency prior weight, the volume's
// elasticity to implied team points (closing lines here; on the gate only the site's own pre-price game rows), the
// share-out rho, and each stat and position's dispersion. CHECK (2025, report only): the entry's one synthetic rung,
// the player's prior-games median, against the 0.5 yardstick. Nothing of 2026 is read except, with --learn-injuries,
// the injury report rows of weeks 9 to 12 (every other week's row is dropped before anything is kept).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { table, seasonTeam } from "./nfl-season-lib.mjs";

const at = (p) => new URL(p, import.meta.url).href;
const M = await import(at("../src/lib/models7/props-model.ts"));
const { nameKey } = await import(at("../src/lib/props-book-line.ts"));

const MODEL_JSON = fileURLToPath(new URL("../data/props-gate-model.json", import.meta.url));
const PARAMS_TS = fileURLToPath(new URL("../src/lib/models7/params.ts", import.meta.url));
const INJ_TS = fileURLToPath(new URL("../src/lib/models7/injuries-learn-2026.ts", import.meta.url));
const STATS = ["rush", "recyds", "rec"];
const LEARN = [9, 10, 11, 12];

const gz = (p) => gunzipSync(readFileSync(p)).toString("utf8");
const num = (v) => (v === "" || v == null || v === "NA" ? 0 : Number(v) || 0);
const POS = { QB: "QB", RB: "RB", FB: "RB", WR: "WR", TE: "TE" };

/** One season of nflverse player-week rows as the model's games, with positions, implied points and injury lists. */
export function seasonFrom({ season, statsText, gamesText, injuriesText }) {
  const sched = table(gamesText, ["game_id", "season", "game_type", "week", "weekday", "home_team", "away_team", "spread_line", "total_line"], "games").filter((g) => Number(g.season) === season && g.game_type === "REG");
  const stats = table(statsText, ["player_id", "player_display_name", "position", "season_type", "game_id", "team", "week", "carries", "rushing_yards", "targets", "receptions", "receiving_yards"], "stats").filter((r) => r.season_type === "REG");
  const byGame = new Map();
  for (const s of stats) byGame.set(s.game_id, [...(byGame.get(s.game_id) ?? []), s]);
  const pos = {};
  const games = [];
  const implied = new Map();
  const sunday = new Map();
  for (const g of sched) {
    const rows = byGame.get(g.game_id) ?? [];
    if (!rows.length) continue;
    const home = seasonTeam(g.home_team);
    const away = seasonTeam(g.away_team);
    const lines = [];
    for (const s of rows) {
      const ra = num(s.carries), tgt = num(s.targets), rec = num(s.receptions);
      if (ra === 0 && tgt === 0 && rec === 0) continue;
      if (POS[s.position]) pos[s.player_id] = POS[s.position];
      lines.push({ pid: s.player_id, name: s.player_display_name, team: seasonTeam(s.team), ra, ry: num(s.rushing_yards), tgt, rec, recy: num(s.receiving_yards) });
    }
    games.push({ id: g.game_id, week: Number(g.week), home, away, lines });
    const sp = Number(g.spread_line), tot = Number(g.total_line);
    // nflverse's spread_line is the points the home side is favoured by.
    if (g.spread_line !== "" && g.total_line !== "" && Number.isFinite(sp) && Number.isFinite(tot)) {
      implied.set(`${g.game_id}|${home}`, (tot + sp) / 2);
      implied.set(`${g.game_id}|${away}`, (tot - sp) / 2);
    }
    sunday.set(g.game_id, g.weekday === "Sunday");
  }
  const out = new Map();
  if (injuriesText) {
    for (const r of table(injuriesText, ["season", "game_type", "team", "week", "full_name", "report_status"], "injuries")) {
      if (Number(r.season) !== season || r.game_type !== "REG" || !M.isOutStatus(r.report_status)) continue;
      const k = `${Number(r.week)}|${seasonTeam(r.team)}`;
      out.set(k, [...(out.get(k) ?? []), nameKey(r.full_name)]);
    }
  }
  return { season, games, pos, implied, sunday, out };
}

/** Every player-game the model can price in a season: inputs from earlier weeks only, the outcome of that game. */
export function casesOf(S, stat, params) {
  const cases = [];
  const weeks = [...new Set(S.games.map((g) => g.week))].sort((a, b) => a - b);
  const posOf = (pid) => S.pos[pid] ?? null;
  for (const w of weeks) {
    const ix = M.buildIndex(S.games, w, stat);
    for (const g of S.games.filter((x) => x.week === w)) {
      for (const side of [g.home, g.away]) {
        const teamLines = g.lines.filter((l) => l.team === side);
        const teamV = teamLines.reduce((s, l) => s + (stat === "rush" ? l.ra : l.tgt), 0);
        const keys = S.sunday.get(g.id) ? new Set(S.out.get(`${w}|${side}`) ?? []) : new Set();
        const outPids = new Set();
        if (keys.size) for (const [pid, n] of ix.names) if (n.team === side && keys.has(nameKey(n.name))) outPids.add(pid);
        for (const l of teamLines) {
          const pos = posOf(l.pid);
          if (!pos || !M.PRICED[stat].includes(pos)) continue;
          const own = M.shareOf(ix, l.pid, side, params.decay);
          if (!own) continue;
          const history = (ix.player.get(l.pid) ?? []).filter((x) => x.team === side);
          cases.push({ w, game: g.id, pid: l.pid, team: side, pos, ix, own, history, outPids, implied: S.implied.get(`${g.id}|${side}`) ?? null, v: stat === "rush" ? l.ra : l.tgt, teamV, out: M.outcomeOf(l, stat), ownOut: outPids.has(l.pid) });
        }
      }
    }
  }
  return cases;
}

const sum = (a) => a.reduce((s, x) => s + x, 0);
const golden = (f, lo, hi, iters = 60) => {
  const g = (Math.sqrt(5) - 1) / 2;
  let a = lo, b = hi, x1 = b - g * (b - a), x2 = a + g * (b - a), f1 = f(x1), f2 = f(x2);
  for (let i = 0; i < iters; i++) {
    if (f1 <= f2) { b = x2; x2 = x1; f2 = f1; x1 = b - g * (b - a); f1 = f(x1); } else { a = x1; x1 = x2; f1 = f2; x2 = a + g * (b - a); f2 = f(x2); }
  }
  return (a + b) / 2;
};
const r6 = (x) => Math.round(x * 1e6) / 1e6;
/** A dispersion of 1 everywhere: only the model's mean is wanted, which does not depend on it. */
const DISP1 = { rush: { QB: 1, RB: 1 }, recyds: { RB: 1, WR: 1, TE: 1 }, rec: { RB: 1, WR: 1, TE: 1 } };

/** The fit on one season (2024). Each piece by its own criterion, in order; the dispersions last, given the rest. */
export function fit(S) {
  const params = { version: M.MODEL_VERSION, decay: 0.8, eff: { rush: {}, recyds: {}, rec: {} }, gamma: { carries: 0, targets: 0 }, leagueImplied: 0, rho: 0, dispersion: { rush: {}, recyds: {}, rec: {} } };
  const imp = [...S.implied.values()];
  params.leagueImplied = r6(sum(imp) / imp.length);
  // 1. Share decay: squared error of the share estimate against the game's share, carries and targets pooled.
  const shareErr = (decay) => {
    let e = 0;
    for (const stat of ["rush", "rec"]) for (const c of casesOf(S, stat, { decay })) if (c.teamV > 0) e += (M.shareOf(c.ix, c.pid, c.team, decay).share - c.v / c.teamV) ** 2;
    return e;
  };
  const grid = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];
  const errs = grid.map(shareErr);
  params.decay = grid[errs.indexOf(Math.min(...errs))];
  const cases = Object.fromEntries(STATS.map((s) => [s, casesOf(S, s, params)]));
  // 2. Efficiency: the 2024 position mean, and the prior weight k with the least squared error of out - eff x volume.
  for (const stat of STATS) for (const pos of M.PRICED[stat]) {
    const all = S.games.flatMap((g) => g.lines).filter((l) => S.pos[l.pid] === pos);
    const mean = sum(all.map((l) => M.outcomeOf(l, stat))) / Math.max(1, sum(all.map((l) => (stat === "rush" ? l.ra : l.tgt))));
    const cs = cases[stat].filter((c) => c.pos === pos && c.v > 0);
    const err = (k) => sum(cs.map((c) => { const den = sum(c.history.map((h) => h.v)) + k; const e = den > 0 ? (sum(c.history.map((h) => h.out)) + k * mean) / den : mean; return (c.out - e * c.v) ** 2; }));
    const ks = [0, 2, 5, 10, 20, 40, 80, 160, 320, 640];
    const e = ks.map(err);
    params.eff[stat][pos] = { mean: r6(mean), k: ks[e.indexOf(Math.min(...e))] };
  }
  // 3. Game term: team volume against implied points, log-log slope (team-games with a closing line).
  for (const [stat, key] of [["rush", "carries"], ["rec", "targets"]]) {
    const xs = [], ys = [];
    const seen = new Set();
    for (const c of cases[stat]) {
      const id = `${c.game}|${c.team}`;
      if (seen.has(id) || c.implied == null || !(c.teamV > 0)) continue;
      seen.add(id);
      const tg = c.ix.team.get(c.team) ?? [];
      const mean = sum(tg.map((t) => t[key])) / tg.length;
      if (!(mean > 0)) continue;
      xs.push(Math.log(c.implied / params.leagueImplied));
      ys.push(Math.log(c.teamV / mean));
    }
    const mx = sum(xs) / xs.length, my = sum(ys) / ys.length;
    params.gamma[key] = r6(sum(xs.map((x, i) => (x - mx) * (ys[i] - my))) / sum(xs.map((x) => (x - mx) ** 2)));
  }
  // 4. Share-out: the game's share above the estimate, against the handed share (Sunday games with a listed absence).
  let sxy = 0, sxx = 0, nOut = 0;
  for (const stat of ["rush", "rec"]) for (const c of cases[stat]) {
    if (!c.outPids.size || c.ownOut || !(c.teamV > 0)) continue;
    const probe = M.modelChance(c.ix, { ...params, rho: 1, dispersion: DISP1 }, { pid: c.pid, team: c.team, pos: c.pos, stat, threshold: 1, implied: null, outPids: c.outPids, posOf: (p) => S.pos[p] ?? null });
    const x = probe.shareOut ?? 0;
    if (!(x > 0)) continue;
    sxy += x * (c.v / c.teamV - c.own.share);
    sxx += x * x;
    nOut += 1;
  }
  params.rho = r6(Math.min(1.5, Math.max(0, sxx > 0 ? sxy / sxx : 0)));
  // 5. Dispersion: the shape (yards, shifted) or size (receptions) of greatest likelihood given the model's mean.
  const fitCounts = {};
  for (const stat of STATS) for (const pos of M.PRICED[stat]) {
    const mus = [];
    const outs = [];
    for (const c of cases[stat].filter((x) => x.pos === pos && !x.ownOut)) {
      const r = M.modelChance(c.ix, { ...params, dispersion: DISP1 }, { pid: c.pid, team: c.team, pos, stat, threshold: 1, implied: c.implied, outPids: c.outPids, posOf: (p) => S.pos[p] ?? null });
      if (r.mean == null) continue;
      mus.push(r.mean);
      outs.push(c.out);
    }
    const nll = stat === "rec"
      ? (lr) => -sum(outs.map((o, i) => M.nbLogPmf(Math.max(0, Math.round(o)), Math.max(1e-6, mus[i]), Math.exp(lr))))
      : (lr) => -sum(outs.map((o, i) => { const a = Math.exp(lr); const y = Math.max(0.5, o + M.SHIFT); return M.gammaLogPdf(y, a, (mus[i] + M.SHIFT) / a); }));
    params.dispersion[stat][pos] = r6(Math.exp(golden(nll, Math.log(0.05), Math.log(500))));
    fitCounts[`${stat} ${pos}`] = mus.length;
  }
  return { params, fitCounts, shareOutCases: nOut, decayGrid: Object.fromEntries(grid.map((g, i) => [g, r6(errs[i])])) };
}

/** The 2025 check: the player's prior-games median as the rung, the model's chance against 0.5. Report only. */
export function check(S, params) {
  const out = {};
  for (const stat of STATS) {
    let n = 0, bm = 0, bh = 0, lm = 0, yes = 0;
    for (const c of casesOf(S, stat, params)) {
      const hist = c.history.map((h) => h.out).sort((a, b) => a - b);
      const t = hist[Math.floor((hist.length - 1) / 2)];
      if (!(t > 0)) continue;
      const r = M.modelChance(c.ix, params, { pid: c.pid, team: c.team, pos: c.pos, stat, threshold: t, implied: c.implied, outPids: c.outPids, posOf: (p) => S.pos[p] ?? null });
      if (r.chance == null) continue;
      const y = c.out >= t ? 1 : 0;
      n += 1;
      yes += y;
      bm += (r.chance - y) ** 2;
      bh += (0.5 - y) ** 2;
      lm += -Math.log(y ? r.chance : 1 - r.chance);
    }
    out[stat] = { n, yesRate: n ? r6(yes / n) : null, modelBrier: n ? r6(bm / n) : null, yardstickBrier: n ? r6(bh / n) : null, modelLogLoss: n ? r6(lm / n) : null, yardstickLogLoss: n ? r6(Math.LN2) : null };
  }
  return out;
}

/** A stable hash of the fitted numbers (keys sorted). */
export function paramsHash(params) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  return createHash("sha256").update(JSON.stringify(canon(params))).digest("hex");
}

/** Injury lists of the LEARN weeks only: "week|team" -> names listed Out or Doubtful. Other weeks are dropped. */
export function learnInjuries(text) {
  const out = {};
  for (const r of table(text, ["season", "game_type", "team", "week", "full_name", "report_status"], "injuries")) {
    const w = Number(r.week);
    if (Number(r.season) !== 2026 || r.game_type !== "REG" || !LEARN.includes(w) || !M.isOutStatus(r.report_status)) continue;
    const k = `${w}|${seasonTeam(r.team)}`;
    (out[k] ??= []).push({ name: r.full_name, status: r.report_status });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.name.localeCompare(b.name));
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
}

function record(file) {
  const got = JSON.parse(readFileSync(file, "utf8"));
  const model = JSON.parse(readFileSync(MODEL_JSON, "utf8"));
  if (model.frozenAt) throw new Error(`already recorded: frozen at ${model.frozenAt}`);
  if (!got.ok || !got.wrote || typeof got.b !== "number" || typeof got.frozenAt !== "string") throw new Error("not a successful write-route answer");
  if (got.paramsHash !== model.paramsHash) throw new Error(`params hash ${got.paramsHash} is not the committed ${model.paramsHash}`);
  writeFileSync(MODEL_JSON, JSON.stringify({ ...model, b: got.b, frozenAt: got.frozenAt, frozenN: got.n, frozenHash: got.hash }, null, 1) + "\n");
  console.log(`recorded b ${got.b} (n ${got.n}, hash ${got.hash}) frozen at ${got.frozenAt}`);
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  if (arg("--record")) return record(arg("--record"));
  const dir = arg("--cache");
  if (!dir) throw new Error("--cache <dir> is required");
  const gamesText = gz(`${dir}/games.csv.gz`);
  const S24 = seasonFrom({ season: 2024, statsText: gz(`${dir}/stats_player_week_2024.csv.gz`), gamesText, injuriesText: gz(`${dir}/injuries_2024.csv.gz`) });
  const S25 = seasonFrom({ season: 2025, statsText: gz(`${dir}/stats_player_week_2025.csv.gz`), gamesText, injuriesText: gz(`${dir}/injuries_2025.csv.gz`) });
  const f = fit(S24);
  const c = check(S25, f.params);
  const hash = paramsHash(f.params);
  const doc = {
    registerId: "2026-12-02-props-model-gate",
    amendment: "2026-12-25-models7-props-gate-freeze-trigger",
    version: M.MODEL_VERSION,
    fittedOn: "nflverse 2024 regular season (stats_player_week_2024, injuries_2024, schedules' closing lines)",
    checkedOn: "nflverse 2025 regular season, the player's prior-games median as the rung, against the 0.5 yardstick (report only)",
    source: "nflverse (github.com/nflverse/nflverse-data, CC BY 4.0)",
    params: f.params,
    paramsHash: hash,
    fit: { cases: f.fitCounts, shareOutCases: f.shareOutCases, decayGrid: f.decayGrid, games: S24.games.length },
    check2025: c,
    b: null,
    frozenAt: null,
    note: "b is fitted on the gate's LEARN units (2026 weeks 9-12) and frozen once by /api/jobs?mode=models7-gate-freeze&write=1 on the first deploy of this build; then recorded here with --record.",
  };
  writeFileSync(MODEL_JSON, JSON.stringify(doc, null, 1) + "\n");
  writeFileSync(PARAMS_TS, `// Generated by \`node scripts/props-gate-fit.mjs\` from data/props-gate-model.json. Do not edit by hand.\nimport type { Params } from "./props-model.ts";\n\nexport const GATE_PARAMS: Params = ${JSON.stringify(f.params, null, 1)};\nexport const GATE_PARAMS_HASH = ${JSON.stringify(hash)};\n`);
  const inj = arg("--learn-injuries");
  if (inj) {
    const lists = learnInjuries(gz(inj));
    writeFileSync(INJ_TS, `// Generated by \`node scripts/props-gate-fit.mjs --learn-injuries\` from nflverse's injuries_2026 (CC BY 4.0).\n// Weeks 9 to 12 only (the props gate's LEARN weeks): every other week's row is dropped before anything is kept.\n// "week|team" (the season file's team codes) -> players listed Out or Doubtful on the final report.\nexport const LEARN_INJURIES_2026: Record<string, Array<{ name: string; status: string }>> = ${JSON.stringify(lists, null, 1)};\n`);
    console.log(`LEARN injury lists: ${Object.keys(lists).length} team-weeks, ${Object.values(lists).reduce((s, l) => s + l.length, 0)} players`);
  }
  console.log(JSON.stringify({ params: f.params, paramsHash: hash, fit: doc.fit, check2025: c }, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
