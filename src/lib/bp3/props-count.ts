// bp3 (beat the price, round 3 of 30, 2026-12-26): the receptions challenger props-count-v1 (register
// 2026-12-26-bp3-props-count-forward). bp1 found ours too spread out on receptions (REL 0.0163 against the price's
// 0.0022): a Normal-and-count blend on past catches is the wrong shape for a count. This writes gate-v1's frozen player
// model (src/lib/models7/props-model.ts, figures in models7/params.ts from data/props-gate-model.json) for receptions:
// recency-weighted share of the team's targets x the team's targets a game x (implied team points / league) ^ gamma x
// catches a target shrunk to the position's mean, through a negative binomial tail with the position's dispersion.
// Used read-only: nothing of the gate is changed or refitted; a gate figure hash other than the registered one makes
// this version silent. Price-free: the exchange price and sportsbook lines are never read. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { nameKey } from "../odds.ts";
import type { GameRec } from "../nfl-model.ts";
import type { PropStat } from "../props.ts";
import { buildIndex, modelChance, PRICED, type MGame, type Params, type Pos } from "../models7/props-model.ts";
import { GATE_PARAMS, GATE_PARAMS_HASH } from "../models7/params.ts";
import { teamWeekReport } from "../models5/team-week.ts";
import type { InjReport } from "../weak4/props-injury.ts";
import { spellingsOneWay } from "../team-spellings.ts";
import { matchPid, impliedFor, type StoredGameLine } from "./props-book.ts";
import { bp3Params } from "./params.ts";

export type CountSeason = { pos: Record<string, string>; reserve?: Record<string, { team: string; name: string }>; games: Array<Pick<GameRec, "id" | "week" | "home" | "away" | "lines">> };
export type CountRow = { player: string; team: string; stat: PropStat; threshold: number; ours: number | null; ticker: string };
export type CountGame = { key: string; label: string; rows: CountRow[] };
export type CountSpoke = { oursCount: number; countWhy: string; countMean: number; countShare: number; countEnv: number; countImplied: number | null };
export type CountSilent = { oursCount: null; countWhy: string };
export type CountOut = CountSpoke | CountSilent;

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const listedOut = (s: string) => /^(out|doubt)/i.test(s.trim());
const sameTeam = (a: string, b: string) => a === b || spellingsOneWay(a).some((x) => spellingsOneWay(b).includes(x));
const silent = (why: string): CountSilent => ({ oursCount: null, countWhy: why });

/**
 * props-count-v1's chance per receptions ticker (other stats get no entry). `report` is the stored injury report as
 * kept (narrowed per team here, inj-props-v2's rule), `injAt` its read time or null (then nobody is taken as out).
 */
export function countChallenger(games: CountGame[], season: CountSeason, report: InjReport, injAt: number | null, gameLines: StoredGameLine[], writeAt: number, opts: { params?: Params; hash?: string } = {}): Map<string, CountOut> {
  const out = new Map<string, CountOut>();
  const rows = games.flatMap((g) => g.rows.filter((r) => r.stat === "rec").map((r) => ({ game: g, row: r })));
  if (!rows.length) return out;
  if ((opts.hash ?? GATE_PARAMS_HASH) !== bp3Params.count.gateHash) {
    for (const { row } of rows) out.set(row.ticker, silent("gate figures changed"));
    return out;
  }
  const params = opts.params ?? GATE_PARAMS;
  const mgames: MGame[] = season.games.map((g) => ({ id: g.id, week: g.week, home: g.home, away: g.away, lines: g.lines }));
  const beforeWeek = Math.max(0, ...mgames.map((g) => g.week)) + 1;
  const ix = buildIndex(mgames, beforeWeek, "rec");
  const current = injAt == null ? [] : teamWeekReport(season, report);
  // Same-team players listed out on the narrowed report, or on the reserve list, by season-record id.
  const idsByTeamName = new Map<string, string>();
  for (const g of season.games) for (const l of g.lines) idsByTeamName.set(`${l.team}|${nameKey(l.name)}`, l.pid || `name:${nameKey(l.name)}`);
  const outByTeam = (team: string): Set<string> => {
    const ids = new Set<string>();
    for (const r of current) {
      if (!sameTeam(r.team, team) || !listedOut(r.status)) continue;
      const id = idsByTeamName.get(`${team}|${nameKey(r.name)}`);
      if (id) ids.add(id);
    }
    for (const [pid, r] of Object.entries(season.reserve ?? {})) if (sameTeam(r.team, team)) ids.add(pid);
    return ids;
  };
  const posOf = (pid: string): Pos | null => {
    const p = season.pos[pid];
    return p === "QB" || p === "RB" || p === "WR" || p === "TE" ? p : null;
  };
  for (const { game, row } of rows) {
    if (row.ours == null) { out.set(row.ticker, silent("no own chance")); continue; }
    const teams = game.key.split("|")[1] ?? "";
    const pid = matchPid(season, row.player, teams);
    if (!pid) { out.set(row.ticker, silent("player not matched in the season record")); continue; }
    const pos = posOf(pid);
    if (!pos || !PRICED.rec.includes(pos)) { out.set(row.ticker, silent(`position ${season.pos[pid] ?? "unknown"} not priced`)); continue; }
    const outPids = outByTeam(row.team);
    if (outPids.has(pid)) { out.set(row.ticker, silent("own listing: left to the injury versions")); continue; }
    const implied = impliedFor(gameLines, game.label, row.team, writeAt);
    const read = modelChance(ix, params, { pid, team: row.team, pos, stat: "rec", threshold: row.threshold, implied, outPids, posOf });
    if (read.chance == null) { out.set(row.ticker, silent(read.why)); continue; }
    out.set(row.ticker, { oursCount: r6(Math.min(0.99, Math.max(0.01, read.chance))), countWhy: read.why, countMean: r6(read.mean ?? 0), countShare: r6((read.share ?? 0) + (read.shareOut ?? 0)), countEnv: r6(read.env ?? 1), countImplied: implied });
  }
  return out;
}

/** The daily crowd row's props-count-v1 fields (receptions rows only carry a chance); always the version. */
export function countFields(m: ReadonlyMap<string, CountOut>, ticker: string, stat: PropStat): (CountOut & { countV: string }) | Record<string, never> {
  if (stat !== "rec") return {};
  return { ...(m.get(ticker) ?? silent("not on the count read")), countV: bp3Params.count.version };
}
