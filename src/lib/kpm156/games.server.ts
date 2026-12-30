// kpm156, part 1: two counts beside the funnel. When each outside source was last heard, and how far the open questions on
// one game get towards a BUY on a bookmaker's line. Stored rows only; no ending of any bet is read.
import type { Sql } from "@/lib/db";
import { openEventsWide } from "@/lib/bet-outside/outside.server";
import { outsideFamilyOf } from "@/lib/bet-outside/families";
import { newestAll } from "@/lib/bets-board.server";
import { BOOK_SOURCES, beforeStart } from "@/lib/game-start";
import { VERDICT_RULE } from "@/lib/bet-verdict";

export type SourceHeard = { source: string; lastRead: string | null; today: number; lastCounted: string | null; countedToday: number };
export type GameGates = {
  /** Open questions on one game; those closing within the 14 days the outside pass asks about; those it asked about today; those a bookmaker's line was stored for in the last 26 hours; the line still from before the start; a price read in the last 45 minutes. */
  questions: number; within14Days: number; askedToday: number; withLine: number; beforeStart: number; freshPrice: number;
};

const iso = (x: unknown): string | null => { const t = x == null ? NaN : new Date(x as string).getTime(); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** Every source that said anything in the last 30 days: its last answer (outside_observations) and its last figure a record counts (outside_marks). */
export async function sourcesHeard(sql: Sql): Promise<SourceHeard[]> {
  const of = async (table: "outside_observations" | "outside_marks") =>
    new Map(((await sql.query(`select source, max(at) as last, count(*) filter (where day = current_date)::int as today from ${table} where at > now() - interval '30 days' group by source`).catch(() => [])) as Array<Record<string, unknown>>).map((r) => [String(r.source), { last: iso(r.last), today: Number(r.today) }]));
  const [said, counted] = await Promise.all([of("outside_observations"), of("outside_marks")]);
  return [...new Set([...said.keys(), ...counted.keys()])].map((source) => ({ source, lastRead: said.get(source)?.last ?? counted.get(source)?.last ?? null, today: said.get(source)?.today ?? 0, lastCounted: counted.get(source)?.last ?? null, countedToday: counted.get(source)?.today ?? 0 })).sort((a, b) => (b.lastRead ?? "").localeCompare(a.lastRead ?? ""));
}

export async function gameGates(sql: Sql, now: number): Promise<Record<string, GameGates>> {
  const [events, reads, lines, seen] = await Promise.all([
    openEventsWide(sql, now),
    newestAll(sql),
    sql.query(`select distinct on (venue, id) venue, id, to_jsonb(m)->>'starts_at' as starts_at from outside_marks m where source = any($1::text[]) and at > now() - interval '26 hours' order by venue, id, at desc`, [[...BOOK_SOURCES]]).catch(() => []) as Promise<Array<Record<string, unknown>>>,
    sql.query(`select venue, event_id from outside_seen where day = current_date`).catch(() => []) as Promise<Array<Record<string, unknown>>>,
  ]);
  const lineOf = new Map(lines.map((l) => [`${l.venue}|${l.id}`, iso(l.starts_at)])), asked = new Set(seen.map((s) => `${s.venue}|${s.event_id}`));
  const games = events.filter((e) => outsideFamilyOf(e).id === "game");
  const ids = games.flatMap((e) => e.outcomes.map((o) => [e.venue, o.id] as const)).filter(([v, id]) => lineOf.has(`${v}|${id}`));
  const stored = new Map((ids.length ? ((await sql.query(`select b.venue, b.id, b.seen_at from bets b join unnest($1::text[], $2::text[]) as k(venue, id) on k.venue = b.venue and k.id = b.id`, [ids.map((x) => x[0]), ids.map((x) => x[1])])) as Array<Record<string, unknown>>) : []).map((r) => [`${r.venue}|${r.id}`, iso(r.seen_at)]));
  const out: Record<string, GameGates> = {};
  for (const e of games) {
    const g = (out[e.venue] ??= { questions: 0, within14Days: 0, askedToday: 0, withLine: 0, beforeStart: 0, freshPrice: 0 });
    g.questions++;
    if (e.closesAt && Date.parse(e.closesAt) - now <= 14 * 86400_000) g.within14Days++;
    if (asked.has(`${e.venue}|${e.eventId}`)) g.askedToday++;
    const lined = e.outcomes.filter((o) => lineOf.has(`${e.venue}|${o.id}`));
    if (!lined.length) continue;
    g.withLine++;
    const ahead = lined.filter((o) => beforeStart({ venue: e.venue, id: o.id, stated: [lineOf.get(`${e.venue}|${o.id}`)] }, now));
    if (!ahead.length) continue;
    g.beforeStart++;
    if (ahead.some((o) => { const k = `${e.venue}|${o.id}`, at = Math.max(Date.parse(stored.get(k) ?? "") || 0, Date.parse(reads.get(k)?.at ?? "") || 0); return now - at <= VERDICT_RULE.maxQuoteAgeMin * 60_000; })) g.freshPrice++;
  }
  return out;
}
