// models5 (register 2026-12-25-models5-props-injury-team-week-forward, version inj-props-v2): weak4's Props injury
// challenger with one change, the test of which stored injury report is "the week being played". inj-props-v1 keeps a
// report when its week is at or after the season record's throughWeek + 1, a league-wide week. While the record was
// frozen at week 12 (until 2026-12-20) that held every week's report; with the record current (nfl2, read by every
// Props row since 2026-12-21) throughWeek becomes the week being played as soon as its first game (Thursday) is in,
// so from then to the next week's report every listing is dropped and inj-props-v1 is silent on the weekend's games
// (stored rows: 0 of 16 Props rows written 2026-12-25 06:31Z to 11:33Z carry oursInj, against 393 of 411 at 00Z).
// inj-props-v2 keeps a report when its week is after the last week THAT TEAM has a finished game in the season record.
// The factors, matching, propChance and calibration are weak4's, unchanged (weak4/props-injury.ts injuryChallenger is
// called as it is, with the report already narrowed and the league-wide test made a no-op). Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { injuryChallenger, type InjGame, type InjOut, type InjReport, type InjSeason } from "../weak4/props-injury.ts";
import type { Calibration } from "../props.ts";
import { TEAM_SPELLING_PAIRS } from "../team-spellings.ts";
import { models5Params } from "./params.ts";

const V2 = models5Params.propsInjTeamWeek.version;

/** One spelling per team: the scoreboard's and the exchange's two spellings of a team are the same team here. */
export function teamKey(team: string): string {
  const t = team.trim().toUpperCase();
  for (const pair of TEAM_SPELLING_PAIRS) if (pair.includes(t)) return pair[0];
  return t;
}

/** Each team's last week with a finished game in the season record (a team with none: absent). */
export function lastWeekByTeam(season: Pick<InjSeason, "games">): Map<string, number> {
  const out = new Map<string, number>();
  for (const game of season.games) {
    for (const team of new Set(game.lines.map((l) => teamKey(l.team)))) {
      if (game.week > (out.get(team) ?? 0)) out.set(team, game.week);
    }
  }
  return out;
}

/** The report lines of the week each team is about to play: week after that team's last finished week. */
export function teamWeekReport(season: Pick<InjSeason, "games">, report: InjReport): InjReport {
  const last = lastWeekByTeam(season);
  return report.filter((r) => r.week > (last.get(teamKey(r.team)) ?? 0));
}

/** inj-props-v2: weak4's rule on the narrowed report; the league-wide week test no longer drops anything. */
export function injuryChallengerTeamWeek(games: InjGame[], season: InjSeason, report: InjReport, injAt: number | null, cal: Calibration): Map<string, InjOut> {
  return injuryChallenger(games, { ...season, throughWeek: -1 }, teamWeekReport(season, report), injAt, cal);
}

/** The daily crowd row's inj-props-v2 fields: the chance, its listing and read time, or null; always the version. */
export function inj2Fields(m: ReadonlyMap<string, InjOut>, ticker: string): { oursInj2: number | null; inj2Why?: string; inj2At?: string; inj2V: string } {
  const x = m.get(ticker);
  return x ? { oursInj2: x.oursInj, inj2Why: x.injWhy, inj2At: x.injAt, inj2V: V2 } : { oursInj2: null, inj2V: V2 };
}
