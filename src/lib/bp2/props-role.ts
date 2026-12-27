// bp2 (beat the price, round 2 of 30, 2026-12-26): the Props challenger props-role-v1 (register
// 2026-12-26-bp2-props-role-forward). bp1 found 94.5% of the Props gap to the price in the rows where the price is 0.12
// or more above ours: the price sees a bigger role than the player's own past yards show. This moves the site's own
// chance by the player's ROLE, read from what the site already stores:
//   volume v   = carries (rushing yards) or targets (receiving yards, receptions), per game, from the season record;
//   S          = his season share of the team's v (sum of his v / sum of the team's v, his games for the team);
//   R          = the same over his last 3 games for the team;
//   share-out  = same-position teammates with a line in one of the team's last 2 games who are listed Out or Doubtful
//                on the stored report (narrowed per team as inj-props-v2 does) or on the reserve list: rho x their recent
//                share x R / (the active same-position recent shares);
//   E          = w x R + (1 - w) x S + share-out;  r = E / S, held to [minRatio, maxRatio];
// and the stored chance is moved on the log-odds scale by what scaling his past games by r does to propChance with the
// stored calibration (weak4's mechanism), so r = 1 gives exactly the stored chance. Silent (oursRole null, with why)
// when there is no own chance, under 3 games for the team, no volume, or the player himself is listed out (left to
// the injury versions). The exchange price, sportsbook lines and game-line points are never read. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { nameKey } from "../odds.ts";
import { PROP_INFO, propChance, recalibrate, statOf, type Calibration, type PropStat } from "../props.ts";
import type { Line } from "../nfl-model.ts";
import { spellingsOneWay } from "../team-spellings.ts";
import { teamWeekReport } from "../models5/team-week.ts";
import type { InjReport } from "../weak4/props-injury.ts";
import { bp2Params } from "./params.ts";

type P = (typeof bp2Params)["role"];
const P0: P = bp2Params.role;

export type RoleLine = Line;
export type RoleSeason = { pos: Record<string, string>; reserve?: Record<string, { team: string; name: string }>; games: Array<{ week: number; lines: RoleLine[] }> };
export type RoleRow = { player: string; team: string; stat: PropStat; threshold: number; ours: number | null; ticker: string };
export type RoleGame = { key: string; rows: RoleRow[] };
export type RoleSpoke = { oursRole: number; roleWhy: string; roleRatio: number; roleSeason: number; roleRecent: number; roleOut: number; roleAt: string | null; /** Only with the Questionable option (bp8 props-role-q-v1): Questionable teammates handed out. */ roleQMates?: number };
export type RoleSilent = { oursRole: null; roleWhy: string };
export type RoleOut = RoleSpoke | RoleSilent;

const logit = (p: number) => Math.log(p / (1 - p));
const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const vol = (l: RoleLine, stat: PropStat) => (stat === "rush" ? l.ra : l.tgt) || 0;
const listedOut = (s: string) => /^(out|doubt)/i.test(s.trim());
const listedQ = (s: string) => /^quest/i.test(s.trim());
const sameTeam = (a: string, b: string) => a === b || spellingsOneWay(a).some((x) => spellingsOneWay(b).includes(x));

type TeamGame = { week: number; teamV: number; v: Map<string, number> };

/** The team's games in the season record, most recent first, with the team's volume and each player's. */
export function teamGames(season: Pick<RoleSeason, "games">, team: string, stat: PropStat): TeamGame[] {
  const out: TeamGame[] = [];
  for (const g of season.games) {
    const lines = g.lines.filter((l) => l.team === team);
    if (!lines.length) continue;
    const v = new Map<string, number>();
    for (const l of lines) v.set(l.pid || `name:${nameKey(l.name)}`, (v.get(l.pid || `name:${nameKey(l.name)}`) ?? 0) + vol(l, stat));
    out.push({ week: g.week, teamV: [...v.values()].reduce((a, b) => a + b, 0), v });
  }
  return out.sort((a, b) => b.week - a.week);
}

/** Share of the team's volume over a player's games for the team (most recent first), at most `last` of them. */
export function shareOver(tg: TeamGame[], pid: string, last = Infinity): { share: number; games: number } | null {
  const mine = tg.filter((g) => g.v.has(pid) && g.teamV > 0).slice(0, last);
  if (!mine.length) return null;
  const num = mine.reduce((s, g) => s + (g.v.get(pid) ?? 0), 0);
  const den = mine.reduce((s, g) => s + g.teamV, 0);
  return { share: num / den, games: mine.length };
}

/** The one player id a board name stands for (as props.ts logFor picks it), or null. */
export function pidFor(season: Pick<RoleSeason, "games">, name: string, teams: string): string | null {
  const latest = new Map<string, { week: number; team: string }>();
  for (const g of season.games) for (const l of g.lines) {
    if (nameKey(l.name) !== nameKey(name)) continue;
    const id = l.pid || `name:${nameKey(l.name)}`;
    const was = latest.get(id);
    if (!was || g.week >= was.week) latest.set(id, { week: g.week, team: l.team });
  }
  const ids = [...latest.keys()];
  if (ids.length === 1) return ids[0];
  const playing = ids.filter((id) => spellingsOneWay(latest.get(id)!.team).some((t) => teams.startsWith(t) || teams.endsWith(t)));
  return playing.length === 1 ? playing[0] : null;
}

/**
 * props-role-v1's chance per ticker (every board row with a stored chance gets an entry: a chance or the reason it is
 * silent). `report` is the stored injury report as kept (narrowed here per team, inj-props-v2's rule); `injAt` its
 * read time, or null when none is stored at or before the write (the share-out term is then 0).
 * `questionable` (bp8, props-role-q-v1 only): a same-position teammate listed Questionable adds q x his recent share to
 * the freed share and (1 - q) x it to the active share; null (props-role-v1) leaves him active, exactly as before.
 */
export function roleChallenger(games: RoleGame[], season: RoleSeason, report: InjReport, injAt: number | null, cal: Calibration, params: P = P0, questionable: { q: number } | null = null): Map<string, RoleOut> {
  const out = new Map<string, RoleOut>();
  const current = injAt == null ? [] : teamWeekReport(season, report);
  const listing = (team: string, name: string) => current.find((r) => sameTeam(r.team, team) && nameKey(r.name) === nameKey(name))?.status ?? "";
  const reserved = (team: string, name: string) => Object.values(season.reserve ?? {}).some((r) => sameTeam(r.team, team) && nameKey(r.name) === nameKey(name));
  const nameOf = new Map<string, string>();
  for (const g of season.games) for (const l of g.lines) nameOf.set(l.pid || `name:${nameKey(l.name)}`, l.name);
  const at = injAt == null ? null : new Date(injAt).toISOString();
  const cache = new Map<string, TeamGame[]>();
  for (const game of games) {
    const teams = game.key.split("|")[1] ?? "";
    for (const row of game.rows) {
      if (row.ours == null) { out.set(row.ticker, { oursRole: null, roleWhy: "no own chance" }); continue; }
      if (!row.team) { out.set(row.ticker, { oursRole: null, roleWhy: "no team" }); continue; }
      const pid = pidFor(season, row.player, teams);
      if (!pid) { out.set(row.ticker, { oursRole: null, roleWhy: "player not matched in the season record" }); continue; }
      if (reserved(row.team, row.player) || listedOut(listing(row.team, row.player))) { out.set(row.ticker, { oursRole: null, roleWhy: "own listing: left to the injury versions" }); continue; }
      const key = `${row.team}|${row.stat}`;
      const tg = cache.get(key) ?? teamGames(season, row.team, row.stat);
      cache.set(key, tg);
      const seasonShare = shareOver(tg, pid);
      if (!seasonShare || seasonShare.games < params.minGames) { out.set(row.ticker, { oursRole: null, roleWhy: `fewer than ${params.minGames} games for the team` }); continue; }
      const S = seasonShare.share;
      if (!(S > 0)) { out.set(row.ticker, { oursRole: null, roleWhy: `no ${row.stat === "rush" ? "carries" : "targets"} for the team` }); continue; }
      const R = shareOver(tg, pid, params.recentGames)!.share;
      // The share-out: same-position teammates of the team's last games, listed out this week.
      let freed = 0;
      let active = R;
      let outMates = 0;
      let qMates = 0;
      const pos = season.pos[pid];
      if (pos && injAt != null) {
        const mates = new Set<string>();
        for (const g of tg.slice(0, params.shareOutGames)) for (const id of g.v.keys()) if (id !== pid && season.pos[id] === pos) mates.add(id);
        for (const id of mates) {
          const share = shareOver(tg, id, params.recentGames)?.share ?? 0;
          const name = nameOf.get(id) ?? "";
          if (reserved(row.team, name) || listedOut(listing(row.team, name))) {
            freed += share;
            outMates += share > 0 ? 1 : 0;
          } else if (questionable && listedQ(listing(row.team, name))) {
            freed += questionable.q * share;
            active += (1 - questionable.q) * share;
            qMates += share > 0 ? 1 : 0;
          } else active += share;
        }
      }
      const bonus = freed > 0 && active > 0 ? (params.rho * freed * R) / active : 0;
      const E = params.w * R + (1 - params.w) * S + bonus;
      const raw = E / S;
      const ratio = Math.min(params.maxRatio, Math.max(params.minRatio, raw));
      const why = [
        raw > params.maxRatio || raw < params.minRatio ? "ratio held" : null,
        outMates ? `${outMates} teammate${outMates === 1 ? "" : "s"} out` : null,
        qMates ? `${qMates} teammate${qMates === 1 ? "" : "s"} questionable` : null,
        injAt == null ? "no report stored" : null,
        `recent ${R >= S ? "at or above" : "below"} season share`,
      ].filter(Boolean).join("; ");
      const fields = { roleRatio: r6(ratio), roleSeason: r6(S), roleRecent: r6(R), roleOut: r6(bonus), roleAt: at, ...(questionable ? { roleQMates: qMates } : {}) };
      if (ratio === 1) { out.set(row.ticker, { oursRole: row.ours, roleWhy: why, ...fields }); continue; }
      const history = season.games
        .slice()
        .sort((a, b) => a.week - b.week)
        .flatMap((g) => g.lines.filter((l) => (l.pid || `name:${nameKey(l.name)}`) === pid).map((l) => statOf(l, row.stat)));
      const base = propChance(history, row.threshold, PROP_INFO[row.stat].cv);
      const moved = propChance(history.map((x) => x * ratio), row.threshold, PROP_INFO[row.stat].cv);
      if (base == null || moved == null) { out.set(row.ticker, { oursRole: null, roleWhy: "fewer than 3 past games" }); continue; }
      const shift = logit(recalibrate(moved, cal)) - logit(recalibrate(base, cal));
      const p = clampP(1 / (1 + Math.exp(-(logit(clampP(row.ours)) + shift))));
      out.set(row.ticker, { oursRole: r6(p), roleWhy: why, ...fields });
    }
  }
  return out;
}

/** The daily crowd row's props-role-v1 fields: the chance (or null) and why; always the version. */
export function roleFields(m: ReadonlyMap<string, RoleOut>, ticker: string): RoleOut & { roleV: string } | { oursRole: null; roleWhy: string; roleV: string } {
  return { ...(m.get(ticker) ?? { oursRole: null, roleWhy: "not on the role read" }), roleV: P0.version };
}
