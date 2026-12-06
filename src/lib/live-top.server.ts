// The Live tab's top blocks, from the site's own store only (no outside host): the stocks today's board names, the
// newest volume spikes (kv "spikes"), and the prediction markets whose quotes moved most in the last hour (the
// strategy record's ten-minute quotes, table bet_ticks, joined to bets for the question). One small query each.
import type { Sql } from "./db.ts";

export type BetMove = { venue: string; id: string; event: string; outcome: string; url: string; from: number; to: number; move: number; minutes: number };
export type LiveTop = { at: string; board: string[]; spikes: { day: string | null; rows: Array<{ symbol: string; ret1: number; volumeRatio: number }> }; betMoves: BetMove[]; betsAt: string | null };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The biggest mid-quote moves over the last hour, from first and last tick per market. Pure. */
export function betMovesOf(ticks: Array<{ venue: string; id: string; at: string; bid: number | null; ask: number | null }>, n = 6): Array<Omit<BetMove, "event" | "outcome" | "url">> {
  const by = new Map<string, { first: { at: string; mid: number }; last: { at: string; mid: number }; venue: string; id: string }>();
  for (const t of [...ticks].sort((a, b) => a.at.localeCompare(b.at))) {
    if (t.bid == null || t.ask == null || !(t.ask >= t.bid)) continue;
    const mid = (t.bid + t.ask) / 2;
    const k = `${t.venue}|${t.id}`;
    const g = by.get(k);
    if (!g) by.set(k, { first: { at: t.at, mid }, last: { at: t.at, mid }, venue: t.venue, id: t.id });
    else g.last = { at: t.at, mid };
  }
  return [...by.values()]
    .filter((g) => g.first.at !== g.last.at)
    .map((g) => ({ venue: g.venue, id: g.id, from: g.first.mid, to: g.last.mid, move: g.last.mid - g.first.mid, minutes: Math.round((Date.parse(g.last.at) - Date.parse(g.first.at)) / 60_000) }))
    .filter((m) => Math.abs(m.move) > 0)
    .sort((a, b) => Math.abs(b.move) - Math.abs(a.move))
    .slice(0, n);
}

export async function loadLiveTop(sql: Sql, now = Date.now()): Promise<LiveTop> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('board-today', 'spikes')`;
  const by = new Map(rows.map((r) => [r.key, asJson<Record<string, unknown>>(r.value)]));
  const board = by.get("board-today") as { signals?: Array<{ firings?: Array<{ symbol?: string }> }> } | undefined;
  const named = [...new Set((board?.signals ?? []).flatMap((s) => (s.firings ?? []).map((f) => (typeof f.symbol === "string" ? f.symbol.toUpperCase() : "")).filter(Boolean)))];
  const sp = by.get("spikes") as { day?: string; rows?: Array<{ symbol: string; ret1: number; volumeRatio: number }> } | undefined;
  const since = new Date(now - 70 * 60_000).toISOString();
  const ticks = await sql<{ venue: string; id: string; at: string; bid: number | null; ask: number | null }>`select venue, id, at::text as at, bid, ask from bet_ticks where at >= ${since}::timestamptz`.catch(() => []);
  const moves = betMovesOf(ticks.map((t) => ({ ...t, at: new Date(t.at).toISOString() })));
  const names = moves.length ? await sql<{ venue: string; id: string; event: string; outcome: string; url: string }>`select venue, id, event, outcome, url from bets where id = any(${moves.map((m) => m.id)}::text[])`.catch(() => []) : [];
  const nameOf = new Map(names.map((r) => [`${r.venue}|${r.id}`, r]));
  const newest = ticks.reduce<string | null>((a, t) => (!a || t.at > a ? t.at : a), null);
  return {
    at: new Date(now).toISOString(),
    board: named.slice(0, 60),
    spikes: { day: sp?.day ?? null, rows: (sp?.rows ?? []).slice(0, 10).map((r) => ({ symbol: r.symbol, ret1: r.ret1, volumeRatio: r.volumeRatio })) },
    betMoves: moves.map((m) => ({ ...m, event: nameOf.get(`${m.venue}|${m.id}`)?.event ?? m.id, outcome: nameOf.get(`${m.venue}|${m.id}`)?.outcome ?? "", url: nameOf.get(`${m.venue}|${m.id}`)?.url ?? "" })),
    betsAt: newest ? new Date(newest).toISOString() : null,
  };
}
