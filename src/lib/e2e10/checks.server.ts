// e2e10: read-only checks, through GET /api/collect?only=audit1&family=e2e10&step=<step> (cron secret; run by a person
// inside the database window). Store reads only, nothing written, no outside request.
//   step=props-trace[&days=N]  the Props ledger rows of the last N days (default 7, at most 30) traced end to end
//                              (e2e10/props-trace.ts): each row's kickoff from the season copy's games and the NFL
//                              desk's week, Kalshi's close against kickoff, hours before the write to the close and to
//                              kickoff, due days against game days, the site's own chance worked again from the season
//                              copy the row read, and the kept Props board (kv page:props) worked again the same way.
//                              The expected answers of 2026-12-26-e2e10-props-hours-to-kickoff.
// Columns read: subject, slot, made_at, due_at, quoted and detail's ours, label, hoursLeft, seasonAt, priceAt,
// kickoffAt and hoursToKickoff only. Never an outcome (hit), never a forward challenger's field, never another kind.
import type { Sql } from "../db.ts";
import { traceBoard, traceProps, type BoardTraceRow, type SchedGame, type TraceRow } from "./props-trace.ts";

const asJson = <T,>(v: unknown): T | null => {
  if (v == null) return null;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};
const num = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

type BoardKept = { at?: number; data?: { readAt?: string; seasonBuiltAt?: string; games?: Array<{ when: string | null; rows: Array<{ ticker: string; player: string; stat: string; threshold: number; crowd: number; ours: number | null }> }> } };
type CoreKept = { data?: { matchups?: Array<{ kickoff: number | null; home: { team: string }; away: { team: string } }> } };

export async function propsTrace(sql: Sql, days: number, now = Date.now()): Promise<unknown> {
  const [{ loadNflSeason }, { propsResults }] = await Promise.all([import("../nfl-season.server.ts"), import("../props-results.ts")]);
  const season = await loadNflSeason({ sql, now }).catch(() => null);
  const since = new Date(now - days * 86400_000).toISOString().slice(0, 10);
  const raw = await sql<{ subject: string; slot: string; made_at: string; due_at: string; quoted: number | null; ours: string | null; label: string | null; hours_left: string | null; season_at: string | null; price_at: string | null; kickoff_at: string | null; to_kickoff: string | null }>`
    select subject, slot::text as slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made_at, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due_at, quoted,
      detail->>'ours' as ours, detail->>'label' as label, detail->>'hoursLeft' as hours_left, detail->>'seasonAt' as season_at, detail->>'priceAt' as price_at,
      detail->>'kickoffAt' as kickoff_at, detail->>'hoursToKickoff' as to_kickoff
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and slot >= ${since} order by made_at`;
  const rows: TraceRow[] = raw.map((r) => ({ subject: r.subject, slot: r.slot, madeAt: r.made_at, dueAt: r.due_at, quoted: num(r.quoted), ours: num(r.ours), label: r.label, hoursLeft: num(r.hours_left), seasonAt: r.season_at, priceAt: r.price_at }));
  // The kickoff of every game: the season copy's finished games, and the NFL desk's week for the games to come.
  const [core] = await sql<{ value: unknown }>`select value from kv where key = 'nfl-desk-core'`;
  const week = asJson<CoreKept>(core?.value)?.data?.matchups ?? [];
  const schedule: SchedGame[] = [
    ...(season?.games ?? []).map((g) => ({ away: g.away, home: g.home, kickoff: g.kickoff ? Date.parse(g.kickoff) : null })),
    ...week.map((m) => ({ away: m.away.team, home: m.home.team, kickoff: m.kickoff })),
  ];
  const trace = traceProps(rows, schedule, season ? { builtAt: season.builtAt, games: season.games } : null, propsResults.calibration);
  // Rows written since the writer stores kickoffAt: its own hours to kickoff against hoursLeft.
  const stamped = raw.filter((r) => r.kickoff_at != null);
  const stampGap: Record<string, number> = {};
  for (const r of stamped) {
    const hl = num(r.hours_left);
    const tk = num(r.to_kickoff);
    if (hl != null && tk != null) stampGap[String(hl - tk)] = (stampGap[String(hl - tk)] ?? 0) + 1;
  }
  // The kept board (what the page shows): its rows worked again when it read the same season copy as now.
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = 'page:props'`;
  const board = asJson<BoardKept>(kept?.value)?.data ?? null;
  const boardRows: BoardTraceRow[] = (board?.games ?? []).flatMap((g) => g.rows.map((r) => ({ ticker: r.ticker, player: r.player, stat: r.stat as BoardTraceRow["stat"], threshold: r.threshold, crowd: r.crowd, ours: r.ours })));
  const sameSeason = !!season && board?.seasonBuiltAt === season.builtAt;
  const boardTrace = traceBoard(boardRows, sameSeason ? season : null, propsResults.calibration);
  // The board's prices against the newest ledger rows written from it (same read time).
  const byTicker = new Map(boardRows.map((r) => [r.ticker, r.crowd]));
  const fromBoard = rows.filter((r) => board?.readAt && r.priceAt === board.readAt);
  const priceSame = fromBoard.filter((r) => byTicker.has(r.subject) && r.quoted != null && Math.abs(byTicker.get(r.subject)! - r.quoted) < 1e-12).length;
  return {
    at: new Date(now).toISOString(),
    days,
    since,
    season: season ? { builtAt: season.builtAt, throughWeek: season.throughWeek, from: season.from, games: season.games.length, withKickoff: season.games.filter((g) => g.kickoff).length } : null,
    ...trace,
    stamped: { rows: stamped.length, hoursLeftMinusHoursToKickoff: stampGap },
    board: { readAt: board?.readAt ?? null, seasonBuiltAt: board?.seasonBuiltAt ?? null, sameSeason, rows: boardRows.length, ...boardTrace, ledgerRowsFromThisRead: fromBoard.length, ledgerPriceSame: priceSame },
    lines: [
      ...trace.lines,
      `kept board read ${board?.readAt ?? "–"}: ${boardTrace.same} of ${boardTrace.checked} rows' chance worked again the same${sameSeason ? "" : " (the board read another season copy: not checked)"}; ${priceSame} of ${fromBoard.length} ledger rows written from it carry its price`,
      `rows stamped with kickoffAt: ${stamped.length}`,
    ],
  };
}

export async function runE2e10(sql: Sql, params: URLSearchParams): Promise<unknown> {
  const step = params.get("step") ?? "";
  if (step === "props-trace") {
    const days = Math.min(30, Math.max(1, Math.floor(Number(params.get("days") ?? 7)) || 7));
    return propsTrace(sql, days);
  }
  return { ok: false, error: "step is props-trace" };
}
