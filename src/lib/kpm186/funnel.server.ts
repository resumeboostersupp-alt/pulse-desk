// kpm186: GET /api/jobs?mode=card-funnel. For one look, each open bet by exchange and kind: on the exchanges' lists, read by one of our
// readers, with a chance of ours that may have a card, and then step by step to a card (funnel.ts), with why the others fall out. And
// the same for the hockey chances written on the days kept. Counts only, from stored rows, on request only: nobody is asked, nothing
// is written and no ending of a bet is read. It looks at the chances also while a switch keeps them off the page, and says so.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import { LINES, scoreSwitch } from "../algo29/live.server.ts";
import type { KeptLines } from "../algo29/show.ts";
import { askOf } from "../algo29/state.ts";
import { coinIn, coinMaker, COIN } from "../card1/coins.ts";
import { readNow as readCoins } from "../card1/coins.server.ts";
import { lineIn, lineMaker } from "../card2/cards.ts";
import { besideLines } from "../card2/games.ts";
import { LINE } from "../card2/ids.ts";
import { freshLines, openOf, openWinners } from "../card2/read.server.ts";
import { askNba } from "../card7/bets.ts";
import { nbaIn, nbaMaker } from "../card7/cards.ts";
import { readNow as readNba, storedBets } from "../card7/live.server.ts";
import { hasColumn } from "../game-start.server.ts";
import { cardOf, feeOf, type CardIn, type Maker } from "../kpm157/card.ts";
import { questionsOf } from "../kpm157/questions.ts";
import { eventsOrNone, takesOrNot } from "../kpm185/spreads.server.ts";
import { readsClubs } from "../kpm187/clubs.server.ts";
import { kv } from "../kpm157/store.server.ts";
import { daysOf, stepsOf, type Falls, type Kept, type Steps } from "./funnel.ts";
import { withGameAnswers } from "./places.server.ts";

const VENUES = ["kalshi", "polymarket"] as const, iso = (t: number) => new Date(t).toISOString();
/** What a listing is about, by its name alone: for the first step only, never for a chance. */
const KIND_SQL = `case
  when id ~ '^KXNHL' or url ~ '/event/nhl-' then 'hockey' when id ~ '^KXNBA' or url ~ '/event/nba-' then 'basketball (NBA)' when id ~ '^KXNFL' or url ~ '/event/nfl-' then 'football (NFL)'
  when id ~ '^KX(BTC|ETH)' or (venue = 'polymarket' and event ~* '\\m(bitcoin|ethereum)\\M') then 'Bitcoin and Ether'
  when id ~ '^KX(HIGH|LOW|RAIN|SNOW|TEMP)' or event ~* 'temperature' then 'weather'
  when id ~ '^KX[A-Z0-9]+(GAME|MATCH|SPREAD|TOTAL)' or (venue = 'polymarket' and event ~* '\\mvs\\M') then 'other games' else 'everything else' end`;
type Row = { venue: string; kind: string; listed: number | null; read: number; note?: string } & Steps;

export async function cardFunnel(sql: Sql, now = Date.now()) {
  const [listed, score, kept, board, coins, winners, lines, nba, nbaBets] = await Promise.all([
    sql.query(`select venue, ${KIND_SQL} as kind, count(*)::int as n from bets where seen_at > $1::timestamptz - interval '12 hours' and (closes_at is null or closes_at > $1::timestamptz) group by 1, 2 order by 1, 3 desc`, [iso(now)]) as Promise<unknown> as Promise<Array<{ venue: string; kind: string; n: number }>>,
    scoreSwitch(sql), kv<KeptLines>(sql, LINES), import("@/lib/bets-board.server").then((m) => m.visitorBoard(sql, now)),
    readCoins(sql, now), openWinners(sql, now).then(openOf), freshLines(sql, now, LINE.freshMin), readNba(sql, now, null), storedBets(sql, now)]);
  const rows: Row[] = [], on = (venue: string, kind: string) => listed.find((l) => l.venue === venue && l.kind === kind)?.n ?? 0;
  const add = (kind: string, of: string | null, read: (venue: string) => number, list: readonly CardIn[], make: Maker, freshMin?: number, note?: string) => {
    for (const venue of VENUES) rows.push({ venue, kind, listed: of ? on(venue, of) : null, read: read(venue), ...(note ? { note } : {}), ...stepsOf(list.filter((x) => x.venue === venue), make, now, freshMin) });
  };
  // Hockey, with the chances of the last run also while their switch keeps them off the page.
  const clubs = await readsClubs(sql, "nhlCards", now, false);
  const nhl = (kept?.games ?? []).map((g) => g.g).filter((g) => g.league === "NHL"), readNhl = board.rows.filter((b) => askOf({ venue: b.venue, id: b.id, eventId: b.eventId, event: b.event, outcome: b.outcome, other: b.otherName, url: b.url }, nhl, clubs));
  // kpm185: the card step's own reading of Polymarket's point spreads; nothing is written here.
  const spreads = (await takesOrNot(sql, "nhlCards", now, false)) ? await eventsOrNone(sql, board.rows.map((b) => ({ venue: b.venue, id: b.id, url: b.url, event: b.event, outcome: b.outcome, other: b.otherName ?? null })), new Set(["NHL"] as const)) : null;
  const hockey = await withGameAnswers(sql, questionsOf(board.rows, kept, spreads?.events, clubs).list, now), hidden = score.show ? undefined : "The switch that shows our hockey chance is off, so none of these can have a card today.";
  add("hockey, before the game", "hockey", (v) => readNhl.filter((b) => b.venue === v).length, hockey.filter((x) => x.kind.endsWith("-before")), cardOf, undefined, hidden);
  add("hockey, during the game", null, () => 0, hockey.filter((x) => x.kind.endsWith("-live")), cardOf, undefined, hidden);
  add("basketball (NBA), before the game", "basketball (NBA)", (v) => nbaBets.filter((b) => b.venue === v && askNba(b, nba.games.games)).length, await withGameAnswers(sql, nba.lines.flatMap((l) => nbaIn(l, now) ?? []), now), nbaMaker(new Set()));
  add("Bitcoin and Ether, 8 to 24 hours before the end", "Bitcoin and Ether", (v) => coins.asks.filter((a) => a.venue === v).length, coins.asks.flatMap((q) => coinIn(q) ?? []), coinMaker(coins.asks), COIN.freshMin);
  const { found } = besideLines(winners.open, lines);
  add("who wins a game, by the bookmakers' odds", "other games", (v) => winners.open.filter((b) => b.q.venue === v).length, await withGameAnswers(sql, winners.open.flatMap((b) => { const f = found.get(b.key), x = f && lineIn(b, f); return x ? [x] : []; }), now), lineMaker(new Set(), new Set()), LINE.freshMin, "Read at most three times a day, shortly before the games: without a list of odds under 15 minutes old there is no chance here.");
  const noCard: Falls = Object.fromEntries(listed.filter((l) => ["football (NFL)", "weather", "everything else"].includes(l.kind)).map((l) => [`${l.venue}: ${l.kind}`, l.n]));
  const held = (await hasColumn(sql, "score_chances", "p_pace")) ? ((await sql.query(`select to_char(starts_at at time zone 'America/New_York', 'YYYY-MM-DD') as day, venue, 'nhl-' || kind || (case phase when 'before' then '-before' else '-live' end) as kind, game, p::float8 as p, bid::float8 as bid, ask::float8 as ask, extract(epoch from at - price_at)::float8 / 60 as age from score_chances where league = 'NHL' order by at desc limit 20000`)) as unknown as Kept[]) : [];
  const shown = (await hasColumn(sql, "bet_shown", "got_at")) ? await sql.query(`select day::text as day, kind, count(*)::int as cards, count(distinct unit)::int as events from bet_shown where what = 'card' group by 1, 2 order by 1 desc, 2 limit 120`) : [];
  return {
    ok: true, at: iso(now), look: rows, listedWithoutAKindThatMayHaveACard: noCard,
    days: daysOf(held, (venue, price) => feeOf(venue, price, null)), cardsWritten: shown, readOnce: { hockeyChanceAt: kept?.at ?? null, hockeyChanceShown: score.show, coins: coins.note, basketball: nba.note, oddsUnder15Minutes: lines.length },
    note: "Counts of stored rows only; no result is read, nobody is asked, nothing is written. Each bet falls out once, at the first step it fails. 'cards' is before the limits of one card a game and the most for a day; 'games' is how many games they are on. The days: one line for each look at a bet, at the standard fee; that record holds no sizes.",
  };
}
