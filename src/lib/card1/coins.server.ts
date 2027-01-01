// card1 (register 2026-12-31-card1-coin-cards-rule and -forward): the step behind /api/jobs?mode=coin-cards-make, called by the
// Watch right after the collector's lanes, when the coin's price and the bets' prices have just been stored together. OFF until
// switched on. Stored rows only: no exchange is asked. It reads the list of questions kpm158's own step kept and works the same
// chance out again on the newest stored coin price; it writes into bet_shown and one stored value, never into kpm158's rows.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import { withHot, type HotQuote } from "../bets-board.ts";
import { hasColumn } from "../game-start.server.ts";
import { NEED, pastOf, type Past } from "../kpm158/chance.ts";
import { isRead, readCoin } from "../kpm158/question.ts";
import type { KeptCoins } from "../kpm158/show.ts";
import { partShut } from "../shut-markets.ts";
import { atQuote, chooseCards, laterState, putAside, stillTold, WHY, type Card, type Why } from "../kpm157/card.ts";
import { amountB, limitB } from "../kpm157/card-b.ts";
import { COIN_KIND, RULE } from "../kpm157/kinds.ts";
import { cardRow } from "../kpm157/shown.ts";
import { cardSwitch, endings, kv, PICTURE_OLD_MIN, put, shownBefore, soFar, writeShown } from "../kpm157/store.server.ts";
import { closedCard, type SoFar } from "../kpm157/words.ts";
import { withCoinQuotes } from "../card3/places.server.ts";
import { coinReason, countAges } from "../kpm188/places.server.ts";
import { countCents } from "../kpm189/cents.server.ts";
import { lookedWords } from "../card3/empty.ts";
import { eventsOf, markBuys } from "../card11/look.ts";
import { COIN, COIN_FULL, coinIn, coinMaker, forDay, PAST_LINE, pastLine, type CoinAsk } from "./coins.ts";
import { COIN_CARDS_ID, COIN_JUDGE, COIN_RULE_ID } from "./ids.ts";

export const COIN_SWITCH_KEY = "card1-coins-switch", COIN_PICTURE_KEY = "card1-coin-cards";
const MIN = 60_000, HOUR = 60 * MIN, KEEP_DAYS_AFTER_JUDGE = 90;
const iso = (t: number) => new Date(t).toISOString();

export type CoinCounts = { at: string; listed: number; checked: number; cards: number; none: Partial<Record<Why, number>>; coinPriceMinutes: Record<string, number | null>; written: number; notWritten: number; programsDiffer: number; note: string };
export type CoinPicture = { v: 1; at: string; cards: Card[]; past: Card[]; counts: CoinCounts; soFar: SoFar };

export const coinSwitchCards = async (sql: Sql) => (await import("../kpm156/reading.server.ts")).readSwitch(sql, COIN_SWITCH_KEY);
export async function setCoinCards(sql: Sql, on: boolean) {
  if (on && !(await hasColumn(sql, "bet_shown", "got_at"))) return { ok: false, note: "migration 0399 has not run" };
  return { ok: true, ...(await (await import("../kpm156/reading.server.ts")).setSwitch(sql, COIN_SWITCH_KEY, on)) };
}

/** The coins' own stored prices of the last 30 days, newest first in time; the same rows kpm158's step reads. */
async function pasts(sql: Sql, now: number): Promise<Record<"BTC" | "ETH", Past | null>> {
  const points = (await sql.query(`select symbol, at, price::float8 as price from price_points where symbol in ('BTC-USD', 'ETH-USD') and at > $1::timestamptz and at <= $2::timestamptz order by at`, [iso(now - (NEED.moves + 3) * HOUR), iso(now)])) as Array<{ symbol: string; at: string; price: number }>;
  const of = (s: string) => pastOf(points.filter((x) => x.symbol === s).map((x) => ({ at: new Date(x.at).getTime(), price: Number(x.price) })));
  return { BTC: of("BTC-USD"), ETH: of("ETH-USD") };
}

type Read = { asks: CoinAsk[]; listed: number; past: Record<"BTC" | "ETH", Past | null>; note: string };
export async function readNow(sql: Sql, now: number): Promise<Read> {
  const [{ shownCoins, coinSwitch }, { readShut }, { newestAll }] = await Promise.all([import("../kpm158/live.server.ts"), import("@/lib/shut-markets.server"), import("@/lib/bets-board.server")]);
  const kept: KeptCoins | null = (await coinSwitch(sql)).record ? await shownCoins(sql, now) : null, past = await pasts(sql, now);
  if (!kept) return { asks: [], listed: 0, past, note: "no fresh chance of ours: one of kpm158's switches is off, or its last run is over an hour old" };
  // A little wider than the rule, so that a question just outside it is counted with its reason.
  const keys = Object.entries(kept.rows).filter(([, r]) => r[3] > now + (COIN.fromHours - 2) * HOUR && r[3] < now + (COIN.toHours + 2) * HOUR).map(([k]) => { const [venue, ...id] = k.split("|"); return [venue, id.join("|")] as const; });
  if (!keys.length) return { asks: [], listed: 0, past, note: "" };
  const [stored, newest, shut] = await Promise.all([
    sql.query(`select b.venue, b.id, b.event, b.outcome, b.price::float8 as price, b.bid::float8 as bid, b.ask::float8 as ask, b.bid_size::float8 as bid_size, b.ask_size::float8 as ask_size, b.fee_rate::float8 as fee_rate, b.closes_at, b.seen_at, r.rule
      from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id where (b.venue, b.id) in (select * from unnest($1::text[], $2::text[]))`, [keys.map((k) => k[0]), keys.map((k) => k[1])]) as Promise<unknown> as Promise<Array<Record<string, unknown>>>,
    newestAll(sql).catch(() => new Map<string, HotQuote>()).then((m) => withCoinQuotes(sql, m)), readShut(sql).catch(() => ({}))]);
  const n = (x: unknown) => (x == null ? null : Number(x));
  const rows = withHot(stored.map((r) => ({ venue: String(r.venue), id: String(r.id), event: String(r.event), outcome: String(r.outcome), rule: r.rule == null ? null : String(r.rule), closes: r.closes_at == null ? null : iso(new Date(r.closes_at as string).getTime()), price: n(r.price), bid: n(r.bid), ask: n(r.ask), bidSize: n(r.bid_size), askSize: n(r.ask_size), feeRate: n(r.fee_rate), seenAt: r.seen_at == null ? null : iso(new Date(r.seen_at as string).getTime()) })), newest);
  const asks = partShut(rows, shut).open.flatMap((r): CoinAsk[] => {
    const q = readCoin(r), p = isRead(q) ? past[q.coin] : null;
    return isRead(q) && p ? [{ venue: r.venue, id: r.id, read: q, past: p, bid: r.bid, ask: r.ask, bidSize: r.bidSize, askSize: r.askSize, feeRate: r.feeRate, seenAt: r.seenAt }] : [];
  });
  return { asks, listed: keys.length, past, note: asks.length ? "" : "no question could be set beside a stored coin price" };
}

/** The second program over every card made now: never above the older rule's limit, never more than its amount. */
export const coinsDiffer = (cards: readonly Card[]) => cards.filter((c) => {
  const most = limitB(c.near, c.venue, c.feeRate), b = amountB(c, RULE.practice, COIN_FULL.event, COIN_FULL.day);
  return most == null || c.limit > most + 1e-9 || c.price > c.limit + 1e-9 || (!c.firstAt && c.practice.shares > b.shares);
}).length;

/** card11: the settling times that also carry a BUY on the boards, from the BUYs written down as shown in the last runs. Read here, so the page reads nothing more. */
async function buyEvents(sql: Sql, list: ReadonlyArray<{ venue: string; id: string; eventKey: string }>, now: number): Promise<Set<string>> {
  const rows = list.length ? ((await (sql.query(`select distinct venue, id from bet_shown where what = 'buy' and last_at > $3::timestamptz - interval '${PICTURE_OLD_MIN} minutes' and (venue, id) in (select * from unnest($1::text[], $2::text[]))`, [list.map((x) => x.venue), list.map((x) => x.id), iso(now)]) as Promise<unknown>).catch(() => [])) as Array<{ venue: string; id: string }>) : [];
  return eventsOf(list, new Set(rows.map((r) => `${r.venue}|${r.id}`)));
}

/** One run. `dry`: work it out and count, write nothing; it does so with this part's switch off as well. */
export async function makeCoinCards(sql: Sql, now = Date.now(), opts: { dry?: boolean } = {}): Promise<{ ok: boolean; on: boolean; counts?: CoinCounts; note?: string }> {
  const [cards, own, table] = await Promise.all([cardSwitch(sql), coinSwitchCards(sql), hasColumn(sql, "bet_shown", "got_at")]), on = cards.on && own.on;
  if (!opts.dry && (!on || !table)) return { ok: true, on, note: on ? "migration 0399 has not run" : "off: nothing is written or shown" };
  const r = await readNow(sql, now), had = table ? await shownBefore(sql, now, "coins") : [], make = coinMaker(r.asks), list = r.asks.flatMap((q) => coinIn(q) ?? []);
  // kpm188: a bet nobody offers on both sides is counted as that, not as an old price; the same rule while its switch is off.
  const say = await coinReason(sql, make);
  const none: Partial<Record<Why, number>> = {}, made: Card[] = [];
  const add = (w: Why, n = 1) => { none[w] = (none[w] ?? 0) + n; };
  // The cap runs over a settling day, so each day is chosen by itself.
  for (const day of [...new Set(list.map((x) => x.eventDay))].sort()) {
    const c = chooseCards(list.filter((x) => x.eventDay === day), forDay(had, day), now, say, COIN_FULL);
    made.push(...c.cards);
    for (const o of Object.values(c.none)) for (const [w, n] of Object.entries(o) as Array<[Why, number]>) add(w, n);
  }
  const age = (p: Past | null) => (p ? Math.round((now - p.at) / MIN) : null);
  const counts: CoinCounts = { at: iso(now), listed: r.listed, checked: list.length, cards: made.length, none, coinPriceMinutes: { BTC: age(r.past.BTC), ETH: age(r.past.ETH) }, written: 0, notWritten: 0, programsDiffer: coinsDiffer(made), note: r.note };
  if (opts.dry) return { ok: true, on, counts };
  await countAges(sql, list, now);
  await countCents(sql, "coins", list, make, now);
  const w = await writeShown(sql, made.map((x) => cardRow(x, closedCard(x))), now, COIN.rowsPerDay, "coins");
  counts.written = w.added.get("card") ?? 0;
  counts.notWritten = w.left;
  if (w.left) add("recordFull", w.left);
  await sql.query(`delete from bet_shown where what = 'card' and kind = $3 and first_at < $1::date and $2::timestamptz > $1::date + interval '${KEEP_DAYS_AFTER_JUDGE} days'`, [COIN_JUDGE.on, iso(now), COIN_KIND.kind]);
  const shown = markBuys(made.filter((x) => w.have.has(`card|${x.key}`)), await buyEvents(sql, list, now)).map((x) => ({ ...x, firstAt: x.firstAt ?? iso(now) }));
  const old = await kv<CoinPicture>(sql, COIN_PICTURE_KEY), keys = new Set(shown.map((x) => x.key)), fresh = new Map(list.map((x) => [`${x.venue}|${x.id}`, x]));
  const before = [...(old?.cards ?? []), ...(old?.past ?? [])].filter((x, i, all) => !keys.has(x.key) && stillTold(x, now) && all.findIndex((y) => y.key === x.key) === i);
  const ends = await endings(sql, before, now, { on: COIN_JUDGE.on, id: COIN_CARDS_ID, parts: 2 });
  const past = before.map((x) => laterState({ ...x, state: "PRACTICE ONLY", stateWhy: null }, now, fresh.get(`${x.venue}|${x.id}`) ?? null, COIN_JUDGE.on, ends.free, ends.won.get(x.key) ?? null, make)).map((x) => putAside(x, fresh.has(`${x.venue}|${x.id}`))).slice(0, 40);
  await put(sql, COIN_PICTURE_KEY, { v: 1, at: iso(now), cards: shown, past, counts, soFar: await soFar(sql, now, "coins") } satisfies CoinPicture);
  return { ok: true, on, counts };
}

/** Why there is no coin card: the last run's own counts, with its age (card3/empty.ts). */
export function whyNoCoin(p: CoinPicture | null, now: number): string {
  if (!p || now - Date.parse(p.at) > PICTURE_OLD_MIN * MIN) return "Our last look at the Bitcoin and Ether bets is too old to use.";
  const { checked, none, cards } = p.counts;
  if (!checked) return p.counts.note ? "We have no fresh chance for Bitcoin and Ether bets right now." : "No Bitcoin or Ether bet ends in the next 8 to 24 hours.";
  return lookedWords({ at: p.counts.at, checked, cards, none }, "Bitcoin and Ether", now);
}

/** What the page adds to its cards; null while a switch is off. A newer stored price of the coin or the bet can only turn a card to PASS. */
export async function coinView(sql: Sql, now: number): Promise<{ cards: Card[]; past: Card[]; why: string; soFar: SoFar; at: string | null } | null> {
  if (!(await coinSwitchCards(sql)).on) return null;
  const pic = await kv<CoinPicture>(sql, COIN_PICTURE_KEY), p = pic?.v === 1 ? pic : null, held = p?.cards ?? [];
  const [newest, coins] = held.length ? await Promise.all([
    import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).catch(() => new Map<string, HotQuote>()).then((m) => withCoinQuotes(sql, m)),
    (sql.query(`select distinct on (symbol) symbol, at, price::float8 as price from price_points where symbol in ('BTC-USD', 'ETH-USD') and at > $1::timestamptz and at <= $2::timestamptz order by symbol, at desc`, [iso(now - 2 * HOUR), iso(now)]) as Promise<unknown> as Promise<Array<{ symbol: string; at: string; price: number }>>).catch(() => []),
  ]) : [new Map<string, HotQuote>(), []];
  const all = held.map((c): Card => {
    const later = laterState(c, now, null, COIN_JUDGE.on, false, null);
    if (later.state === "DONE" || later.state === "PASS") return later;
    const q = atQuote(c, newest.get(`${c.venue}|${c.id}`));
    if (q.state === "PASS") return q;
    const coin = coins.find((x) => x.symbol === `${c.coin!.coin}-USD`);
    if (coin && new Date(coin.at).getTime() > Date.parse(c.coin!.at) && pastLine(c.coin!, Number(coin.price))) return { ...c, state: "PASS", stateWhy: PAST_LINE(c.coin!.name) };
    return c;
  });
  const live = (c: Card) => c.state === "BET" || c.state === "PRACTICE ONLY";
  const past = (p?.past ?? []).map((c): Card => { const x = laterState({ ...c, stateWhy: null }, now, null, COIN_JUDGE.on, false, null); return x.state === "DONE" ? (c.state === "DONE" ? c : x) : c; });
  return { cards: all.filter(live), past: [...all.filter((c) => !live(c)), ...past], why: whyNoCoin(p, now), soFar: p?.soFar ?? { cards: 0, games: 0, over: 0 }, at: p?.at ?? null };
}

/** Counts only: the switch, the last run and the rows written. No result is read. */
export async function coinCardStatus(sql: Sql, now: number) {
  const on = await coinSwitchCards(sql), p = await kv<CoinPicture>(sql, COIN_PICTURE_KEY);
  return { ...on, rule: COIN_RULE_ID, judgedOn: COIN_JUDGE.on, madeAt: p?.at ?? null, minutesOld: p ? Math.round((now - Date.parse(p.at)) / MIN) : null, cardsNow: p?.cards.length ?? 0, lastRun: p ? { ...p.counts, whyNot: Object.fromEntries(Object.entries(p.counts.none).map(([w, n]) => [WHY[w as Why], n])) } : null, soFar: p?.soFar ?? null };
}
