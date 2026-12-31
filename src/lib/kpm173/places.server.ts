// kpm173 (register 2026-12-31-kpm173-old-prices-and-unused-chances): the stored side of places.ts and spare.ts, and the counts.
// Two switches, both OFF until switched on. No request is made here: the regular gap check (bets.server.ts watchGaps) and the
// Politics board's own walk of Kalshi's list (odds.functions.ts) ask as they always did. The prices kept here are read by
// kpm164/one.server.ts alone, for the page's list; no board, card, BUY, stored list or record reads them.
import type { Sql } from "@/lib/db";
import type { HotQuote } from "@/lib/bets-board";
import type { BestBetsPart } from "@/lib/best-bets";
import { wanted, type Added } from "@/lib/kpm164/one-row";
import { readSwitch } from "@/lib/kpm156/reading.server";
import { BEST_PLACES, bestPlaces, dueNames, heardIn, mergeKept, whyOld, type BestPlaces, type WhyOld } from "@/lib/kpm173/places";
import { kindOf } from "@/lib/kpm173/spare";
import { tickWindowOpen } from "@/lib/tick-window";

export const PLACES_ID = "2026-12-31-kpm173-old-prices-and-unused-chances";
/** kv: {on, since}. Absent or on: false = off. */
export const PLACES_SWITCH = "best-bets-places-switch", SPARE_SWITCH = "best-bets-spare-switch";
/** kv: the Kalshi names on the list; and what came back, a value for each way so that two runs never write over each other. */
export const NAMES_KEY = "best-bets-names", CHECK_KEY = "best-bets-check-prices", LIST_KEY = "best-bets-list-prices";
/** The names of a list older than this are not asked for: the page no longer shows it. */
const NAMES_MS = 60 * 60_000;

type Row = Record<string, unknown>;
type Kept = { v: 1; at: string; wanted: number; asked: number; room: number[]; got: number; quotes: Record<string, HotQuote> };
const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : v ?? null) as T | null; } catch { return null; } };
const kv = async (sql: Sql, keys: readonly string[]): Promise<Map<string, unknown>> => new Map(((await sql.query(`select key, value from kv where key = any($1::text[])`, [keys])) as Array<{ key: string; value: unknown }>).map((r) => [r.key, parsed(r.value)]));
const put = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const isOn = (v: unknown) => (v as { on?: unknown } | null | undefined)?.on === true;
const keptOf = (v: unknown): Kept | null => { const k = v as Kept | null | undefined; return k?.v === 1 && k.quotes != null && typeof k.quotes === "object" ? k : null; };

/** Off takes the kept prices away at once. */
export async function setPlaces(sql: Sql, what: string | null, on: boolean) {
  if (what !== "prices" && what !== "chances") return { ok: false, note: "what must be prices (old Kalshi prices read in places already paid for) or chances (a held chance on rows about news and price)" };
  const { setSwitch } = await import("@/lib/kpm156/reading.server");
  const now = await setSwitch(sql, what === "prices" ? PLACES_SWITCH : SPARE_SWITCH, on);
  if (what === "prices" && !on) await sql.query(`delete from kv where key = any($1::text[])`, [[CHECK_KEY, LIST_KEY]]);
  return { ok: true, what, ...now };
}

/** The Kalshi names of a list, kept beside it in the same run. */
export const keepNames = (sql: Sql, part: BestBetsPart, added: Added) =>
  put(sql, NAMES_KEY, { v: 1, at: part.at, ids: wanted(part, added).filter((k) => k.startsWith("kalshi|")).map((k) => k.slice(7)) });
/** The names while the switch is on and the list is still the page's; [] otherwise. */
async function namesNow(sql: Sql, now: number): Promise<string[]> {
  const got = await kv(sql, [PLACES_SWITCH, NAMES_KEY]), n = got.get(NAMES_KEY) as { v?: number; at?: string; ids?: unknown } | null | undefined;
  return isOn(got.get(PLACES_SWITCH)) && n?.v === 1 && Array.isArray(n.ids) && now - Date.parse(n.at ?? "") < NAMES_MS ? n.ids.map(String) : [];
}

/** What the gap check may add; null while the switch is off, when no price is getting old, or when a stored read fails. Never throws. */
export async function openPlaces(sql: Sql, now = Date.now()): Promise<BestPlaces | null> {
  try {
    const ids = await namesNow(sql, now);
    if (!ids.length) return null;
    const quotes = await (await import("@/lib/kpm164/one.server")).newestQuotes(sql, ids.map((id) => `kalshi|${id}`));
    // A name with no stored row is off the exchange's list: nothing would show its price.
    const due = dueNames(ids.filter((id) => quotes[`kalshi|${id}`]), (id) => quotes[`kalshi|${id}`]?.at, now);
    return due.length ? bestPlaces(due) : null;
  } catch {
    return null;
  }
}
const keepOver = async (sql: Sql, key: string, fresh: Record<string, HotQuote>, facts: { wanted: number; asked: number; room: number[] }, now: number) => {
  const old = keptOf((await kv(sql, [key])).get(key));
  await put(sql, key, { v: 1, at: new Date(now).toISOString(), ...facts, got: Object.keys(fresh).length, quotes: mergeKept(old?.quotes ?? {}, fresh, now) } satisfies Kept);
};
/** Never throws: the check's own result does not wait for this. */
export const keepPlaces = (sql: Sql, p: BestPlaces, now = Date.now()): Promise<void> => keepOver(sql, CHECK_KEY, p.quotes, { wanted: p.wanted, asked: p.asked, room: p.room }, now).catch(() => undefined);

type Pages = { hear: (events: Parameters<typeof heardIn>[0], at?: number) => void; keep: () => Promise<void> };
/**
 * A listener for the pages of Kalshi's list the Politics board is about to read; each price gets its own page's moment. Null while the switch is
 * off, and outside the minutes the database is awake anyway: the board then goes on as it always did. Never throws.
 */
export async function openPages(now = Date.now(), db?: Sql): Promise<Pages | null> {
  if (!tickWindowOpen(new Date(now))) return null;
  try {
    const sql = db ?? (await (await import("@/lib/db")).getSql()), wants = new Set(await namesNow(sql, now));
    if (!wants.size) return null;
    let fresh: Record<string, HotQuote> = {};
    return {
      hear: (events, at = Date.now()) => { fresh = mergeKept(fresh, heardIn(events, wants, at), at); },
      keep: () => keepOver(sql, LIST_KEY, fresh, { wanted: wants.size, asked: 0, room: [] }, now).catch(() => undefined),
    };
  } catch {
    return null;
  }
}

/** The prices kept here, by "kalshi|name"; none while the switch is off. Never throws. */
export async function placeReads(sql: Sql): Promise<ReadonlyMap<string, HotQuote>> {
  try {
    const got = await kv(sql, [PLACES_SWITCH, CHECK_KEY, LIST_KEY]);
    if (!isOn(got.get(PLACES_SWITCH))) return new Map();
    const both = mergeKept(keptOf(got.get(CHECK_KEY))?.quotes ?? {}, keptOf(got.get(LIST_KEY))?.quotes ?? {}, Date.now());
    return new Map(Object.entries(both).map(([id, q]) => [`kalshi|${id}`, q]));
  } catch {
    return new Map();
  }
}
/** The additions as a page may use them: without the held chances of part B while its switch is off. */
export async function withSpare(sql: Sql, added: Added | null): Promise<Added | null> {
  if (!added?.spare) return added;
  if (Object.keys(added.spare).length && (await readSwitch(sql, SPARE_SWITCH)).on) return added;
  const { spare: _spare, ...rest } = added;
  return rest;
}

// ------------------------------------------------------------------ the counts

const mid = (xs: number[]) => (xs.length ? Math.round([...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]) : null);
const tally = (xs: readonly string[]) => xs.reduce<Record<string, number>>((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {});
const minutes = (at: string | null | undefined, now: number) => { const t = Date.parse(at ?? ""); return Number.isFinite(t) ? (now - t) / 60_000 : null; };

/** Tables where a chance of ours is written down once for a question, for the count alone. */
const OUR_TABLES = ["coin_chances", "score_chances", "own_game_chances", "bet_refs"] as const;

/**
 * Counts only, nothing by name: why each old Kalshi price on the page's list is old, which reader had it last, and for the rows without a
 * chance what the site holds for them. Reads stored rows; asks no exchange; reads no result.
 */
export async function placesStatus(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const one = await import("@/lib/kpm164/one.server"), board = await import("@/lib/bets-board.server");
  const [prices, chances, got, page] = await Promise.all([readSwitch(sql, PLACES_SWITCH), readSwitch(sql, SPARE_SWITCH), kv(sql, [CHECK_KEY, LIST_KEY]), one.pageNow(sql, now)]);
  const says = (k: Kept | null) => k && { minutesAgo: Math.round(minutes(k.at, now) ?? 0), wanted: k.wanted, asked: k.asked, roomBeforeOurs: k.room, pricesCameBack: k.got };
  const head = { ok: true, at: new Date(now).toISOString(), register: PLACES_ID, switches: { prices, chances }, lastRuns: { gapCheck: says(keptOf(got.get(CHECK_KEY))), politicsList: says(keptOf(got.get(LIST_KEY))) }, note: "Counts only. No exchange is asked and no result is read." };
  if (!page) return { ...head, list: "Nothing is kept beside the stored list yet: the next half-hourly run makes it." };
  const { rows, added, before } = page;

  // ---- A: the old prices
  const { HOT_PICK_SQL } = await import("@/lib/bets-board"), { PAIR_LEGS_SQL } = await import("@/lib/pair-quotes.server"), { PLAN_ROWS_SQL, readPlanQuotes } = await import("@/lib/reading-plan.server");
  const { chanceListings } = await import("@/lib/kpm156/reading.server"), { readShut } = await import("@/lib/shut-markets.server"), { withCoinQuotes } = await import("@/lib/card3/places.server");
  const names = (q: Promise<unknown>, col: string) => q.then((r) => new Set((r as Row[]).map((x) => String(x[col])))).catch(() => new Set<string>());
  const legs = rows.flatMap((r, place) => [r.leg, ...(r.second ? [r.second] : [])].filter((l) => l.venue === "kalshi" && l.id).map((l) => ({ l, place, why: r.reason.type as string })));
  const ids = [...new Set(legs.map((x) => x.l.id))];
  const [top, matched, plan, chance, shut, hot, planQuotes, coinOnly, mine, stored, lap] = await Promise.all([
    names(sql.query(HOT_PICK_SQL, ["kalshi"]), "id"), names(sql.query(PAIR_LEGS_SQL), "ticker"), names(sql.query(PLAN_ROWS_SQL), "id"),
    chanceListings(sql, now, true).then((x) => new Set(x.map((c) => c.id))).catch(() => new Set<string>()), readShut(sql), board.newestReads(sql), readPlanQuotes(sql), withCoinQuotes(sql, new Map()), placeReads(sql),
    sql.query(`select id, seen_at from bets where venue = 'kalshi' and id = any($1::text[])`, [ids]) as Promise<Row[]>,
    sql.query(`select count(*)::int as n, percentile_cont(0.5) within group (order by extract(epoch from now() - seen_at) / 60) as half, percentile_cont(0.9) within group (order by extract(epoch from now() - seen_at) / 60) as nine from bets where venue = 'kalshi' and volume_day > 0`) as Promise<Row[]>,
  ]);
  const seen = new Map(stored.map((r) => [String(r.id), r.seen_at == null ? null : new Date(r.seen_at as string).toISOString()]));
  const lists = { shut: new Set(ids.filter((id) => shut[`kalshi|${id}`])), asked: new Set([...top, ...matched]), waiting: new Set([...plan, ...chance]) };
  const ages = legs.map((x) => minutes(x.l.quoteAt, now)), old = legs.filter((_, i) => ages[i] == null || ages[i]! > 45);
  const why: WhyOld[] = old.map((x) => whyOld(x.l.id, lists)), later = (at: string | null | undefined, x: (typeof legs)[number]) => (Date.parse(at ?? "") || 0) > (Date.parse(x.l.quoteAt ?? "") || 0);
  const lastBy = (x: (typeof legs)[number]) => (x.l.quoteAt != null && x.l.quoteAt === mine.get(`kalshi|${x.l.id}`)?.at ? "the places of this round" : x.l.quoteAt != null && x.l.quoteAt === seen.get(x.l.id) ? "the walk through Kalshi's whole list" : x.l.quoteAt != null && x.l.quoteAt === hot.get(`kalshi|${x.l.id}`)?.at ? "the most traded or matched, by name" : x.l.quoteAt != null && x.l.quoteAt === planQuotes[x.l.id]?.at ? "the reading plan, by name" : "another, or the price the list was made with");
  const kalshi = {
    prices: legs.length, over45Min: old.length, medianMin: mid(ages.filter((x): x is number => x != null)), oldAmongFirst15: old.filter((x) => x.place < 15).length,
    whyOld: tally(why), oldByRow: tally(old.map((x) => x.why)), oldLastReadBy: tally(old.map(lastBy)),
    // Both should be 0: a later read is held but not used, because it has no price for the row's side, or a store lost to an older one.
    laterReadHeldButNotUsed: old.filter((x) => later(seen.get(x.l.id), x) || later(hot.get(`kalshi|${x.l.id}`)?.at, x) || later(planQuotes[x.l.id]?.at, x)).length,
    laterReadKeptForCoinCardsOnly: old.filter((x) => later(coinOnly.get(`kalshi|${x.l.id}`)?.at, x)).length,
    wholeList: { traded: Number(lap[0]?.n ?? 0), halfReadWithinMin: Math.round(Number(lap[0]?.half ?? 0)), nineInTenWithinMin: Math.round(Number(lap[0]?.nine ?? 0)) },
  };

  // ---- B: the rows without a chance
  const bare = rows.filter((r) => r.reason.type === "divergence"), key = (r: (typeof bare)[number]) => `${r.leg.venue}|${r.leg.id}`;
  const table = async (t: string): Promise<Set<string>> => {
    if (!bare.length) return new Set();
    const rs = (await sql.query(`select distinct t.venue, t.id from ${t} t join unnest($1::text[], $2::text[]) as k(venue, id) on t.venue = k.venue and t.id = k.id`, [bare.map((r) => r.leg.venue), bare.map((r) => r.leg.id)]).catch(() => [])) as Row[];
    return new Set(rs.map((r) => `${r.venue}|${r.id}`));
  };
  const [ours, lines, facts] = await Promise.all([
    Promise.all(OUR_TABLES.map(async (t) => [t, await table(t)] as const)),
    import("@/lib/kpm166/lines.server").then((m) => m.gameLines(sql, now)).catch(() => new Map<string, unknown>()),
    bare.length ? (sql.query(`select b.venue, b.id, b.category from bets b join unnest($1::text[], $2::text[]) as k(venue, id) on b.venue = k.venue and b.id = k.id`, [bare.map((r) => r.leg.venue), bare.map((r) => r.leg.id)]) as Promise<Row[]>) : Promise.resolve([] as Row[]),
  ]);
  const about = new Map(facts.map((r) => [`${r.venue}|${r.id}`, String(r.category ?? "") || "not known"]));
  const held = (r: (typeof bare)[number]) => added.spare?.[r.key] ? `fresh, ${added.spare[r.key].from === "ours" ? "our own coin chance" : "from other sources"}` : added.looked?.[r.key] === "old" ? "only an old one from other sources" : lines.has(key(r)) ? "a bookmakers' line, not used" : ours.some(([, s]) => s.has(key(r))) ? "one of ours written down earlier, not used" : "none";
  return {
    ...head, listOf: page.listAt, kalshi,
    noChance: { rows: bare.length, byKind: tally(bare.map((r) => kindOf(r.reason.sentence))), byCategory: tally(bare.map((r) => about.get(key(r)) ?? "no longer listed")), held: tally(bare.map(held)), inOurTables: Object.fromEntries(ours.map(([t, s]) => [t, bare.filter((r) => s.has(key(r))).length])), limitsWithout: before, limitsWith: page.after },
    limits: { freshMin: BEST_PLACES.freshMin, oldMin: 45 },
  };
}
