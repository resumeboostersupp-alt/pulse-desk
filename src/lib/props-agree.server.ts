// The forward record of register entry 2026-12-07-props-usage-matchup-forward (version agree-v1). Runs inside the
// existing collector pass, at most once an hour (kv "props-agree-turn").
//
// Each turn, for every NFL game on the exchange's props board kicking off between 1 and 26 hours from now, one row
// per player and stat (the exchange's near-even rung, as the props page shows it) goes to the `estimates` table, kind
// "props-agree", slot "unit": the exchange's mid, and the frozen rule's side (agreeSide in props-context.ts) from the
// stored nflverse usage and defense figures. A unit's row is overwritten by each turn until one hour before kickoff
// and never after, so the kept quote is the last read at least an hour before the game. Every row is kept, agreeing or
// not (the placebo draws from all of them).
//
// Grading reads the exchange's own settlement for the written ticker from six hours after kickoff, at most 40
// tickers a run; a ticker unsettled 14 days after its game is closed as "unsettled" and never scored.
//
// Outside requests: none of its own. The board is the props page's own read of Kalshi (props.functions loadProps,
// kept ten minutes); the usage figures are the player-usage loader's stored copy (kv "nflverse-props").
import { AGREE_REGISTER_ID, AGREE_VERSION, playerContext, SHARE_FOR } from "./props-context.ts";
import { rowContext, type BoardGame } from "./props-rows.ts";
import type { PropsUsage } from "./outside/nflverse-props.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const AGREE_KIND = "props-agree";
export const AGREE_TURN_KEY = "props-agree-turn";
export const MIN_HOURS = 1;
export const MAX_HOURS = 26;
/** Week 14 onward: no game that kicks off before this is written (week 13 ends with the Monday game of 2026-12-07). */
export const AGREE_FROM = Date.parse("2026-12-08T12:00:00Z");

export type AgreeUnit = {
  subject: string;
  dueAt: string;
  crowd: number;
  detail: Record<string, unknown>;
};

/**
 * The units one turn writes, from the board and the stored usage. Pure. Only games with a kickoff time between
 * MIN_HOURS and MAX_HOURS away and not before AGREE_FROM; rows without a usable mid are left out.
 */
export function agreeUnits(games: BoardGame[], usage: PropsUsage, usageWeek: number | null, now: number): AgreeUnit[] {
  const players = usage.players.map((p) => playerContext(p, null, []));
  const view = { players, defence: usage.defence.cells, defenceTeams: usage.defence.teams, games: [], book: [] };
  const out: AgreeUnit[] = [];
  for (const game of games) {
    const kickoff = game.when ? Date.parse(game.when) : NaN;
    if (!Number.isFinite(kickoff) || kickoff < AGREE_FROM) continue;
    const hours = (kickoff - now) / 3600_000;
    if (hours < MIN_HOURS || hours > MAX_HOURS) continue;
    for (const row of game.rows) {
      if (!(row.crowd > 0 && row.crowd < 1)) continue;
      const ctx = rowContext(row, game, view);
      const share = ctx.player ? ctx.player[SHARE_FOR[row.stat]] : null;
      out.push({
        subject: `${game.key}|${row.stat}|${ctx.player?.key ?? row.player.toLowerCase()}`,
        dueAt: new Date(kickoff + 6 * 3600_000).toISOString(),
        crowd: row.crowd,
        detail: {
          registerId: AGREE_REGISTER_ID,
          version: AGREE_VERSION,
          ticker: row.ticker,
          player: row.player,
          team: ctx.team,
          opp: ctx.opp,
          pos: ctx.player?.pos ?? null,
          stat: row.stat,
          threshold: row.threshold,
          crowd: row.crowd,
          side: ctx.side,
          games: ctx.player?.games ?? null,
          last3: share?.last3 ?? null,
          season: share?.season ?? null,
          rank: ctx.matchup?.rank ?? null,
          defGames: ctx.matchup?.games ?? null,
          teams: usage.defence.teams,
          usageWeek,
          defThrough: usage.defence.throughWeek,
          game: game.label,
          kickoff: new Date(kickoff).toISOString(),
          hoursBefore: Math.round(hours * 100) / 100,
          readAt: new Date(now).toISOString(),
        },
      });
    }
  }
  return out;
}

async function upsert(sql: Sql, units: AgreeUnit[], now: number): Promise<number> {
  let written = 0;
  for (let i = 0; i < units.length; i += 80) {
    const chunk = units.slice(i, i + 80);
    const values = chunk.map((_, r) => `($${r * 5 + 1},$${r * 5 + 2},'unit',$${r * 5 + 3}::timestamptz,$${r * 5 + 4}::float8,$${r * 5 + 5}::jsonb)`).join(",");
    const params = [...chunk.flatMap((u) => [AGREE_KIND, u.subject, u.dueAt, u.crowd, JSON.stringify(u.detail)]), new Date(now).toISOString()];
    const at = `$${chunk.length * 5 + 1}::timestamptz`;
    // A unit is frozen from one hour before kickoff: later turns leave it as it was.
    const rows = await sql.query<{ id: number }>(
      `insert into estimates (kind, subject, slot, due_at, quoted, detail) values ${values}
       on conflict (kind, subject, slot) do update set quoted = excluded.quoted, detail = excluded.detail, due_at = excluded.due_at, made_at = ${at}
       where estimates.graded_at is null and (estimates.detail->>'kickoff')::timestamptz > ${at} + interval '1 hour'
       returning id`,
      params,
    );
    written += rows.length;
  }
  return written;
}

export type AgreeDeps = { board?: () => Promise<{ games: BoardGame[] }>; force?: boolean };

/** One collector step. Never throws; returns a short note. */
export async function collectPropsAgree(sql: Sql, now = Date.now(), deps: AgreeDeps = {}): Promise<string> {
  try {
    if (!deps.force) {
      const turn = await sql.query(`insert into kv (key, value, at) values ('${AGREE_TURN_KEY}', 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < now() - interval '55 minutes' returning key`);
      if (!turn.length) return "props agree waits its turn";
    }
    const { readPropsUsage } = await import("@/lib/nflverse-usage.server");
    const stored = await readPropsUsage(sql);
    if (!stored.usage) return "props agree waits for the stored nflverse usage figures";
    const board = deps.board ? await deps.board() : await (await import("@/lib/props.functions")).loadProps();
    const units = agreeUnits(board.games as BoardGame[], stored.usage, stored.week, now);
    if (!units.length) return "props agree nothing due (no game on the board 1 to 26 hours away)";
    const written = await upsert(sql, units, now);
    const agree = units.filter((u) => u.detail.side != null).length;
    return `props agree wrote ${written} of ${units.length} units (${agree} where usage and matchup agree)`;
  } catch (error) {
    return `props agree failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

/**
 * Grading: each written ticker's settlement from the exchange, read from six hours after kickoff. bets12
 * (kalshi-grade-pace.ts): a unit asked within the hour waits, and Kalshi's own wait signal ends the run's asking as a
 * step cut short, not a failure.
 */
export async function gradePropsAgree(sql: Sql, deps: { kalshi?: (path: string) => Promise<unknown>; now?: number } = {}, limit = 40): Promise<string> {
  try {
    const now = deps.now ?? Date.now();
    const { askedBefore, kalshiWaitReason, partialNote, readSettlements } = await import("./kalshi-grade-pace.ts");
    const open = await sql<{ id: number; ticker: string; due_at: string }>`
      select id, detail->>'ticker' as ticker, due_at::text as due_at from estimates
      where kind = ${AGREE_KIND} and graded_at is null and due_at < ${new Date(now).toISOString()}::timestamptz
        and (outcome->>'checkedAt' is null or (outcome->>'checkedAt')::timestamptz < ${askedBefore(now)}::timestamptz)
      order by outcome->>'checkedAt' nulls first, due_at limit ${limit}`;
    if (!open.length) return "props agree graded 0 (nothing due)";
    const get = deps.kalshi ?? (async (path: string) => (await import("@/lib/odds.functions")).kalshi(path, "grading"));
    // audit13: every due ticker in lists of 60 (kalshi-grade-pace.ts readSettlements), not one request each.
    // weak5: one shared grading wait (kalshi-grade-pace.ts): the real reader follows a wait another grader met this run.
    const read = await readSettlements(get, open.map((row) => row.ticker).filter(Boolean), Infinity, Date.now, { step: "grade props agree", follow: !deps.kalshi });
    let graded = 0;
    for (const row of open) {
      if (!row.ticker || !read.asked.has(row.ticker)) continue;
      const market = read.markets.get(row.ticker);
      const result = String(market?.result ?? "");
      const settled = result === "yes" || result === "no";
      const stale = now - Date.parse(row.due_at) > 14 * 86400_000;
      if (!settled && !stale) {
        await sql`update estimates set outcome = ${JSON.stringify({ result: null, checkedAt: new Date(now).toISOString() })}::jsonb where id = ${row.id}`;
        continue;
      }
      const outcome = JSON.stringify({ result: settled ? result : "unsettled", status: market?.status ?? null });
      await sql`update estimates set graded_at = ${new Date(now).toISOString()}::timestamptz, hit = ${settled ? result === "yes" : null}, outcome = ${outcome}::jsonb where id = ${row.id}`;
      graded += 1;
    }
    if (read.error != null) {
      const wait = kalshiWaitReason(read.error);
      if (wait) return partialNote("props agree", graded, wait);
      throw read.error;
    }
    return `props agree graded ${graded}`;
  } catch (error) {
    return `props agree grading failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

export type AgreeTally = { units: number; agree: number; up: number; down: number; graded: number; gradedAgree: number; firstKickoff: string | null };

/** Counts for the page. Reads the site's own store only. */
export async function agreeTally(sql: Sql): Promise<AgreeTally> {
  const [r] = await sql<{ units: number; agree: number; up: number; down: number; graded: number; graded_agree: number; first: string | null }>`
    select count(*)::int as units,
      count(*) filter (where detail->>'side' is not null)::int as agree,
      count(*) filter (where detail->>'side' = 'up')::int as up,
      count(*) filter (where detail->>'side' = 'down')::int as down,
      count(*) filter (where graded_at is not null)::int as graded,
      count(*) filter (where graded_at is not null and hit is not null and detail->>'side' is not null)::int as graded_agree,
      min(detail->>'kickoff') as first
    from estimates where kind = ${AGREE_KIND}`;
  return { units: Number(r?.units ?? 0), agree: Number(r?.agree ?? 0), up: Number(r?.up ?? 0), down: Number(r?.down ?? 0), graded: Number(r?.graded ?? 0), gradedAgree: Number(r?.graded_agree ?? 0), firstKickoff: r?.first ?? null };
}
