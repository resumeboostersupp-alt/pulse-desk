// kpm164 (register 2026-12-31-kpm164-one-row-best-price): what is kept beside version 2's stored Best bets list, the
// list a visitor sees while the switch is on, and the counts before and after. Stored rows only: NO OUTSIDE HOST, and no
// ending of a bet is read. The stored lists and every record are written elsewhere and never from here.
import type { Sql } from "@/lib/db";
import { heldSets, setAsideOf, type BestBet, type BestBetsPart, type LockIn, type PairIn, type VenueId } from "@/lib/best-bets";
import { shownBest } from "@/lib/best-bets-shown";
import { laterReads, withHot, type HotQuote } from "@/lib/bets-board";
import { readSwitch } from "@/lib/kpm156/reading.server";
import { easyApart, isOld, laterQuotes, nearOf, ONE_ID, oneList, SAME_PLACE, wanted, type Added, type Quote, type Quotes } from "@/lib/kpm164/one-row";
import { NEWER_ID, NEWER_SWITCH_KEY, oldBySource, ownForOld, withSwitch } from "@/lib/kpm170/newer.server";
import { keepNames, placeReads, withSpare } from "@/lib/kpm173/places.server";
import { legsBySet } from "@/lib/kpm182/sets";
import { spareOf, type Spare, type ViewNow } from "@/lib/kpm173/spare";
import { checkPairs, pairId } from "@/lib/pair-check.server";
import { openPicks, shutNow, type ShutStore } from "@/lib/shut-markets";

/** kv: {on, since}. Absent or on: false = the page as it was. */
export const ONE_SWITCH_KEY = "best-bets-one-switch";
export const ONE_KEY = "best-bets-one";
/** A page never waits longer than this for the newest prices; it then uses the ones kept with the list. */
const WAIT_MS = 500;
const KEPT_MS = 60_000;

const parsed = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : v ?? null) as T | null; } catch { return null; } };
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = (x: unknown): string | null => { const t = x == null ? NaN : new Date(x as string).getTime(); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const read = async <T,>(sql: Sql, key: string): Promise<T | null> => parsed<T>(((await sql.query(`select value from kv where key = $1`, [key]).catch(() => [])) as Array<{ value: unknown }>)[0]?.value);
const split2 = (k: string): [string, string] => [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];

/** The newest price held of each listing: its stored row, under the later of the boards' own re-reads. */
export async function newestQuotes(sql: Sql, keys: readonly string[], reads?: ReadonlyMap<string, HotQuote>): Promise<Quotes> {
  if (!keys.length) return {};
  const list = keys.map(split2);
  const [rows, hot, own] = await Promise.all([
    sql.query(`select b.venue, b.id, b.url, b.price, b.bid, b.ask, b.bid_size, b.ask_size, b.fee_rate, b.seen_at from unnest($1::text[], $2::text[]) as x(venue, id) join bets b on b.venue = x.venue and b.id = x.id`, [list.map((x) => x[0]), list.map((x) => x[1])]) as Promise<Array<Record<string, unknown>>>,
    reads ?? import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).catch(() => new Map<string, HotQuote>()),
    // kpm173: the prices read for this page alone; none while that switch is off.
    placeReads(sql),
  ]);
  const base = rows.map((r) => ({ venue: String(r.venue), id: String(r.id), url: String(r.url ?? ""), price: num(r.price), bid: num(r.bid), ask: num(r.ask), bidSize: num(r.bid_size), askSize: num(r.ask_size), feeRate: num(r.fee_rate), seenAt: iso(r.seen_at) }));
  return Object.fromEntries(withHot(base, laterReads(hot, own)).map((r): [string, Quote] => [`${r.venue}|${r.id}`, { url: r.url, bid: r.bid, ask: r.ask, bidSize: r.bidSize, askSize: r.askSize, feeRate: r.feeRate, at: r.seenAt }]));
}

export type Heard = {
  pairs: readonly PairIn[]; locks: readonly LockIn[]; twins: ReadonlyArray<{ of: string; row: BestBet }>;
  /** The outside view of each outcome looked at, by "venue|id". */
  views: ReadonlyMap<string, ViewNow>;
  /** Our own figures' near end for a side, by "venue|id|side". */
  ours: ReadonlyMap<string, number>;
};
/** What is kept beside a stored list: the listings that are one bet, the ones that only look it, and the near end of each range. */
export async function addedFor(sql: Sql, part: BestBetsPart, heard: Heard, reads: ReadonlyMap<string, HotQuote>, now: number): Promise<Added> {
  const row = new Map(part.rows.map((r) => [r.key, r])), twins = heard.twins.filter((t) => row.has(t.of)), all = [...part.rows, ...twins.map((t) => t.row)];
  const ids = new Set(all.flatMap((r) => [r.leg, ...(r.second ? [r.second] : [])]).filter((l) => l.id).map((l) => `${l.venue}|${l.id}`));
  const added: Added = { v: 1, of: part.at, split: [], mates: {}, near: {}, apart: [], sets: {}, quotes: {} };
  const mate = (k: string, p: string) => { added.mates[`kalshi|${k}`] = `polymarket|${p}`; added.mates[`polymarket|${p}`] = `kalshi|${k}`; };
  for (const p of heard.pairs) {
    const a = `kalshi|${p.kalshi.id}`, b = `polymarket|${p.polymarket.id}`;
    if (!ids.has(a) && !ids.has(b)) continue;
    const aside = setAsideOf(p, now);
    // kpm192: a pair refused only for a point left open is no lock-in; its rows stay joined and priced as they were, and say the point.
    if (!aside || aside.points) mate(p.kalshi.id, p.polymarket.id);
    else if (ids.has(a) && ids.has(b)) added.apart.push({ a, b, easy: easyApart(aside.reason), full: aside.reason });
  }
  // Two listings version 2 put in one row because they rest on one outside figure: the rule check is asked here.
  const across = twins.flatMap((t) => { const l = row.get(t.of)!.leg, o = t.row.leg; return l.venue === o.venue ? [] : [{ t, pair: l.venue === "kalshi" ? { kalshi: l.id, polymarket: o.id } : { kalshi: o.id, polymarket: l.id } }]; });
  const checks = across.length ? await checkPairs(sql, across.map((x) => x.pair), now).catch(() => null) : null;
  const marks = twins.length ? await import("@/lib/rule-marks.server").then((m) => m.ruleMarks(sql, twins.map((t) => t.row.leg))) : new Map<string, { clash?: string[]; starts?: boolean; until?: string }>();
  for (const t of twins) {
    const pair = across.find((x) => x.t === t)?.pair, check = pair ? checks?.get(pairId(pair)) : null, one = check?.same === true || check?.points === true, l = row.get(t.of)!.leg;
    const m = marks.get(`${t.row.leg.venue}|${t.row.leg.id}`);
    added.split.push({ of: t.of, same: one, row: { ...t.row, ...(m?.clash?.length ? { clash: m.clash } : {}), ...(m?.starts ? { starts: [t.row.leg.venue] } : {}), ...(m?.until ? { until: m.until } : {}) } });
    if (pair && one) mate(pair.kalshi, pair.polymarket);
    else added.apart.push({ a: `${l.venue}|${l.id}`, b: `${t.row.leg.venue}|${t.row.leg.id}`, ...(pair ? { easy: easyApart(check?.words ?? ""), full: check?.words ?? "The two listings' rules could not be set side by side just now." } : { easy: SAME_PLACE, full: "Both are on one exchange, and only bets across the two are ever joined." }) });
  }
  for (const r of all) {
    const m = /^(outside-view|model-flag):(kalshi|polymarket):(.+):(yes|no)$/.exec(r.key);
    if (!m) continue;
    const k = `${m[2]}|${m[3]}`, view = heard.views.get(k), near = m[1] === "outside-view" ? (view ? nearOf(view, m[4] as "yes" | "no") : null) : heard.ours.get(`${k}|${m[4]}`) ?? null;
    if (near != null) added.near[r.key] = near;
  }
  for (const l of heard.locks) if (l.kind === "cross" && l.pair) added.sets[`lock-in:set:${l.kind}:${l.title}`] = { ...l.pair, yesOn: l.yesOn ?? null };
  added.setListings = legsBySet(heard.locks, new Set(part.rows.map((r) => r.key)));
  added.quotes = await newestQuotes(sql, wanted(part, added), reads);
  // kpm170: kept whether its switch is on or not, so that the counts can be read first; withSwitch() takes it off again.
  added.newer = await ownForOld(sql, all, now);
  // kpm173: the same for the rows about news and price, for which nobody looked whether a chance is held.
  const bare = all.filter((r) => r.reason.type === "divergence"), coins = bare.length ? await import("@/lib/kpm158/live.server").then((m) => m.coinLines(sql, now)).catch(() => null) : null;
  const spare: Record<string, Spare> = {}, looked: Record<string, "old"> = {};
  for (const r of bare) {
    const k = `${r.leg.venue}|${r.leg.id}`, view = heard.views.get(k), c = coins?.get(k), got = spareOf(view, c ? { p: c.p, low: c.low, high: c.high, at: c.at, settles: c.settles } : undefined);
    if (got) spare[r.key] = got;
    else if (view?.chance != null) looked[r.key] = "old";
  }
  Object.assign(added, { spare, looked });
  return added;
}
/** kpm173: the names of the list's Kalshi bets, kept in the same run; a failure there stops nothing. */
export const keepAllAdded = async (sql: Sql, part: BestBetsPart, added: Added) => { await keepAdded(sql, added); await keepNames(sql, part, added).catch(() => undefined); };
export const keepAdded = (sql: Sql, added: Added, key: string = ONE_KEY) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(added)]);

const kept = new WeakMap<object, { of: string; at: number; p: Promise<Quotes> }>();
/** The newest prices for a list, read at most once a minute; the ones kept with the list when the read fails or is slow. */
async function quotesNow(sql: Sql, part: BestBetsPart, added: Added, now: number): Promise<Quotes> {
  let had = kept.get(sql as object);
  if (!had || had.of !== added.of || now - had.at >= KEPT_MS || now < had.at) {
    had = { of: added.of, at: now, p: newestQuotes(sql, wanted(part, added)) };
    kept.set(sql as object, had);
    had.p.catch(() => kept.delete(sql as object));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Quotes>((done) => { timer = setTimeout(() => done({}), WAIT_MS); });
  const got = await Promise.race([had.p.catch(() => ({}) as Quotes), late]);
  clearTimeout(timer);
  return laterQuotes(added.quotes, got);
}
const shutOf = (store: ShutStore) => (l: { venue: VenueId; id: string; quoteAt: string | null }) => shutNow(store, { venue: l.venue, id: l.id, seenAt: l.quoteAt }) != null;

/** The additions, only while the switch is on; `key`: kpm196 keeps version 3's under its own. Never throws. */
export async function addedOn(sql: Sql, key: string = ONE_KEY): Promise<Added | null> {
  const [sw, added] = await Promise.all([readSwitch(sql, ONE_SWITCH_KEY), read<Added>(sql, key)]);
  return sw.on && added?.v === 1 ? withSpare(sql, await withSwitch(sql, added)) : null;
}
/** The list as shown: `part` as it came when no additions belong to it, or on any failure. */
export async function oneShown(sql: Sql, part: BestBetsPart, added: Added | null, store: ShutStore, now = Date.now()): Promise<BestBetsPart> {
  if (!added || part.view == null || added.of !== part.at) return part;
  try {
    return oneList(part, added, await quotesNow(sql, part, added, now), shutOf(store), now).part;
  } catch {
    return part;
  }
}

type Counts = { rows: number; sameBetTwice: number; withLimit: number; limits: Record<string, number>; prices: Record<VenueId, { read: number; over45Min: number; medianMin: number | null }>; oldAmongFirst15: number };
/** What a visitor's list holds: counts only, no result of a bet. */
export function countsOf(part: BestBetsPart, added: Added, now: number): Counts {
  const rows = shownBest(part, now).part.rows, ages: Record<VenueId, Array<number | null>> = { kalshi: [], polymarket: [] }, limits: Record<string, number> = {};
  const seen = new Set<string>();
  let twice = 0;
  for (const r of rows) {
    for (const l of [r.leg, ...(r.second ? [r.second] : [])]) if (l.id) ages[l.venue].push(l.quoteAt ? (now - Date.parse(l.quoteAt)) / 60_000 : null);
    if (r.one) { const k = r.one.limit.is === "none" ? `none: ${r.one.limit.why}` : r.one.limit.is; limits[k] = (limits[k] ?? 0) + 1; }
    const name = (l: { venue: VenueId; id: string }) => { const k = `${l.venue}|${l.id}`, m = added.mates[k]; return m && m < k ? m : k; };
    const pair = r.setLegs.length ? added.sets[r.key] : undefined;
    const key = pair ? `both|kalshi|${pair.kalshi}|yes on ${pair.yesOn}` : r.second ? `both|${[r.leg, r.second].filter((l) => l.venue === "kalshi").map((l) => `kalshi|${l.id}`)[0]}|yes on ${r.leg.side === "yes" ? r.leg.venue : r.second.venue}` : r.leg.id ? `${name(r.leg)}|${r.leg.side}` : r.key;
    if (seen.has(key)) twice++;
    seen.add(key);
  }
  const say = (xs: Array<number | null>) => { const s = xs.filter((x): x is number => x != null).sort((a, b) => a - b); return { read: xs.length, over45Min: xs.filter((x) => x == null || x > 45).length, medianMin: s.length ? Math.round(s[Math.floor((s.length - 1) / 2)]) : null }; };
  return { rows: rows.length, sameBetTwice: twice, withLimit: rows.filter((r) => r.one && r.one.limit.is !== "none").length, limits, prices: { kalshi: say(ages.kalshi), polymarket: say(ages.polymarket) }, oldAmongFirst15: rows.slice(0, 15).filter((r) => isOld(r.leg.quoteAt, now) || (r.second != null && isOld(r.second.quoteAt, now))).length };
}

/** kpm173: the page's list as it stands, whether its switches are on or not, and the limits of the rows about news and price with a held chance and without. */
export async function pageNow(sql: Sql, now: number): Promise<{ rows: BestBet[]; added: Added; listAt: string; before: Record<string, number>; after: Record<string, number> } | null> {
  const [added, two, store] = await Promise.all([read<Added>(sql, ONE_KEY), read<{ part: BestBetsPart }>(sql, "best-bets-2"), import("@/lib/shut-markets.server").then((m) => m.readShut(sql)).catch(() => ({}) as ShutStore)]);
  if (!two || !added || added.of !== two.part.at) return null;
  const part = heldSets(two.part, now), quotes = laterQuotes(added.quotes, await newestQuotes(sql, wanted(part, added))), { spare: _spare, ...without } = added;
  const shown = (a: Added) => (openPicks({ bets: { candidates: 0, rows: [] }, best: oneList(part, a, quotes, shutOf(store), now).part }, store).best as BestBetsPart).rows;
  const limits = (rows: readonly BestBet[]) => { const got: Record<string, number> = {}; for (const r of rows) if (r.one && r.reason.type === "divergence") { const k = r.one.limit.is === "none" ? `none: ${r.one.limit.why}` : r.one.limit.is; got[k] = (got[k] ?? 0) + 1; } return got; };
  const rows = shown(added);
  return { rows, added, listAt: part.at, before: limits(shown(without)), after: limits(rows) };
}

/** kpm170: the rows whose outside figure is old, by source, and what their limit says with our own coin chance and without. Read only. */
export async function newerStatus(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const [sw, one, added, two] = await Promise.all([readSwitch(sql, NEWER_SWITCH_KEY), readSwitch(sql, ONE_SWITCH_KEY), read<Added>(sql, ONE_KEY), read<{ at: string; part: BestBetsPart }>(sql, "best-bets-2")]);
  const head = { ok: true, ...sw, register: NEWER_ID, needs: { oneRowOn: one.on }, storedListAt: two?.at ?? null, addedTo: added?.of ?? null };
  if (!two || !added || added.of !== two.part.at) return { ...head, note: "Nothing is kept beside the stored list yet: the next half-hourly run makes it." };
  const part = heldSets(two.part, now), quotes = laterQuotes(added.quotes, await newestQuotes(sql, wanted(part, added))), { newer: _newer, ...without } = added;
  const limits = (a: Added) => { const got: Record<string, number> = {}; for (const r of oneList(part, a, quotes, () => false, now).part.rows) if (r.noFresh && r.one) { const k = r.one.limit.is === "none" ? `none: ${r.one.limit.why}` : r.one.limit.is; got[k] = (got[k] ?? 0) + 1; } return got; };
  return { ...head, chancesKept: Object.keys(added.newer ?? {}).length, old: oldBySource([...part.rows, ...added.split.filter((s) => !s.same).map((s) => s.row)], added), limitsWithout: limits(without), limitsWith: limits(added) };
}

/** The switch, and the list before and after in counts, worked out whether it is on or not. Read only. */
export async function oneStatus(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const [sw, added, two, view2, store] = await Promise.all([readSwitch(sql, ONE_SWITCH_KEY), read<Added>(sql, ONE_KEY), read<{ at: string; part: BestBetsPart }>(sql, "best-bets-2"), readSwitch(sql, "outside-view-2"), import("@/lib/shut-markets.server").then((m) => m.readShut(sql)).catch(() => ({}) as ShutStore)]);
  const head = { ok: true, ...sw, register: ONE_ID, needs: { outsideView2On: view2.on }, storedListAt: two?.at ?? null, addedTo: added?.of ?? null };
  if (!two || !added || added.of !== two.part.at) return { ...head, note: "Nothing is kept beside the stored list yet: the next half-hourly run makes it." };
  const part = heldSets(two.part, now), quotes = laterQuotes(added.quotes, await newestQuotes(sql, wanted(part, added)));
  const open = (p: BestBetsPart) => openPicks({ bets: { candidates: 0, rows: [] }, best: p }, store).best as BestBetsPart;
  const got = oneList(part, added, quotes, shutOf(store), now), after = open(got.part), before = open(part);
  const names = (p: BestBetsPart) => new Set(p.rows.flatMap((r) => [r, ...(r.one?.sets ?? [])]).flatMap((r) => (r.leg.id ? [r.leg, ...(r.second ? [r.second] : []), ...(r.other ? [{ ...r.other, side: r.leg.side }] : []), ...(r.twins ?? []).map((t) => ({ ...t, side: r.leg.side }))].map((l) => `${l.venue}|${l.id}|${l.side}`) : [r.key])));
  const have = names(got.part);
  return { ...head, before: countsOf(before, added, now), after: countsOf(after, added, now), joined: got.joined, ownRow: got.split, notShownAfter: [...names(part)].filter((k) => !have.has(k)).length, otherExchangeNow: got.part.rows.filter((r) => { const was = part.rows.find((x) => x.key === r.key); return was != null && was.leg.venue !== r.leg.venue; }).length, setsWithUnknownWay: Object.values(added.sets).filter((s) => !s.yesOn).length, notSameBut: added.apart.length };
}
