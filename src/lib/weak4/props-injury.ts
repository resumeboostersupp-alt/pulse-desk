// weak4 W3: the Props challenger "injury news" (register 2026-12-24-weak4-props-injury-news-forward, version
// inj-props-v1). Our own chance with the stored injury report read in: the player's own listing scales his past games
// (Out or on a reserve list: a flat small chance), and each listed-out teammate of the same group with a higher season
// average in the stat scales them up. The change this makes to the site's own propChance + stored calibration is added
// on the log-odds scale to the stored chance, so a row with no listing keeps exactly the stored chance. Inputs are the
// season record and the injury report the site already stores; the exchange price is never read. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { nameKey } from "../odds.ts";
import { logFor, PROP_INFO, propChance, recalibrate, statOf, type Calibration, type PlayerLog, type PropStat } from "../props.ts";
import type { GameRec } from "../nfl-model.ts";
import { weak4ChallengerParams } from "./challengers-params.ts";

/** The exchange and the scoreboard spell a few teams differently (the same map as props.functions.ts). */
const SPELLINGS: Record<string, string[]> = { JAX: ["JAC", "JAX"], WSH: ["WAS", "WSH"], LAR: ["LA", "LAR"], LV: ["LV", "LVR"] };
export const spellings = (abbr: string) => SPELLINGS[abbr] ?? [abbr];

export type InjSeason = { throughWeek: number; pos: Record<string, string>; reserve?: Record<string, { team: string; name: string }>; games: Pick<GameRec, "week" | "lines">[] };
export type InjReport = Array<{ name: string; team: string; pos: string; week: number; status: string }>;
export type InjRow = { player: string; team: string; stat: PropStat; threshold: number; ours: number | null; ticker: string };
export type InjGame = { key: string; rows: InjRow[] };
export type InjOut = { oursInj: number; injAt: string; injWhy: string };

const P = weak4ChallengerParams.props;
const GROUP: Record<PropStat, string[]> = { rush: ["RB"], recyds: ["WR", "TE"], rec: ["WR", "TE"] };
const logit = (p: number) => Math.log(p / (1 - p));
const clamp = (p: number) => Math.min(0.99, Math.max(0.01, p));
const status = (s: string) => (/^out/i.test(s.trim()) ? "Out" : /^doubt/i.test(s.trim()) ? "Doubtful" : /^question/i.test(s.trim()) ? "Questionable" : "");
const sameTeam = (a: string, b: string) => spellings(a).some((x) => spellings(b).includes(x)) || a === b;

/**
 * The challenger's chance per ticker, for every row with a stored chance and a report of the week being played.
 * `report` is the stored injury report (each team's latest week); `injAt` when it was read. Rows without a usable
 * report are left out (oursInj null at the writer).
 */
export function injuryChallenger(games: InjGame[], season: InjSeason, report: InjReport, injAt: number | null, cal: Calibration, params = P): Map<string, InjOut> {
  const out = new Map<string, InjOut>();
  if (injAt == null) return out;
  const byPid = new Map<string, PlayerLog>();
  const pidsByName = new Map<string, string[]>();
  const nameOf = new Map<string, string>();
  for (const game of [...season.games].sort((a, b) => a.week - b.week)) {
    for (const line of game.lines) {
      const id = line.pid || `name:${nameKey(line.name)}`;
      const list = byPid.get(id) ?? [];
      list.push({ team: line.team, rush: statOf(line, "rush"), recyds: statOf(line, "recyds"), rec: statOf(line, "rec") });
      byPid.set(id, list);
      nameOf.set(id, line.name);
      const key = nameKey(line.name);
      const ids = pidsByName.get(key) ?? [];
      if (!ids.includes(id)) ids.push(id);
      pidsByName.set(key, ids);
    }
  }
  // Only a report of the week being played (the season record holds every finished week).
  const current = report.filter((r) => r.week >= season.throughWeek + 1);
  const listing = (team: string, name: string) => current.find((r) => sameTeam(r.team, team) && nameKey(r.name) === nameKey(name)) ?? null;
  const reserved = (team: string, name: string) => Object.values(season.reserve ?? {}).some((r) => sameTeam(r.team, team) && nameKey(r.name) === nameKey(name));
  const reportedTeams = new Set(current.map((r) => r.team));
  const at = new Date(injAt).toISOString();
  for (const game of games) {
    const teams = game.key.split("|")[1] ?? "";
    for (const row of game.rows) {
      if (row.ours == null || !row.team) continue;
      if (![...reportedTeams].some((t) => sameTeam(t, row.team))) continue;
      const history = logFor(byPid, pidsByName, row.player, teams, spellings).map((g) => g[row.stat]);
      if (history.length < 3) continue;
      const own = listing(row.team, row.player);
      const ownStatus = reserved(row.team, row.player) ? "Out" : status(own?.status ?? "");
      if (ownStatus === "Out") {
        out.set(row.ticker, { oursInj: params.outChance, injAt: at, injWhy: "own: out" });
        continue;
      }
      const mean = history.reduce((a, b) => a + b, 0) / history.length;
      const factor = ownStatus === "Doubtful" ? params.doubtful : ownStatus === "Questionable" ? params.questionable : 1;
      // Teammates of the same group listed Out or Doubtful this week, with more of this stat a game than him.
      let outMates = 0;
      for (const [pid, log] of byPid) {
        if (log.at(-1)?.team == null || !sameTeam(log.at(-1)!.team, row.team)) continue;
        if (!GROUP[row.stat].includes(season.pos[pid] ?? "")) continue;
        const name = nameOf.get(pid) ?? "";
        if (nameKey(name) === nameKey(row.player)) continue;
        const theirs = log.filter((g) => sameTeam(g.team, row.team)).map((g) => g[row.stat]);
        if (theirs.length < params.teammateMinGames) continue;
        if (theirs.reduce((a, b) => a + b, 0) / theirs.length <= mean) continue;
        const s = status(listing(row.team, name)?.status ?? "");
        if (s === "Out" || s === "Doubtful") outMates += 1;
      }
      const boost = Math.min(params.teammateCap, params.teammateOut ** outMates);
      const scale = factor * boost;
      const why = [ownStatus ? `own: ${ownStatus.toLowerCase()}` : null, outMates ? `${outMates} teammate${outMates === 1 ? "" : "s"} out` : null].filter(Boolean).join("; ") || "no listing";
      if (scale === 1) {
        out.set(row.ticker, { oursInj: row.ours, injAt: at, injWhy: why });
        continue;
      }
      const base = propChance(history, row.threshold, PROP_INFO[row.stat].cv);
      const moved = propChance(history.map((x) => x * scale), row.threshold, PROP_INFO[row.stat].cv);
      if (base == null || moved == null) continue;
      const shift = logit(recalibrate(moved, cal)) - logit(recalibrate(base, cal));
      const p = clamp(1 / (1 + Math.exp(-(logit(clamp(row.ours)) + shift))));
      out.set(row.ticker, { oursInj: Math.round(p * 1e6) / 1e6, injAt: at, injWhy: why });
    }
  }
  return out;
}
