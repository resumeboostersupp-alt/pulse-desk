// models5 (register 2026-12-25-models5-props-injury-team-week-forward, version inj-props-late-v2): models3's late
// write (inj-props-late-v1: once per game day, after the pre-kickoff injury read, before each game's one-hour freeze)
// with inj-props-v2's week test (team-week.ts). models3's lateRows is called as it is, on the narrowed report with the
// league-wide test made a no-op; each row then names this version. inj-props-late-v1's rows and kind are untouched.
// Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { lateRows, type LateBoardGame, type LatePlan, type LateRead } from "../models3/props-late.ts";
import type { InjReport, InjSeason } from "../weak4/props-injury.ts";
import type { Calibration } from "../props.ts";
import { teamWeekReport } from "./team-week.ts";
import { models5Params } from "./params.ts";

const P = models5Params.propsInjTeamWeek;

export function lateRowsTeamWeek(games: LateBoardGame[], boardAt: number | null, season: InjSeason, report: InjReport, read: LateRead, kickoff: number | null, cal: Calibration, now: number): LatePlan {
  const plan = lateRows(games, boardAt, { ...season, throughWeek: -1 }, teamWeekReport(season, report), read, kickoff, cal, now);
  return { ...plan, rows: plan.rows.map((r) => ({ ...r, detail: { ...r.detail, v: P.lateVersion, registerId: P.registerId, baseVersion: P.version } })) };
}
