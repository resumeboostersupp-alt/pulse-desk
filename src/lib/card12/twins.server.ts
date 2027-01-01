// card12: how many open game bets stand on both exchanges, how many of those are shown to be ONE bet by both stored rules, how old the
// two prices are at one moment, and how many of the cards written down lately had such a twin. Counts, and the sentences that
// decide them, to be read by eye. Stored rows only: no exchange is asked, nothing is written, no result is read. On request only.
import type { HotQuote } from "../bets-board.ts";
import { storedTerms } from "../bet-terms.ts";
import { LEAGUES } from "../card2/ids.ts";
import { heldSentences, type HeldRule } from "../card20/rules.ts";
import type { Sql } from "../db.ts";
import { namesOf } from "../plain/rule-points.ts";
import { answerOf, pairsOf, readAll, tally, whyNotOne, type Listing, type Pair } from "./twins.ts";

export const TWINS = { rows: 15_000, cardDays: 7, /** one bet on both for a card a day, on average, before a line is worth building */ needADay: 1, sentences: 12 } as const;
const SERIES = Object.keys(LEAGUES).flatMap((l) => ["GAME", "SPREAD", "TOTAL"].map((k) => `KX${l}${k}`));
const iso = (x: unknown) => { const t = x == null ? NaN : new Date(x as string).getTime(); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const num = (x: unknown) => (x == null ? null : Number(x));

async function openGames(sql: Sql, now: number): Promise<{ rows: Listing[]; cut: boolean }> {
  const newest = await import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).catch(() => new Map<string, HotQuote>());
  const got = (await sql.query(
    `select b.venue, b.id, b.event, b.outcome, b.other, b.closes_at, r.terms->>'game' as game, b.bid::float8 as bid, b.ask::float8 as ask, b.fee_rate::float8 as fee_rate, b.seen_at
       from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id
      where b.closes_at > $1::timestamptz and b.closes_at < $1::timestamptz + interval '9 days' and b.seen_at > $1::timestamptz - interval '12 hours'
        and ((b.venue = 'kalshi' and split_part(b.id, '-', 1) = any($2::text[])) or (b.venue = 'polymarket' and b.event ~* '\\mvs\\M' and b.event ~ '^[^:|]+(: (Spread|O/U)[^|]*)?$'))
      order by b.venue, b.id limit ${TWINS.rows}`, [new Date(now).toISOString(), SERIES])) as Array<Record<string, unknown>>;
  return { cut: got.length >= TWINS.rows, rows: got.map((r): Listing => {
    const q = { venue: String(r.venue), id: String(r.id), event: String(r.event), outcome: String(r.outcome), closes: iso(r.closes_at), rule: null, game: r.game == null ? null : String(r.game) }, seen = iso(r.seen_at), l = newest.get(`${q.venue}|${q.id}`);
    const later = l && !(Date.parse(l.at) <= Date.parse(seen ?? ""));
    return { q, other: String(r.other ?? ""), bid: later ? l.bid : num(r.bid), ask: later ? l.ask : num(r.ask), feeRate: num(r.fee_rate), seenAt: later ? l.at : seen };
  }) };
}
/** The stored rules of both listings of each pair, laid on the pair. */
async function withRules(sql: Sql, pairs: readonly Pair[]): Promise<Pair[]> {
  if (!pairs.length) return [];
  const legs = pairs.flatMap((p) => [p.kalshi.q, p.polymarket.q]);
  const got = (await sql.query(`select r.venue, r.id, r.rule, to_jsonb(r)->'terms' as terms from unnest($1::text[], $2::text[]) as x(venue, id) join bet_rules r on r.venue = x.venue and r.id = x.id`, [legs.map((q) => q.venue), legs.map((q) => q.id)])) as Array<{ venue: string; id: string; rule: string | null; terms: unknown }>;
  const held = new Map(got.map((r): [string, HeldRule] => [`${r.venue}|${r.id}`, { rule: r.rule, terms: storedTerms(r.venue, r.rule, r.terms) }]));
  const on = (l: Listing): Listing => ({ ...l, held: held.get(`${l.q.venue}|${l.q.id}`) });
  return pairs.map((p) => ({ ...p, kalshi: on(p.kalshi), polymarket: on(p.polymarket) }));
}
/** Each sentence on a move or a call-off once, with how many of the listings hold it and how it was read: to be checked by eye. */
function sentences(pairs: readonly Pair[]) {
  const by = new Map<string, { venue: string; says: string; moved: string | null; off: string | null; listings: number }>();
  for (const p of pairs) for (const l of [p.kalshi, p.polymarket]) for (const s of l.held ? heldSentences(l.held) : []) {
    if (!namesOf(s).some((x) => x === "moved" || x === "off")) continue;
    const key = `${l.q.venue}|${s}`, alone = { rule: s, terms: null }, had = by.get(key);
    if (had) had.listings++;
    else by.set(key, { venue: l.q.venue, says: s, moved: answerOf(alone, "moved"), off: answerOf(alone, "off"), listings: 1 });
  }
  return [...by.values()].sort((a, b) => b.listings - a.listings).slice(0, TWINS.sentences);
}
const count = (xs: readonly string[]) => Object.fromEntries([...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]));

export async function twinsStatus(sql: Sql, now = Date.now()) {
  const open = await openGames(sql, now), read = readAll(open.rows), found = pairsOf(read), pairs = await withRules(sql, found.pairs), one = pairs.filter((p) => !whyNotOne(p).length);
  const has = await sql.query(`select to_regclass('bet_shown') is not null as yes`) as Array<{ yes: boolean }>;
  const cards = has[0]?.yes ? (await sql.query(`select distinct venue, id, kind from bet_shown where what = 'card' and first_at > $1::timestamptz - interval '${TWINS.cardDays} days' and first_at <= $1::timestamptz`, [new Date(now).toISOString()])) as Array<{ venue: string; id: string; kind: string }> : [];
  const legs = (list: readonly Pair[]) => new Set(list.flatMap((p) => [p.kalshi, p.polymarket].map((l) => `${l.q.venue}|${l.q.id}`))), anyLeg = legs(pairs), oneLeg = legs(one), stillOpen = new Set(open.rows.map((r) => `${r.q.venue}|${r.q.id}`));
  const names = cards.map((c) => `${c.venue}|${c.id}`), at = (v: string) => read.filter((r) => r.row.q.venue === v).length;
  return {
    ok: true, at: new Date(now).toISOString(), rowsLookedAt: open.rows.length, cutShort: open.cut,
    gameBetsRead: { kalshi: at("kalshi"), polymarket: at("polymarket") }, severalOnOneSide: found.several,
    onBoth: tally(pairs, now),
    byKind: Object.fromEntries([...new Set(pairs.map((p) => `${p.league} ${p.kind}`))].sort().map((k) => [k, tally(pairs.filter((p) => `${p.league} ${p.kind}` === k), now)])),
    whyNotOneBet: count(pairs.flatMap(whyNotOne)), sentences: sentences(pairs),
    cards: { days: TWINS.cardDays, written: names.length, byKind: count(cards.map((c) => c.kind)), stillOpen: names.filter((n) => stillOpen.has(n)).length, listedOnBoth: names.filter((n) => anyLeg.has(n)).length, oneBetOnBoth: names.filter((n) => oneLeg.has(n)).length },
    buildALineFrom: `${TWINS.needADay} card a day with one bet on both, on average`,
    note: "Counts of stored rows only. oneBet: both stored rules say the same of a game moved or called off (and of a tie in football); a silent rule is never taken for the same. cards: only those whose bet is still open can be set beside the other exchange. Coins and weather are not here: their two exchanges read different sources.",
  };
}
