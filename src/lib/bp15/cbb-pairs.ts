// algo13: which game of the source each open Kalshi men's college game is, and whether it has a price one could use just
// before tip-off. Pure, store only: no request, no chance, no result. The owner's dry route prints the counts.
import { easternDay, parseKalshiGame } from "../sports-slate.ts";
import { MAX_QUOTE_AGE_MS } from "../bet-models/mismatch.ts";
import type { KeptGame } from "./cbb-dry.ts";
import { schoolNamed } from "./names.ts";

export type QuoteRow = { id: string; event_id: string; outcome: string; bid: number | null; ask: number | null; seen_at: string | Date | null };
export type Pair = { event: string; game: KeptGame; home: QuoteRow; away: QuoteRow };
export type PairWhy = "notTwoSides" | "nameNotFound" | "noSuchGame" | "twoSuchGames";

/** Kalshi's day is the US Eastern day of the game, and both sides must each name one school, whole. Anything else is no pair. */
export function pairGames(rows: readonly QuoteRow[], list: readonly KeptGame[], teams: readonly string[]): { pairs: Pair[]; left: Array<{ event: string; why: PairWhy; names: string[] }> } {
  const events = new Map<string, QuoteRow[]>();
  for (const r of rows) if (parseKalshiGame(r.id)?.league === "NCAAMB") events.set(r.event_id, [...(events.get(r.event_id) ?? []), r]);
  const pairs: Pair[] = [];
  const left: Array<{ event: string; why: PairWhy; names: string[] }> = [];
  // algo25: each game's day once. Worked out anew for every pair it was 16 times slower, and the route gave no answer on 30 December.
  const byDay = new Map<string, KeptGame[]>();
  for (const g of list) { const d = easternDay(g.start); byDay.set(d, [...(byDay.get(d) ?? []), g]); }
  for (const [event, sides] of events) {
    const no = (why: PairWhy) => void left.push({ event, why, names: sides.map((s) => s.outcome) });
    if (sides.length !== 2) { no("notTwoSides"); continue; }
    const named = sides.map((s) => schoolNamed(s.outcome, teams));
    if (named[0] == null || named[1] == null || named[0] === named[1]) { no("nameNotFound"); continue; }
    const day = parseKalshiGame(sides[0].id)!.day;
    const hits = (byDay.get(day) ?? []).filter((g) => named.includes(g.home.team) && named.includes(g.away.team));
    if (hits.length !== 1) { no(hits.length ? "twoSuchGames" : "noSuchGame"); continue; }
    const at = named.indexOf(hits[0].home.team);
    pairs.push({ event, game: hits[0], home: sides[at], away: sides[1 - at] });
  }
  return { pairs, left };
}

/** Two sides, ten cents apart or less. */
const usable = (r: QuoteRow) => r.bid != null && r.ask != null && r.bid > 0 && r.ask < 1 && r.ask >= r.bid && r.ask - r.bid <= 0.1 + 1e-9;

/** Counts for the route: the pairs, why others have none, and the prices of games that start in the next three hours. */
export function pairsSeen(rows: readonly QuoteRow[], list: readonly KeptGame[], teams: readonly string[], now: number) {
  const { pairs, left } = pairGames(rows, list, teams);
  const soon = pairs.filter((p) => !p.game.tbd && p.game.start > now + 30 * 60_000 && p.game.start <= now + 3 * 3600_000);
  const fresh = (p: Pair) => p.home.seen_at != null && now - new Date(p.home.seen_at).getTime() <= MAX_QUOTE_AGE_MS;
  const count = (why: PairWhy) => left.filter((l) => l.why === why).length;
  return {
    kalshiGames: pairs.length + left.length, paired: pairs.length,
    notPaired: { notTwoSides: count("notTwoSides"), nameNotFound: count("nameNotFound"), noSuchGame: count("noSuchGame"), twoSuchGames: count("twoSuchGames") },
    namesNotFound: [...new Set(left.filter((l) => l.why === "nameNotFound").flatMap((l) => l.names).filter((n) => schoolNamed(n, teams) == null))].sort(),
    sourceGamesAhead: list.filter((g) => g.start > now).length,
    startSoon: { games: soon.length, twoSidedQuote: soon.filter((p) => usable(p.home)).length, andReadInTheLastHalfHour: soon.filter((p) => usable(p.home) && fresh(p)).length },
  };
}
