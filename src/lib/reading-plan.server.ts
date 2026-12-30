// The stored side of the Kalshi reading plan (reading-plan.ts): its switch, the rows it chooses from, the quotes it
// keeps. No request to an exchange is made here: the most-traded re-read (bets.server.ts runBetsHotJob) asks.
import type { Sql } from "@/lib/db";
import { DOLLARS_DAY_SQL } from "@/lib/bets-board.server";
import type { HotQuote } from "@/lib/bets-board";
import { asPairQuotes, mergeQuotes, type PairQuotes } from "@/lib/pair-quotes";
import { PLAN, PLAN_QUOTES_KEY, PLAN_SWITCH_KEY, planReads, type PlanRow } from "@/lib/reading-plan";
import { readShut } from "@/lib/shut-markets.server";

export type PlanSwitch = { on: boolean; since: string | null };
const parsed = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);
const iso = (x: unknown): string | null => {
  const t = x == null ? NaN : x instanceof Date ? x.getTime() : Date.parse(String(x));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const keep = (sql: Sql, key: string, value: unknown) =>
  sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);

/** Off when the row is absent or cannot be read. */
export async function readPlanSwitch(sql: Sql): Promise<PlanSwitch> {
  try {
    const [row] = (await sql.query(`select value from kv where key = $1`, [PLAN_SWITCH_KEY])) as Array<{ value: unknown }>;
    const v = parsed(row?.value) as { on?: unknown; since?: unknown } | null | undefined;
    return { on: v?.on === true, since: typeof v?.since === "string" ? v.since : null };
  } catch {
    return { on: false, since: null };
  }
}

/** On keeps the time it was turned on; off takes the added quotes away at once. */
export async function setPlanSwitch(sql: Sql, on: boolean, now = Date.now()): Promise<PlanSwitch & { ok: true; note: string }> {
  const was = await readPlanSwitch(sql);
  const next: PlanSwitch = { on, since: on ? (was.on && was.since ? was.since : new Date(now).toISOString()) : null };
  await keep(sql, PLAN_SWITCH_KEY, next);
  if (!on) await sql.query(`delete from kv where key = $1`, [PLAN_QUOTES_KEY]);
  return { ok: true, ...next, note: on ? "the re-read passes over markets known to be over and reads others in their place" : "off: the re-read asks as before" };
}

/** The added quotes the visitors' lists lay over their rows; none while the plan is off. Never throws. */
export async function readPlanQuotes(sql: Sql): Promise<PairQuotes> {
  try {
    const [row] = (await sql.query(`select value from kv where key = $1`, [PLAN_QUOTES_KEY])) as Array<{ value: unknown }>;
    return asPairQuotes(row?.value);
  } catch {
    return {};
  }
}

/** The open Kalshi markets in the board's order, as far down as the plan's weights look. */
export const PLAN_ROWS_SQL = `select k.id, k.seen_at, k.closes_at, k.change_day,
    (k.match_key <> '' and exists (select 1 from bets p where p.venue = 'polymarket' and p.match_key = k.match_key and p.seen_at > now() - interval '12 hours')) as matched
  from (select id, seen_at, closes_at, change_day, match_key, ${DOLLARS_DAY_SQL} as dollars from bets
         where venue = 'kalshi' and price is not null and volume_day > 0 and (closes_at is null or closes_at > now()) and seen_at > now() - interval '12 hours'
         order by dollars desc limit 1500) k
  order by k.dollars desc`;

/** What to ask Kalshi this time, given the usual picks. The usual picks unchanged while the plan is off, or when a stored read fails. */
export async function planHot(sql: Sql, picks: string[], now = Date.now()): Promise<{ ids: string[]; fill: Set<string>; note: string }> {
  const asBefore = { ids: picks, fill: new Set<string>(), note: "" };
  if (!picks.length || !(await readPlanSwitch(sql)).on) return asBefore;
  try {
    const [raw, seen, store, kept] = await Promise.all([
      sql.query(PLAN_ROWS_SQL) as unknown as Promise<Array<Record<string, unknown>>>,
      sql.query(`select id, seen_at from bets where venue = 'kalshi' and id = any($1::text[])`, [picks]) as unknown as Promise<Array<Record<string, unknown>>>,
      readShut(sql),
      readPlanQuotes(sql),
    ]);
    const at = new Map(seen.map((r) => [String(r.id), iso(r.seen_at)]));
    // Places are counted among the markets a visitor's list holds, so one that is over does not push the rest down.
    let place = 0;
    const rows: PlanRow[] = raw.map((r) => {
      const id = String(r.id);
      const stored = iso(r.seen_at);
      const q = kept[id]?.at ?? null;
      if (!store[`kalshi|${id}`]) place += 1;
      return { id, seenAt: q && !(stored && Date.parse(stored) >= Date.parse(q)) ? q : stored, closesAt: iso(r.closes_at), place: Math.max(1, place), change: r.change_day == null ? null : Number(r.change_day), matched: r.matched === true };
    });
    // kpm156: listings with an outside chance weigh more, wherever they stand by money traded; none while its switch is off.
    const chances = await import("@/lib/kpm156/reading.server").then((m) => m.chanceListings(sql, now)).catch(() => []);
    if (chances.length) {
      const by = new Map(rows.map((r) => [r.id, r]));
      const more = chances.filter((c) => !by.has(c.id)).map((c) => c.id);
      for (const c of chances) { const r = by.get(c.id); if (r) r.chance = true; }
      const facts = more.length ? ((await sql.query(`select id, seen_at, closes_at, change_day from bets where venue = 'kalshi' and id = any($1::text[]) and price is not null and seen_at > now() - interval '12 hours'`, [more])) as Array<Record<string, unknown>>) : [];
      const seenOf = new Map(chances.map((c) => [c.id, c.seenAt]));
      for (const f of facts) rows.push({ id: String(f.id), seenAt: seenOf.get(String(f.id)) ?? iso(f.seen_at), closesAt: iso(f.closes_at), place: place + 1, change: f.change_day == null ? null : Number(f.change_day), matched: false, chance: true });
    }
    const plan = planReads(picks.map((id) => ({ id, seenAt: at.get(id) ?? null })), rows, store, now);
    return { ids: [...plan.keep, ...plan.fill], fill: new Set(plan.fill), note: `; reading plan: ${plan.skipped} known to be over not asked, ${plan.fill.length} others asked in their place` };
  } catch {
    return asBefore;
  }
}

/** Keeps the added quotes, the newer of two for a market, none older than PLAN.keepHours, none for a market now said not to trade. */
export async function keepPlanQuotes(sql: Sql, fresh: Readonly<Record<string, HotQuote>>, shut: readonly string[], now = Date.now()): Promise<number> {
  const quotes: PairQuotes = {};
  for (const [id, q] of Object.entries(fresh)) if (q.price != null) quotes[id] = { at: q.at, price: q.price, bid: q.bid, ask: q.ask, bidSize: null, askSize: null };
  const merged = Object.fromEntries(Object.entries(mergeQuotes(await readPlanQuotes(sql), quotes, shut, now)).filter(([, q]) => now - Date.parse(q.at) < PLAN.keepHours * 3600_000));
  await keep(sql, PLAN_QUOTES_KEY, merged);
  return Object.keys(quotes).length;
}
