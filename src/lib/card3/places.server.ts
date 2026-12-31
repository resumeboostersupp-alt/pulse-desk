// card3 (register 2026-12-31-card3-coin-bet-places): the stored side of places.ts: its switch, the names to ask for, and the
// quotes kept for the coin cards. OFF until switched on. No request is made here. The quotes stand in one value that only
// card1/coins.server.ts reads: no list and no record does.
import type { Sql } from "../db.ts";
import { laterReads, type HotQuote } from "../bets-board.ts";
import { coinPlaces, coinWants, type CoinPlaces, type CoinRows } from "./places.ts";

export const PLACES_SWITCH_KEY = "card3-coin-places-switch", COIN_QUOTES_KEY = "card3-coin-quotes";
type Kept = { v: 1; at: string; wanted: CoinPlaces["wanted"]; asked: CoinPlaces["asked"]; quotes: Record<string, HotQuote> };

const reading = () => import("../kpm156/reading.server.ts");
async function kept(sql: Sql): Promise<Kept | null> {
  try {
    const [row] = (await sql.query(`select value from kv where key = $1`, [COIN_QUOTES_KEY])) as Array<{ value: unknown }>;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as Kept | null | undefined;
    return v?.v === 1 && v.quotes != null && typeof v.quotes === "object" ? v : null;
  } catch {
    return null;
  }
}
export async function setPlacesSwitch(sql: Sql, on: boolean) {
  const now = await (await reading()).setSwitch(sql, PLACES_SWITCH_KEY, on);
  if (!on) await sql.query(`delete from kv where key = $1`, [COIN_QUOTES_KEY]);
  return { ok: true, ...now };
}

/** What this gap check may add; null while the switch is off, with no fresh chance of ours, or when a stored read fails. Never throws. */
export async function openCoinPlaces(sql: Sql, now = Date.now()): Promise<CoinPlaces | null> {
  try {
    if (!(await (await reading()).readSwitch(sql, PLACES_SWITCH_KEY)).on) return null;
    const [{ coinSwitch, shownCoins }, { readShut }] = await Promise.all([import("../kpm158/live.server.ts"), import("@/lib/shut-markets.server")]);
    const chances = (await coinSwitch(sql)).record ? await shownCoins(sql, now) : null;
    if (!chances) return null;
    return coinPlaces(coinWants(chances.rows as CoinRows, await readShut(sql), now));
  } catch {
    return null;
  }
}
export async function keepCoinQuotes(sql: Sql, places: CoinPlaces, now = Date.now()): Promise<void> {
  const value: Kept = { v: 1, at: new Date(now).toISOString(), wanted: places.wanted, asked: places.asked, quotes: places.quotes };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [COIN_QUOTES_KEY, JSON.stringify(value)]).catch(() => undefined);
}

/** For the coin cards alone: the newest price of every bet, the coin places' own reads among them. */
export async function withCoinQuotes(sql: Sql, newest: ReadonlyMap<string, HotQuote>): Promise<ReadonlyMap<string, HotQuote>> {
  const v = await kept(sql);
  return v ? laterReads(newest, new Map(Object.entries(v.quotes))) : newest;
}

/** Counts only: the switch, how many names were wanted and asked for, and how many prices came back. */
export async function placesStatus(sql: Sql, now = Date.now()) {
  const on = await (await reading()).readSwitch(sql, PLACES_SWITCH_KEY), v = await kept(sql), qs = Object.entries(v?.quotes ?? {});
  const by = (venue: string) => qs.filter(([k]) => k.startsWith(`${venue}|`));
  return { ok: true, ...on, lastRun: v ? { at: v.at, minutesOld: Math.round((now - Date.parse(v.at)) / 60_000), wanted: v.wanted, asked: v.asked, prices: { kalshi: by("kalshi").length, polymarket: by("polymarket").length }, withBothSizes: qs.filter(([, q]) => q.bidSize != null && q.askSize != null).length } : null };
}
