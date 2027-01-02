// kpm188 (register 2027-01-01-kpm188-grading-places): the stored side of places.ts: two switches, both OFF until switched on, the answers
// that only the cards on games read, and the count of how old prices were. The names are those kpm186's card steps keep, so the
// grading places need that switch too. No request is made here, and nothing here reads or keeps how a bet ended.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import type { HotQuote } from "../bets-board.ts";
import type { CoinPlaces } from "../card3/places.ts";
import type { CardIn, Maker } from "../kpm157/card.ts";
import { addCall, waiters, type Calls, type DueBet } from "../kpm197/room.ts";
import { addAges, AGE_BINS, askedLately, gradingFill, gradingHeard, merged, saidNoPrice, type Ages, type Answered } from "./places.ts";

export const GRADING_ID = "2027-01-01-kpm188-grading-places";
export const GRADING_SWITCH = "kpm188-grading-places-switch", REASON_SWITCH = "kpm188-coin-reason-switch";
export const GRADING_KEY = "kpm188-grading-quotes", SAID_KEY = "kpm188-coin-said", AGES_KEY = "kpm188-price-ages";
/** kpm197: its switch, off until switched on, and the count of what each grading call did with its places. */
export const ROOM_ID = "2027-01-02-kpm197-grading-room-for-game-bets", ROOM_SWITCH = "kpm197-grading-room-switch", CALLS_KEY = "kpm197-grading-calls";
type Said = { v: 1; at: string; said: Record<string, string> };

const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
const read = async (sql: Sql, keys: readonly string[]): Promise<Map<string, unknown>> => new Map(((await sql.query(`select key, value from kv where key = any($1::text[])`, [keys])) as Array<{ key: string; value: unknown }>).map((r) => [r.key, parsed(r.value)]));
const put = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const isOn = (v: unknown) => (v as { on?: unknown } | null | undefined)?.on === true;
const answered = (v: unknown): Answered | null => { const a = v as Answered | null | undefined; return a?.v === 1 && a.quotes != null && a.asked != null ? a : null; };

async function set(sql: Sql, key: string, value: string, on: boolean) {
  const now = await (await import("../kpm156/reading.server.ts")).setSwitch(sql, key, on);
  if (!on) await sql.query(`delete from kv where key = $1`, [value]);
  return { ok: true, ...now };
}
export const setGradingPlaces = (sql: Sql, on: boolean) => set(sql, GRADING_SWITCH, GRADING_KEY, on);
export const setGradingRoom = async (sql: Sql, on: boolean) => ({ ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, ROOM_SWITCH, on)) });
export const setCoinReason = (sql: Sql, on: boolean) => set(sql, REASON_SWITCH, SAID_KEY, on);

/** One grading call's own: what to write into its last Kalshi request, and what came back. */
export type GradingPlaces = { fill: (own: readonly string[]) => string[]; heard: (markets: unknown) => Promise<void>;
  /** kpm197: the bets of this call that wait for the next one, given the places it leaves empty; none while that switch is off. */
  waiting: (due: readonly DueBet[], free: number) => string[];
  /** kpm197: after the call, what was done with its places. Counts only. */
  counted: (due: number, waited: number) => Promise<void> };
/** Null while a switch is off, with no name to ask for, or when a stored read fails. Never throws: grading does not wait for this. */
export async function openGradingPlaces(sql: Sql, clock: () => number = Date.now): Promise<GradingPlaces | null> {
  try {
    const got = await read(sql, [GRADING_SWITCH, GRADING_KEY, ROOM_SWITCH, CALLS_KEY]);
    if (!isOn(got.get(GRADING_SWITCH))) return null;
    const wants = await (await import("../kpm186/places.server.ts")).kalshiNames(sql, clock());
    if (!wants.length) return null;
    const had = answered(got.get(GRADING_KEY));
    let asked: string[] = [], free = 0;
    return {
      fill(own) {
        free = Math.max(0, 100 - new Set(own).size);
        return (asked = gradingFill(wants, own, had, clock()));
      },
      async heard(markets) {
        if (!asked.length) return;
        try { const now = clock(); await put(sql, GRADING_KEY, merged(had, asked, gradingHeard(asked, markets, now), free, now)); } catch { /* the grading goes on */ }
      },
      waiting(due, empty) {
        if (!isOn(got.get(ROOM_SWITCH))) return [];
        const now = clock(), own = new Set(due.map((d) => d.id));
        return waiters(due, empty, wants.filter((id) => !own.has(id) && !askedLately(had, id, now)).length);
      },
      async counted(due, waited) {
        const c = got.get(CALLS_KEY) as Calls | null | undefined;
        try { await put(sql, CALLS_KEY, addCall(c?.v === 1 ? c : null, { due, free, asked: asked.length, waited }, clock())); } catch { /* a count only */ }
      },
    };
  } catch {
    return null;
  }
}
/** The answers by "kalshi|id"; none while the switch is off or when they cannot be read. */
export async function gradingAnswers(sql: Sql): Promise<Record<string, HotQuote>> {
  try {
    const got = await read(sql, [GRADING_SWITCH, GRADING_KEY]);
    return isOn(got.get(GRADING_SWITCH)) ? (answered(got.get(GRADING_KEY))?.quotes ?? {}) : {};
  } catch {
    return {};
  }
}

/** Part B: the coin places as they are, and beside them the bets whose last answer had no price on both sides. Null while off. */
export async function listenCoins(sql: Sql, coins: CoinPlaces | null, clock: () => number = Date.now): Promise<{ places: CoinPlaces; keep: () => Promise<void> } | null> {
  try {
    if (!coins || !isOn((await read(sql, [REASON_SWITCH])).get(REASON_SWITCH))) return null;
    const said: Record<string, string> = {}, mine = new Set<string>();
    const places: CoinPlaces = {
      wanted: coins.wanted, asked: coins.asked, quotes: coins.quotes,
      fill(venue, own) { const ids = coins.fill(venue, own); for (const id of ids) mine.add(`${venue}|${id}`); return ids; },
      hear(venue, id, a) {
        coins.hear(venue, id, a);
        const key = `${venue}|${id}`;
        if (!mine.has(key)) return;
        if (a.bid == null || a.ask == null) said[key] = new Date(clock()).toISOString(); else delete said[key];
      },
    };
    return { places, keep: async () => { await Promise.resolve(put(sql, SAID_KEY, { v: 1, at: new Date(clock()).toISOString(), said } satisfies Said)).catch(() => undefined); } };
  } catch {
    return null;
  }
}
/** The coin step's own rule, and only its reason for no card put right. The very same rule while the switch is off. */
export async function coinReason(sql: Sql, make: Maker): Promise<Maker> {
  try {
    const got = await read(sql, [REASON_SWITCH, SAID_KEY]), s = got.get(SAID_KEY) as Said | null | undefined;
    return isOn(got.get(REASON_SWITCH)) && s?.v === 1 && s.said != null ? saidNoPrice(make, s.said) : make;
  } catch {
    return make;
  }
}

/** Counted at each card step, with the switches on or off. Counts and minutes only. Never throws. */
export async function countAges(sql: Sql, list: readonly CardIn[], now: number): Promise<void> {
  if (!list.length) return;
  try {
    const got = await read(sql, [GRADING_SWITCH, AGES_KEY]), had = got.get(AGES_KEY) as Ages | null | undefined;
    await put(sql, AGES_KEY, addAges(had?.v === 1 ? had : null, list, isOn(got.get(GRADING_SWITCH)), now));
  } catch { /* the cards do not wait for this */ }
}

/** Counts only: the switches, the last request's empty places and what came back, and the age of prices by day and kind. */
export async function gradingPlacesStatus(sql: Sql, now = Date.now()) {
  const { readSwitch } = await import("../kpm156/reading.server.ts"), { GAME_SWITCH } = await import("../kpm186/places.server.ts");
  const [on, games, reason, room, got] = await Promise.all([readSwitch(sql, GRADING_SWITCH), readSwitch(sql, GAME_SWITCH), readSwitch(sql, REASON_SWITCH), readSwitch(sql, ROOM_SWITCH), read(sql, [GRADING_KEY, SAID_KEY, AGES_KEY, CALLS_KEY])]);
  const calls = got.get(CALLS_KEY) as Calls | null | undefined;
  const a = answered(got.get(GRADING_KEY)), s = got.get(SAID_KEY) as Said | null | undefined, ages = got.get(AGES_KEY) as Ages | null | undefined, old = (at: string) => Math.round((now - Date.parse(at)) / 60_000), qs = Object.values(a?.quotes ?? {});
  return {
    ok: true, ...on, register: GRADING_ID, alsoNeeds: { gamePlacesOn: games.on },
    lastRequest: a ? { at: a.at, minutesOld: old(a.at), emptyPlaces: a.last.free, asked: a.last.asked, answeredAndOpen: a.last.answered } : null,
    // kpm197: a call without an empty place asks for nothing and leaves `lastRequest` as it was; this says so.
    room: { ...room, register: ROOM_ID, lastCall: calls?.v === 1 ? { at: calls.at, minutesOld: old(calls.at), kalshiBetsDue: calls.last.due, emptyPlaces: calls.last.free, asked: calls.last.asked, betsThatWaited: calls.last.waited } : null, days: calls?.v === 1 ? calls.days : {} },
    held: { prices: qs.length, onBothSides: qs.filter((q) => q.bid != null && q.ask != null).length, underTenMinutes: qs.filter((q) => now - Date.parse(q.at) < 600_000).length },
    coinReason: { ...reason, lastRun: s?.v === 1 ? { at: s.at, minutesOld: old(s.at), noPriceOnBothSides: Object.keys(s.said).length } : null },
    priceAge: { minutesUpTo: [...AGE_BINS, "older"], days: ages?.v === 1 ? ages.days : {} },
    note: "Counts only. No exchange is asked here and no result is read.",
  };
}
