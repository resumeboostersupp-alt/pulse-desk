// kpm184: GET /api/jobs?mode=poly-spreads. How Polymarket writes its open game bets, by league and form; how many of each the readers of
// the running tests take; how many point spreads the new reader (read.ts) can name a team for, and why not the rest; and, were those
// spreads used, how many would have a chance of ours and pass the card's rules. Counts only, from stored rows, on request only: nobody
// is asked, nothing is written and no result is read. Since kpm185 the running hockey, football and basketball records use the new reader.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import { beforeChances } from "../algo29/score-chance.ts";
import { FITS } from "../algo29/fit.ts";
import { FINALS, viewBefore, walkOf } from "../algo29/live.server.ts";
import type { KeptLines } from "../algo29/show.ts";
import { askOf, type Scheduled } from "../algo29/state.ts";
import type { BoardBet, HotQuote } from "../bets-board.ts";
import { storedTerms } from "../bet-terms.ts";
import { askNba, type Game } from "../card7/bets.ts";
import { nbaIn, nbaMaker } from "../card7/cards.ts";
import { kv, readNow, type Quoted } from "../card7/live.server.ts";
import { chance as nbaChance, type Ask } from "../card7/nba.ts";
import { aheadOf, KEPT_KEY, mergeFinals, readList, type Kept } from "../card8/live.server.ts";
import { chance as nflChance } from "../card8/nfl.ts";
import type { Sql } from "../db.ts";
import { cardOf, type CardIn, type Maker } from "../kpm157/card.ts";
import { questionsOf } from "../kpm157/questions.ts";
import type { NhlWeekGame } from "../sports-slate.ts";
import { asNamed, formOf, spreadOf, type Spread } from "./read.ts";
import { givenByFirst } from "./read-b.ts";

export const LIMIT = { rows: 20_000, days: 7, /** a price this near 50 cents cannot tell one side from the other */ unclear: 0.05 } as const;
const DAY = 86_400_000, SEASON = 2027, iso = (t: number) => new Date(t).toISOString(), num = (x: unknown) => (x == null ? null : Number(x));
type Row = Quoted & { eventId: string; rule: string | null; must: string | null };
type League = "NBA" | "NHL" | "NFL";
type Counts = Record<string, number>;
const up = (o: Counts, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

async function openRows(sql: Sql, now: number): Promise<{ rows: Row[]; cut: boolean }> {
  const newest = await import("@/lib/bets-board.server").then((m) => m.newestAll(sql)).catch(() => new Map<string, HotQuote>());
  const got = (await sql.query(
    `select b.venue, b.id, b.event_id, b.event, b.outcome, b.other, b.url, b.bid::float8 as bid, b.ask::float8 as ask, b.bid_size::float8 as bid_size, b.ask_size::float8 as ask_size, b.fee_rate::float8 as fee_rate, b.seen_at, r.rule, to_jsonb(r)->'terms' as terms
       from bets b left join bet_rules r on r.venue = b.venue and r.id = b.id
      where b.seen_at > $1::timestamptz - interval '12 hours' and (b.closes_at is null or b.closes_at > $1::timestamptz)
        and ((b.venue = 'polymarket' and b.event ~* '\\mvs\\M' and b.url ~ '/event/[a-z0-9]+-') or (b.venue = 'kalshi' and b.id ~ '^KX(NBA|NHL|NFL)SPREAD-'))
      order by b.venue desc, b.id limit ${LIMIT.rows}`, [iso(now)])) as Array<Record<string, unknown>>;
  return { cut: got.length >= LIMIT.rows, rows: got.map((r): Row => {
    const venue = String(r.venue), id = String(r.id), seenAt = r.seen_at == null ? null : iso(new Date(r.seen_at as string).getTime()), h = newest.get(`${venue}|${id}`), later = h?.price != null && !(Date.parse(h.at) <= Date.parse(seenAt ?? "")) ? h : null, rule = r.rule == null ? null : String(r.rule);
    return { venue, id, eventId: String(r.event_id ?? ""), event: String(r.event), outcome: String(r.outcome), other: r.other ? String(r.other) : null, url: String(r.url ?? ""), feeRate: num(r.fee_rate), rule, must: rule == null ? null : (storedTerms(venue, rule, r.terms)?.must ?? null),
      bid: later ? later.bid : num(r.bid), ask: later ? later.ask : num(r.ask), bidSize: later?.bidSize !== undefined ? later.bidSize : num(r.bid_size), askSize: later?.askSize !== undefined ? later.askSize : num(r.ask_size), seenAt: later ? later.at : seenAt };
  }) };
}

/** A league's coming games, the older reader on them, and our chance of a spread; `why` where a game has none. */
type Book = { ask: (b: Quoted) => { key: string; ask: Ask } | null; chance: (key: string, q: Ask) => number | string; card: ((b: Row, key: string, q: Ask, p: number) => CardIn | null) | null; make: Maker; start: (key: string) => number };
async function nbaBook(sql: Sql, now: number): Promise<Book> {
  const r = await readNow(sql, now, null), by = new Map(r.ahead.map((x) => [x.g.id, x])), list: Game[] = r.games.games.filter((g) => g.start > now);
  return {
    ask: (b) => { const a = askNba(b, list); return a && { key: a.g.id, ask: a.ask }; },
    chance: (k, q) => { const x = by.get(k); return !x ? "its game is over 48 hours away" : x.why ?? nbaChance(x.seen, q); },
    card: (bet, k, ask, p) => nbaIn({ bet, g: by.get(k)!.g, ask, seen: by.get(k)!.seen, p, share: 0 }, now), make: nbaMaker(new Set()), start: (k) => list.find((g) => g.id === k)!.start,
  };
}
async function nflBook(sql: Sql, now: number): Promise<Book> {
  const list = await readList(sql), kept = await kv<Kept>(sql, KEPT_KEY), ahead = aheadOf(list, mergeFinals(kept?.games ?? [], list.finals), now).filter((x) => x.g.start != null), by = new Map(ahead.map((x) => [x.g.id, x]));
  const games = ahead.map((x) => ({ id: x.g.id, s: { league: "NFL" as const, day: x.g.day, home: x.g.home, away: x.g.away, startsAt: iso(x.g.start!) } }));
  return {
    ask: (b) => { const a = askOf({ ...b, eventId: "" }, games.map((g) => g.s)), g = a && games.find((x) => x.s === a.g); return a && g ? { key: g.id, ask: a.ask } : null; },
    chance: (k, q) => { const x = by.get(k)!; return x.why ?? nflChance(x.seen!, q); }, card: null, make: cardOf, start: (k) => by.get(k)!.g.start!,
  };
}
async function nhlBook(sql: Sql, now: number): Promise<Book> {
  const week = await kv<{ data?: { games?: NhlWeekGame[] } }>(sql, "feed:sports-nhl"), kept = await kv<{ next: string | null; games: Array<[string, string, string, string, string, number, number]> }>(sql, FINALS);
  const coming = (week?.data?.games ?? []).filter((g) => (g.gameType === 2 || g.gameType === 3) && !["PPD", "CNCL", "SUSP"].includes(g.scheduleState) && Date.parse(g.start) > now);
  const games = coming.map((x) => ({ x, s: { league: "NHL", day: x.day, home: x.home.abbrev, away: x.away.abbrev, startsAt: x.start, homeNames: x.home, awayNames: x.away } as Scheduled })), by = new Map(games.map((g) => [g.x.id, g]));
  const walk = coming.length && kept && kept.next == null ? walkOf("NHL", kept.games.map((g) => ({ id: g[0], season: SEASON, day: g[1], home: g[3], away: g[4], homePts: g[5], awayPts: g[6] }))) : null;
  return {
    ask: (b) => { const a = askOf({ ...b, eventId: "" }, games.map((g) => g.s)), g = a && games.find((x) => x.s === a.g); return a && g ? { key: g.x.id, ask: a.ask } : null; },
    chance: (k, q) => {
      if (!walk) return "this season's earlier results are not all read";
      const g = by.get(k)!.x, v = viewBefore("NHL", walk, { id: g.id, season: SEASON, home: g.home.abbrev, away: g.away.abbrev, margin: null });
      return v ? beforeChances("NHL", FITS.NHL.score, v, [q])[0] : "our own view of the game is missing";
    },
    card: (b, k, q, p) => {
      const g = by.get(k)!, lines: KeptLines = { at: iso(now), games: [{ g: g.s, pre: true, home: null, away: null, homeName: g.x.home.common, awayName: g.x.away.common, clock: "", scoreAt: null, why: null, passed: [...FITS.NHL.passedBefore] }], lines: { [`${b.venue}|${b.id}`]: [0, q.kind, p] } };
      return questionsOf([{ ...b, otherName: b.other ?? "" } as unknown as BoardBet], lines).list[0] ?? null;
    }, make: cardOf, start: (k) => Date.parse(by.get(k)!.x.start),
  };
}

const middle = (b: Row) => (b.bid != null && b.ask != null ? (b.bid + b.ask) / 2 : null);
/** What the prices say of the side read: a check beside the count, never the rule. */
export function priceSays(ours: number, kalshi: number): "this way" | "the other way" | "cannot tell" {
  if (Math.abs(ours - 0.5) < LIMIT.unclear || Math.abs(kalshi - 0.5) < LIMIT.unclear) return "cannot tell";
  return Math.abs(ours - kalshi) < Math.abs(ours - (1 - kalshi)) ? "this way" : "the other way";
}

export async function polySpreads(sql: Sql, now = Date.now()) {
  const { rows, cut } = await openRows(sql, now), poly = rows.filter((r) => r.venue === "polymarket"), kalshi = rows.filter((r) => r.venue === "kalshi");
  const books: Record<League, Book> = { NBA: await nbaBook(sql, now), NHL: await nhlBook(sql, now), NFL: await nflBook(sql, now) };
  const written: Record<string, Counts> = {}, read: Record<string, { spreads: number; named: number; leftOut: Counts; firstSideGives: number; programsDiffer: number }> = {};
  const leagueOf = (r: Row) => (/\/event\/([a-z0-9]+)-/.exec(r.url)?.[1] ?? "?").toUpperCase(), got: Array<{ r: Row; s: Spread; league: string }> = [];
  for (const r of poly) {
    const l = leagueOf(r), form = formOf(r.event);
    up((written[l] ??= {}), form);
    if (form !== "spread, no team named") continue;
    const o = (read[l] ??= { spreads: 0, named: 0, leftOut: {}, firstSideGives: 0, programsDiffer: 0 }), s = spreadOf(r, r), b = givenByFirst(r, r);
    o.spreads++;
    if ("why" in s) { up(o.leftOut, s.why); if (b != null) o.programsDiffer++; continue; }
    if (b !== (s.yes ? s.line : -s.line)) { o.programsDiffer++; continue; }
    o.named++;
    if (s.yes) o.firstSideGives++;
    got.push({ r, s, league: l });
  }
  const winner = new Map(poly.filter((r) => formOf(r.event) === "winner" && middle(r) != null).flatMap((r) => [[`${r.eventId}|${r.outcome}`, middle(r)!], [`${r.eventId}|${r.other}`, 1 - middle(r)!]] as Array<[string, number]>));
  const leagues = Object.fromEntries((["NBA", "NHL", "NFL"] as const).map((l) => {
    const book = books[l], mine = poly.filter((r) => leagueOf(r) === l), takes: Record<string, { bets: number; readByTheOlderReader: number }> = {};
    for (const r of mine) { const t = (takes[formOf(r.event)] ??= { bets: 0, readByTheOlderReader: 0 }); t.bets++; if (book.ask(r)) t.readByTheOlderReader++; }
    const onKalshi = new Map(kalshi.flatMap((r) => { const a = r.id.startsWith(`KX${l}`) ? book.ask(r) : null; return a ? [[`${a.key}|${a.ask.side}|${a.ask.line}`, r] as const] : []; }));
    const noChance: Counts = {}, cards: Counts = {}, cardsIfSizesWereKnown: Counts = {}, byKalshi: Counts = {}, byWinner: Counts = {}, games = new Set<string>(), cardGames = new Set<string>();
    let found = 0, wrongSide = 0, withChance = 0, inSeven = 0, alsoOnKalshi = 0, noSize = 0;
    for (const { r, s } of got.filter((x) => x.league === l)) {
      const a = book.ask(asNamed(r, s));
      if (!a) { up(noChance, "its game is not on our list of coming games"); continue; }
      // The older reader's own sum, on the bet written its way, must come to the same: the priced side gives `line`, or gets it.
      if (a.ask.kind !== "spread" || a.ask.line !== (s.yes ? s.line : -s.line)) { wrongSide++; continue; }
      found++; games.add(a.key);
      if (book.start(a.key) - now <= LIMIT.days * DAY) inSeven++;
      const giver = s.yes ? a.ask.side : a.ask.side === "home" ? "away" : "home", k = onKalshi.get(`${a.key}|${giver}|${s.line}`), m = middle(r), km = k && middle(k), w = winner.get(`${r.eventId}|${s.team}`), cover = m == null ? null : s.yes ? m : 1 - m;
      if (k) alsoOnKalshi++;
      if (cover != null && km != null) up(byKalshi, priceSays(cover, km));
      if (cover != null && w != null) up(byWinner, cover <= w + 0.01 ? "fits" : "does not fit");
      const p = book.chance(a.key, a.ask);
      if (typeof p === "string") { up(noChance, p); continue; }
      withChance++;
      const x = book.card?.(r, a.key, a.ask, p);
      if (!x) { up(cards, "this kind may have no card"); continue; }
      if (x.bidSize == null && x.askSize == null) noSize++;
      const one = book.make(x, now), two = book.make({ ...x, bidSize: x.bidSize ?? 1e6, askSize: x.askSize ?? 1e6 }, now);
      up(cards, "card" in one ? "passes" : one.why);
      up(cardsIfSizesWereKnown, "card" in two ? "passes" : two.why);
      if ("card" in two) cardGames.add(a.key);
    }
    return [l, { takes, spreads: { onAComingGame: found, games: games.size, startInSevenDays: inSeven, theOlderSumDiffers: wrongSide, alsoOnKalshi, withAChanceOfOurs: withChance, whyNoChance: noChance, noSizeStored: noSize, cards, cardsIfSizesWereKnown, gamesWithSuchACard: cardGames.size }, check: { againstKalshisPrice: byKalshi, againstTheWinnersPrice: byWinner } }];
  }));
  return {
    ok: true, at: iso(now), rowsLookedAt: rows.length, cutShort: cut, written, spreadsWithoutATeam: read, leagues,
    note: "Counts of stored rows only; no result is read, nobody is asked, nothing is written. Prices are a check and decide nothing. Since kpm185 the running hockey, football and basketball records use the new reader; no BUY on the boards does. cardsIfSizesWereKnown: the same rules as if enough shares were for sale; Polymarket's list gives no sizes, and the cards' rule turns such a bet away (thin).",
  };
}
