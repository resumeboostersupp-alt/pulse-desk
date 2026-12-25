// models3 (owner YES 2026-12-25, item B): weak4's Props injury challenger written again after the game day's
// pre-kickoff injury read (register 2026-12-25-models3-props-injury-late-forward, version inj-props-late-v1). The
// rule, factors and matching are weak4's frozen inj-props-v1 (src/lib/weak4/props-injury.ts, challengers-params.ts),
// unchanged; only WHEN it is written moves: once per game day, after the read of 2026-12-25-models2-injury-report-
// pre-kickoff-read found the file, for every Props line of that day whose game is more than an hour from kickoff. Its
// inputs are the stored Props board's own chance, the season record and the stored report; the exchange price is
// never read. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { injuryChallenger, type InjGame, type InjReport, type InjSeason } from "../weak4/props-injury.ts";
import type { Calibration } from "../props.ts";
import { models3Params } from "./params.ts";

const P = models3Params.propsLate;

/** What the late write reads of the stored Props board (props.functions.ts PropBoard, kv page:props). */
export type LateBoardGame = { key: string; day: string; label: string; when: string | null; rows: Array<{ player: string; team: string; stat: string; threshold: number; ours: number | null; ticker: string; closes: string | null }> };
export type LateRead = { kind: "core" | "pre-kickoff"; at: number } | null;
export type LateRow = { ticker: string; due: string; oursLate: number; detail: Record<string, unknown> };
export type LatePlan = { day: string | null; rows: LateRow[]; why: string | null };

/** New York calendar date (YYYY-MM-DD) of an instant. */
export function nyDate(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/**
 * The late rows for one collector turn, or why none. `read` is the stored report's read (nfl-injury.server.ts
 * reportReadOf); `kickoff` the first kickoff the pre-kickoff read was made for; `boardAt` when the stored Props board
 * was read. Speaks only when the stored report came from that game day's pre-kickoff read, the read and the board
 * were made at or before now, and only for games of that New York day more than `freezeMs` before their kickoff.
 */
export function lateRows(games: LateBoardGame[], boardAt: number | null, season: InjSeason, report: InjReport, read: LateRead, kickoff: number | null, cal: Calibration, now: number): LatePlan {
  if (!read || read.kind !== "pre-kickoff" || kickoff == null) return { day: null, rows: [], why: "no pre-kickoff read stored" };
  const day = nyDate(kickoff);
  if (nyDate(read.at) !== day || !(read.at <= now)) return { day, rows: [], why: "the pre-kickoff read is not this game day's" };
  if (boardAt == null || !(boardAt <= now)) return { day, rows: [], why: "no Props board stored" };
  const open = games.filter((g) => g.when != null && Number.isFinite(Date.parse(g.when)) && nyDate(Date.parse(g.when)) === day && Date.parse(g.when) - P.freezeMs > now);
  if (!open.length) return { day, rows: [], why: "no game of the day before its freeze" };
  const asInj: InjGame[] = open.map((g) => ({ key: g.key, rows: g.rows.map((r) => ({ player: r.player, team: r.team, stat: r.stat as InjGame["rows"][number]["stat"], threshold: r.threshold, ours: r.ours, ticker: r.ticker })) }));
  const out = injuryChallenger(asInj, season, report, read.at, cal);
  const rows: LateRow[] = [];
  for (const g of open) {
    for (const r of g.rows) {
      const x = out.get(r.ticker);
      if (!x || r.ours == null || !r.closes || !Number.isFinite(Date.parse(r.closes))) continue;
      rows.push({
        ticker: r.ticker,
        due: new Date(Date.parse(r.closes) + 2 * 3600_000).toISOString(),
        oursLate: x.oursInj,
        detail: { v: P.version, registerId: P.registerId, group: "Props", game: g.label, kickoff: g.when, label: `${r.player} ${r.threshold}+ ${r.stat}`, ours: r.ours, oursLate: x.oursInj, injWhy: x.injWhy, injAt: x.injAt, reportRead: { kind: read.kind, at: new Date(read.at).toISOString() }, boardAt: new Date(boardAt).toISOString(), changed: Math.abs(x.oursInj - r.ours) >= P.minDiff },
      });
    }
  }
  return { day, rows, why: rows.length ? null : "no line with a usable report" };
}
