// kpm189 (register 2027-01-01-kpm189-cents-missing): the stored side of cents.ts. Each card step adds its own look to one small value
// of sums by day (no switch: it shows nothing, asks nobody and no card waits for it), and /api/jobs?mode=cents-missing tells them, with
// the same split of chance and price as they stand in the running records. Two of those tables also hold final scores: no query here
// names them. Nothing here is an input to a chance.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import type { CardIn, Maker } from "../kpm157/card.ts";
import { COIN_KIND, openKind, RULE, WX_KIND } from "../kpm157/kinds.ts";
import { addLook, restWords, sumUp, told, type Kept, type Look } from "./cents.ts";

export const CENTS_ID = "2027-01-01-kpm189-cents-missing";
const GROUPS = ["hockey", "coins", "basketball", "odds", "weather"] as const;
export type Group = (typeof GROUPS)[number];
export const centsKey = (g: Group) => `kpm189-cents-${g}`;

const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
async function kept(sql: Sql, g: Group): Promise<Kept | null> {
  const [r] = (await sql.query(`select value from kv where key = $1`, [centsKey(g)])) as Array<{ value: unknown }>, v = parsed<Kept>(r?.value);
  return v?.v === 1 && v.days != null && v.open != null ? v : null;
}

/** One look of a card step, put to the day's sums. Never throws. */
export async function countCents(sql: Sql, group: Group, list: readonly CardIn[], make: Maker, now: number): Promise<void> {
  if (!list.length) return;
  try {
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [centsKey(group), JSON.stringify(addLook(await kept(sql, group), list, make, now))]);
  } catch { /* the cards do not wait for this */ }
}

const MIN = 60_000, clip = (x: number) => Math.min(1, Math.max(0, x)), num = (x: unknown) => (x == null ? null : Number(x));
const minutes = (from: unknown, to: unknown) => (from == null || to == null ? null : (new Date(to as string).getTime() - new Date(from as string).getTime()) / MIN);
type R = Record<string, unknown>;
const range = (p: number, half: number) => ({ chance: p, low: clip(p - half), high: clip(p + half) });

/** Hockey: the last stored look at each bet before a start, and every stored look during a game. */
async function hockey(sql: Sql): Promise<Look[]> {
  if (!(await hasColumn(sql, "score_chances", "p_pace"))) return [];
  const { FINALS } = await import("../algo29/live.server.ts");
  const [before, during, done] = await Promise.all([
    sql.query(`select distinct on (venue, id) venue, id, game, kind, side, at, price_at, p::float8 as p, bid::float8 as bid, ask::float8 as ask from score_chances where league = 'NHL' and phase = 'before' order by venue, id, at desc`) as Promise<unknown> as Promise<R[]>,
    // The score only goes up: the same score at a read no later than the price means that no goal fell between the price and our chance.
    sql.query(`select c.venue, c.id, c.game, c.kind, c.side, c.at, c.price_at, c.score_at, c.p::float8 as p, c.bid::float8 as bid, c.ask::float8 as ask, (g.home = c.home and g.away = c.away) as same
      from score_chances c left join lateral (select home, away from game_states g where g.game = c.game and g.source = 'nhl' and g.read_at <= c.price_at order by g.read_at desc limit 1) g on true
      where c.league = 'NHL' and c.phase = 'during' order by c.at desc limit 20000`) as Promise<unknown> as Promise<R[]>,
    // The days and teams of games already played, for who played the day before. The scores beside them are left where they are.
    sql.query(`select g->>1 as day, g->>3 as home, g->>4 as away from kv, jsonb_array_elements(value->'games') g where key = $1`, [FINALS]) as Promise<unknown> as Promise<Array<{ day: string; home: string; away: string }>>]);
  const one = (r: R, phase: "before" | "live"): Look[] => {
    const k = openKind(`nhl-${r.kind}-${phase}`), age = minutes(r.price_at, r.at), [, day, away, home] = String(r.game).split("|");
    if (!k) return [];
    const fresh = age != null && age <= (k.live ? RULE.livePriceMin : RULE.priceMin) && (!k.live || Math.abs(minutes(r.price_at, r.score_at) ?? Infinity) <= RULE.apartMin);
    return [{
      venue: String(r.venue), ...range(Number(r.p), k.half), bid: num(r.bid), ask: num(r.ask), feeRate: null, group: `${k.kind}|${r.venue}|${fresh ? "fresh" : "old"}`, event: String(r.game), age,
      toHome: r.side === "home" ? 1 : r.side === "away" ? -1 : null,
      cause: k.live ? (r.same === true ? "no goal since the price was read" : "a goal since the price was read, or not known") : restWords({ day, home, away }, done),
    }];
  };
  return [...before.flatMap((r) => one(r, "before")), ...during.flatMap((r) => one(r, "live"))];
}
/** Coins: the one row a question has, 12 to 15 hours before it settles, with the card's range (never under 8 points either way). */
async function coins(sql: Sql): Promise<Look[]> {
  if (!(await hasColumn(sql, "coin_chances", "quote_at"))) return [];
  const rows = (await sql.query(`select venue, coin, settles_at, at, price_at, quote_at, p, low, high, bid, ask, fee_rate from coin_chances order by at desc limit 20000`)) as unknown as R[];
  return rows.map((r) => {
    const p = Number(r.p), age = minutes(r.quote_at, r.at), w = range(p, COIN_KIND.half), fresh = age != null && age <= 15 && Math.abs(minutes(r.quote_at, r.price_at) ?? Infinity) <= 10;
    return { venue: String(r.venue), chance: p, low: Math.min(Number(r.low), w.low), high: Math.max(Number(r.high), w.high), bid: num(r.bid), ask: num(r.ask), feeRate: num(r.fee_rate), group: `${COIN_KIND.kind}|${r.venue}|${fresh ? "fresh" : "old"}`, event: `${r.coin}|${new Date(r.settles_at as string).toISOString()}`, age };
  });
}
/** Basketball before the start, one row a bet. */
async function basketball(sql: Sql): Promise<Look[]> {
  if (!(await hasColumn(sql, "own_game_chances", "p_plain"))) return [];
  const rows = (await sql.query(`select venue, game, kind, side, at, price_at, p::float8 as p, bid::float8 as bid, ask::float8 as ask from own_game_chances where league = 'NBA' order by at desc limit 20000`)) as unknown as R[];
  return rows.flatMap((r): Look[] => {
    const k = openKind(`nba-${r.kind}`), age = minutes(r.price_at, r.at);
    return k ? [{ venue: String(r.venue), ...range(Number(r.p), k.half), bid: num(r.bid), ask: num(r.ask), feeRate: null, group: `${k.kind}|${r.venue}|${age != null && age <= RULE.priceMin ? "fresh" : "old"}`, event: String(r.game), age }] : [];
  });
}
/** The new weather chance, one row a city and evening with all its ranges. */
async function weather(sql: Sql): Promise<Look[]> {
  if (!(await hasColumn(sql, "weather_chances", "ranges"))) return [];
  const rows = (await sql.query(`select station, day::text as day, at, r from weather_chances, jsonb_array_elements(ranges) r order by at desc limit 20000`)) as unknown as R[];
  return rows.flatMap((x): Look[] => {
    const r = parsed<{ p?: number; bid?: number | null; ask?: number | null; at?: string | null }>(x.r), age = minutes(r?.at, x.at);
    return r?.p == null ? [] : [{ venue: "kalshi", ...range(Number(r.p), WX_KIND.half), bid: num(r.bid), ask: num(r.ask), feeRate: null, group: `${WX_KIND.kind}|kalshi|${age != null && age <= RULE.priceMin ? "fresh" : "old"}`, event: `${x.station}|${x.day}`, age }];
  });
}

/** Means and counts only, in cents. No final score, result or later price is read, and nobody is asked. */
export async function centsStatus(sql: Sql, now = Date.now()) {
  const looks: Record<string, unknown> = {};
  for (const g of GROUPS) {
    const k = await kept(sql, g);
    looks[g] = k ? Object.fromEntries(Object.entries(k.days).map(([day, rows]) => [day, Object.fromEntries(Object.entries(rows).map(([key, r]) => [key, { looks: r.looks, events: r.events, leftOut: r.out, ...told(r) }]))])) : null;
  }
  const stored: Look[] = [], notRead: string[] = [];
  for (const [name, read] of Object.entries({ hockey, coins, basketball, weather })) try { stored.push(...(await read(sql))); } catch { notRead.push(name); }
  return {
    ok: true, at: new Date(now).toISOString(), register: CENTS_ID, looksOfTheCardSteps: looks, runningRecords: sumUp(stored), ...(notRead.length ? { notRead } : {}),
    note: "Means in cents a share, and counts. missing = half the gap + fee + room + range - lead; above zero is too dear. In looksOfTheCardSteps a bet counts once at each look, so 'events' (games, or settling times of a coin) is the honest number of cases. In runningRecords a hockey bet before the start counts once, one during a game at each look. 'fresh': young enough for that kind's card. No result is read, and a lead does not say who is right.",
  };
}
