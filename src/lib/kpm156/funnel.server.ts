// kpm156, part 1: GET /api/jobs?mode=bets-funnel. For each board, how the stored questions come down to its BUYs, with a
// count at every gate, and how the readers behind the prices last did. Stored rows only: no exchange is asked and no
// ending of any bet is read.
import type { Sql } from "@/lib/db";
import { boardFunnel, visitorBoard } from "@/lib/bets-board.server";
import { verdictContext } from "@/lib/bet-verdict.server";
import { BOARDS, emptyLine, type BoardFunnel } from "@/lib/kpm156/funnel";
import { gameGates, sourcesHeard, type GameGates, type SourceHeard } from "@/lib/kpm156/games.server";
import { CHANCE_SWITCH_KEY } from "@/lib/kpm156/reading";
import { chanceListings, readSwitch } from "@/lib/kpm156/reading.server";
import { ageGroup } from "@/lib/kpm151/count";
import { PAIR_STATE_KEY, PAIR_SWITCH_KEY } from "@/lib/pair-quotes";
import { PLAN_SWITCH_KEY } from "@/lib/reading-plan";

export type Funnel = { ok: true; at: string; boards: Array<BoardFunnel & { line: string | null }>; games: Record<string, GameGates>; lines: unknown; sources: SourceHeard[]; readers: Record<string, unknown> };

export async function funnelNow(sql: Sql, now = Date.now()): Promise<Funnel> {
  const [s, ctx] = await Promise.all([visitorBoard(sql, now), verdictContext(sql, now).catch(() => null)]);
  const boards = BOARDS.map((b) => { const f = boardFunnel(s, ctx, b, now); return { ...f, line: emptyLine(f, now) }; });
  const kept = (await sql.query(`select key, value, at from kv where key = any($1::text[])`, [[PAIR_STATE_KEY, "bets-hot-job"]]).catch(() => [])) as Array<{ key: string; value: unknown; at: unknown }>;
  const last = Object.fromEntries(kept.map((k) => { const v = (typeof k.value === "string" ? JSON.parse(k.value) : k.value) as { note?: unknown; last?: { note?: unknown; at?: unknown } } | null; return [k.key, { at: v?.last?.at ?? (k.at ? new Date(k.at as string).toISOString() : null), note: v?.last?.note ?? v?.note ?? null }]; }));
  const list = await chanceListings(sql, now, true).catch(() => []), ages: Record<string, number> = {};
  for (const l of list) { const t = Date.parse(l.seenAt ?? ""), g = ageGroup(Number.isFinite(t) ? (now - t) / 60_000 : null); ages[g] = (ages[g] ?? 0) + 1; }
  const [games, sources, lines] = await Promise.all([gameGates(sql, now).catch(() => ({})), sourcesHeard(sql), import("@/lib/kpm166/lines.server").then((m) => m.lineStatus(sql, now)).catch(() => null)]);
  return { ok: true, at: new Date(now).toISOString(), boards, games, /** kpm166: the same gates with every listed game's line, not only the ones asked about */ lines, sources, readers: { pairs: await readSwitch(sql, PAIR_SWITCH_KEY), plan: await readSwitch(sql, PLAN_SWITCH_KEY), chances: await readSwitch(sql, CHANCE_SWITCH_KEY), last, kalshiListingsWithAChance: list.length, theirPriceAge: ages } };
}
