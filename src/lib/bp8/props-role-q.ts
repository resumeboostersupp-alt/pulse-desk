// bp8 (beat the price, round 8 of 40, 2026-12-27): the Props challenger props-role-q-v1 (register
// 2026-12-27-bp8-props-role-questionable-forward). props-role-v1 (bp2/props-role.ts) hands a teammate's share out only
// when he is listed Out or Doubtful (or on the reserve list), so a Questionable starter is read as playing; nflverse's
// 2024 and 2025 reports say a Questionable skill player who held a share sat 39% of the time (research/bp8). This is
// v1 with that one change: a Questionable same-position teammate's recent share is handed out at q = 0.39 (and kept
// active at 1 - q). Same inputs as v1, as stored at the write; the price is never read. On a row with no Questionable
// teammate the chance equals v1's exactly. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { roleChallenger, type RoleGame, type RoleOut, type RoleSeason } from "../bp2/props-role.ts";
import type { Calibration } from "../props.ts";
import type { InjReport } from "../weak4/props-injury.ts";
import { bp8Params } from "./params.ts";

const P = bp8Params.roleQ;

export type RoleQOut =
  | { oursRoleQ: number; roleQWhy: string; roleQMates: number; roleQOut: number; roleQRatio: number }
  | { oursRoleQ: null; roleQWhy: string };

/** props-role-q-v1's chance per ticker: v1's read with the Questionable option, renamed to its own fields. */
export function roleQChallenger(games: RoleGame[], season: RoleSeason, report: InjReport, injAt: number | null, cal: Calibration, q: number = P.q): Map<string, RoleQOut> {
  const out = new Map<string, RoleQOut>();
  for (const [ticker, r] of roleChallenger(games, season, report, injAt, cal, undefined, { q }) as Map<string, RoleOut>) {
    if (r.oursRole == null) out.set(ticker, { oursRoleQ: null, roleQWhy: r.roleWhy });
    else out.set(ticker, { oursRoleQ: r.oursRole, roleQWhy: r.roleWhy, roleQMates: "roleQMates" in r ? r.roleQMates ?? 0 : 0, roleQOut: r.roleOut, roleQRatio: r.roleRatio });
  }
  return out;
}

/** The daily crowd row's props-role-q-v1 fields: the chance (or null) and why; always the version. */
export function roleQFields(m: ReadonlyMap<string, RoleQOut>, ticker: string): RoleQOut & { roleQV: string } {
  return { ...(m.get(ticker) ?? { oursRoleQ: null, roleQWhy: "not on the role read" }), roleQV: P.version };
}
