// kpm186 (register 2027-01-01-kpm186-game-bet-places): the stored side of places.ts: its switch, the names the card steps keep for the
// next gap check, and the answers, which only the cards on games read. OFF until switched on: then nothing is kept and every card step
// works as before. No request is made here.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import { laterReads, type HotQuote } from "../bets-board.ts";
import { coinPlaces, type CoinPlaces, type Venue } from "../card3/places.ts";
import type { CardIn, Maker } from "../kpm157/card.ts";
import { emptied, laterAnswers } from "../kpm188/places.ts";
import { gradingAnswers } from "../kpm188/places.server.ts";
import { GAME, gameWants, namesOf, withAnswer, type Group, type Name } from "./places.ts";

export const PLACES_ID = "2027-01-01-kpm186-game-bet-places";
export const GAME_SWITCH = "kpm186-game-places-switch", ANSWERS_KEY = "kpm186-game-quotes";
const NAMES = { hockey: "kpm186-names-hockey", basketball: "kpm186-names-basketball", odds: "kpm186-names-odds" } as const satisfies Record<Group, string>;
type KeptNames = { v: 1; at: string; names: Name[] };
type Answers = { v: 1; at: string; wanted: CoinPlaces["wanted"]; asked: CoinPlaces["asked"]; quotes: Record<string, HotQuote> };

const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
const read = async (sql: Sql, keys: readonly string[]): Promise<Map<string, unknown>> => new Map(((await sql.query(`select key, value from kv where key = any($1::text[])`, [keys])) as Array<{ key: string; value: unknown }>).map((r) => [r.key, parsed(r.value)]));
const put = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const isOn = (v: unknown) => (v as { on?: unknown } | null | undefined)?.on === true;

export async function setGamePlaces(sql: Sql, on: boolean) {
  const now = await (await import("../kpm156/reading.server.ts")).setSwitch(sql, GAME_SWITCH, on);
  if (!on) await sql.query(`delete from kv where key = any($1::text[])`, [[ANSWERS_KEY, ...Object.values(NAMES)]]);
  return { ok: true, ...now };
}

/** A card step's own questions, kept for the next gap check. Never throws, and nothing is kept while the switch is off. */
export async function keepNames(sql: Sql, group: Group, list: readonly CardIn[] | readonly Name[], make: Maker | null, now: number): Promise<void> {
  try {
    if (!isOn((await read(sql, [GAME_SWITCH])).get(GAME_SWITCH))) return;
    const names = make ? namesOf(list as readonly CardIn[], make, now) : (list as readonly Name[]);
    await put(sql, NAMES[group], { v: 1, at: new Date(now).toISOString(), names: names.slice(0, 600) } satisfies KeptNames);
  } catch { /* the cards do not wait for this */ }
}

/** The names kept by the card steps of `of`, as this moment would ask for them; null while the switch is off. */
async function wantsNow(sql: Sql, of: readonly Group[], now: number): Promise<Record<Venue, string[]> | null> {
  const got = await read(sql, [GAME_SWITCH, ...of.map((g) => NAMES[g])]), groups: Partial<Record<Group, Name[]>> = {};
  if (!isOn(got.get(GAME_SWITCH))) return null;
  for (const g of of) {
    const k = got.get(NAMES[g]) as KeptNames | null | undefined;
    if (k?.v === 1 && Array.isArray(k.names) && now - Date.parse(k.at) <= GAME.namesMin * 60_000) groups[g] = k.names;
  }
  return gameWants(groups, await (await import("@/lib/shut-markets.server")).readShut(sql), now);
}
/** kpm188: the hockey and basketball names on Kalshi alone, in the same order; none while this switch is off. */
export const kalshiNames = async (sql: Sql, now: number): Promise<string[]> => (await wantsNow(sql, ["hockey", "basketball"], now))?.kalshi ?? [];
/** What this gap check may add; null while the switch is off, with no name to ask for, or when a stored read fails. Never throws. */
export async function openGamePlaces(sql: Sql, now = Date.now()): Promise<CoinPlaces | null> {
  try {
    const wants = await wantsNow(sql, Object.keys(NAMES) as Group[], now);
    if (!wants) return null;
    return wants.kalshi.length + wants.polymarket.length ? coinPlaces(wants) : null;
  } catch {
    return null;
  }
}
/** Never throws: the check's own result does not wait for this. */
export async function keepAnswers(sql: Sql, p: CoinPlaces, now = Date.now()): Promise<void> {
  await Promise.resolve(put(sql, ANSWERS_KEY, { v: 1, at: new Date(now).toISOString(), wanted: p.wanted, asked: p.asked, quotes: p.quotes } satisfies Answers)).catch(() => undefined);
}

/** The answers by "venue|id"; none while the switch is off or when they cannot be read. */
async function answers(sql: Sql): Promise<Record<string, HotQuote>> {
  try {
    const got = await read(sql, [GAME_SWITCH, ANSWERS_KEY]), a = got.get(ANSWERS_KEY) as Answers | null | undefined;
    if (!isOn(got.get(GAME_SWITCH))) return {};
    // kpm188: and those of the grading job's last request, the later of the two for each bet; none while its switch is off.
    return laterAnswers(a?.v === 1 && a.quotes != null && typeof a.quotes === "object" ? a.quotes : {}, await gradingAnswers(sql));
  } catch {
    return {};
  }
}
/** For the cards on games alone: their questions with our answers beside the prices. The very same list when there is nothing to add. */
export async function withGameAnswers<T extends CardIn>(sql: Sql, list: T[], now: number): Promise<T[]> {
  const q = list.length ? await answers(sql) : {};
  if (!Object.keys(q).length) return list;
  return list.map((x) => {
    const q1 = q[`${x.venue}|${x.id}`];
    if (emptied(q1, x.priceAt, now)) return { ...x, bid: q1.bid, ask: q1.ask, bidSize: q1.bidSize ?? null, askSize: q1.askSize ?? null, priceAt: q1.at };
    const y = withAnswer({ bid: x.bid, ask: x.ask, bidSize: x.bidSize, askSize: x.askSize, at: x.priceAt }, q1, now);
    return { ...x, bid: y.bid, ask: y.ask, bidSize: y.bidSize, askSize: y.askSize, priceAt: y.at };
  });
}
/** For a card that is shown: the newest price held, ours among them. It can only turn the card to PASS. */
export async function withGamePrices(sql: Sql, newest: ReadonlyMap<string, HotQuote>): Promise<ReadonlyMap<string, HotQuote>> {
  return laterReads(newest, new Map(Object.entries(await answers(sql))));
}

/** Counts only: the switch, the names each card step kept, and what the last check asked for and got. */
export async function gamePlacesStatus(sql: Sql, now = Date.now()) {
  const on = await (await import("../kpm156/reading.server.ts")).readSwitch(sql, GAME_SWITCH), got = await read(sql, [ANSWERS_KEY, ...Object.values(NAMES)]), a = got.get(ANSWERS_KEY) as Answers | null | undefined, old = (at: string) => Math.round((now - Date.parse(at)) / 60_000);
  const qs = Object.entries(a?.quotes ?? {}), of = (v: string) => qs.filter(([k]) => k.startsWith(`${v}|`)).length;
  const names = Object.fromEntries((Object.entries(NAMES) as Array<[Group, string]>).map(([g, key]) => { const k = got.get(key) as KeptNames | null | undefined; return [g, k?.v === 1 ? { minutesOld: old(k.at), kalshi: k.names.filter((n) => n[0] === "kalshi").length, polymarket: k.names.filter((n) => n[0] === "polymarket").length, aCardButForSizeOrAge: k.names.filter((n) => n[3] === 1).length } : null]; }));
  return { ok: true, ...on, register: PLACES_ID, names, lastRun: a ? { at: a.at, minutesOld: old(a.at), wanted: a.wanted, asked: a.asked, prices: { kalshi: of("kalshi"), polymarket: of("polymarket") }, withBothSizes: qs.filter(([, q]) => q.bidSize != null && q.askSize != null).length } : null, note: "Counts only. No exchange is asked here and no result is read." };
}
