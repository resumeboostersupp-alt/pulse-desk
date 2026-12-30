// tabs29: the first sentence of a tab: what a visitor came to ask, answered from figures the page has already loaded
// (each caller passes its own stored rows). Pure text, no reading and no clock. A sentence describes what is stored; it is
// never a call: the caller keeps its own trust line beside it. null when there is nothing to say, and the caller then
// shows its own empty state.
import { signedMinus } from "./signed-text.ts";

const n0 = (x: number) => x.toLocaleString("en-US");
const fin = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (share: number, d = 1) => `${(share * 100).toFixed(d)}%`;
const signed = (share: number, d = 1) => `${signedMinus(share * 100, d)}%`;
const s = (n: number, one: string, many = `${one}s`) => `${n0(n)} ${n === 1 ? one : many}`;
/** "$38M", "$1.2B", "$640K". */
export const dollars = (x: number): string => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${Math.round(x / 1e6)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}K` : `$${Math.round(x)}`);

// ------------------------------------------------------------------ dividends

type DivLike = { s: string; n: string; yT: number | null; tr5: number | null; traps: readonly string[] };
/** The highest trailing yield with no warning flag, how many flagged ones sit above it, the middle payer, and the best five years. */
export function dividendLead(rows: readonly DivLike[], medianYield: number | null, day: string): string | null {
  const paying = rows.filter((r) => fin(r.yT) && r.yT > 0).sort((a, b) => b.yT! - a.yT! || a.s.localeCompare(b.s));
  if (!paying.length) return null;
  const clean = paying.find((r) => !r.traps.length);
  const best = rows.filter((r) => fin(r.tr5) && !r.traps.length).sort((a, b) => b.tr5! - a.tr5! || a.s.localeCompare(b.s))[0];
  const above = clean ? paying.indexOf(clean) : paying.length;
  const first = clean
    ? `At the ${day} close the highest yield with no warning flag is ${clean.s} (${clean.n}), ${pct(clean.yT!)} of its price over the last year${above ? `; ${s(above, "payer")} above it ${above === 1 ? "carries" : "carry"} a flag` : ""}.`
    : `At the ${day} close every payer with a yield carries a warning flag.`;
  return `${first}${fin(medianYield) ? ` The middle payer yields ${pct(medianYield)}.` : ""}${best ? ` Most made over five years, dividends included: ${best.s}, ${signed(best.tr5!, 0)}.` : ""}`;
}

// ------------------------------------------------------------------ options

type ClusterLike = { symbol: string; direction: "calls" | "puts"; rows: number; premium: number };
/** The stock with the most estimated premium on one side, and the split of prints between calls and puts. */
export function optionsLead(clusters: readonly ClusterLike[], rows: ReadonlyArray<{ type: "C" | "P" }>, dayWord: string): string | null {
  if (!rows.length) return null;
  const calls = rows.filter((r) => r.type === "C").length;
  const top = [...clusters].filter((c) => fin(c.premium)).sort((a, b) => b.premium - a.premium || a.symbol.localeCompare(b.symbol))[0];
  const split = `${dayWord}: ${s(rows.length, "unusual print")}, ${n0(calls)} in calls and ${n0(rows.length - calls)} in puts.`;
  return top ? `${split} The most money in one place: ${top.symbol} ${top.direction}, about ${dollars(top.premium)} over ${s(top.rows, "print")}.` : split;
}

// ------------------------------------------------------------------ Kalshi, Polymarket, Bets

type OppLike = { kind: string; title: string; value: number; beatsBills?: boolean | null };
/** What the opportunity lists hold, the ones that would lock in money first. `per` is the most each list keeps. */
export function betsLead(opps: readonly OppLike[], per = 5): string {
  const of = (kind: string) => opps.filter((o) => o.kind === kind);
  const locks = of("lock-in set");
  const gaps = of("cross gap");
  const moves = of("moved in the hour");
  const count = (n: number, one: string) => `${n >= per ? "At least " : ""}${s(n, one)}`;
  // kpm1: the sets listed are the best of their kind (bet-value.ts opportunities), so when none of them earns more than
  // Treasury bills, none on the board does: the first sentence says that, not that there is money to take.
  const slow = locks.length > 0 && locks.every((o) => o.beatsBills === false);
  const head = slow
    ? `No set of prices beat Treasury bills at the last check: ${count(locks.length, "set")} would lock in money after fees, but the same dollars earn more in bills by the time ${locks.length === 1 ? "it pays" : "they pay"}.`
    : locks.length
    ? `${count(locks.length, "set")} of prices locked in money after fees at the last check: ${locks[0].title}.`
    : gaps.length
      ? `No set of prices locked in money at the last check. ${count(gaps.length, "question")} priced on both exchanges would pay something after fees at the stored prices, if the two sets of rules match; the widest is ${gaps[0].title} (${(gaps[0].value * 100).toFixed(1)}¢ a pair).`
      : "Nothing locks in money right now, on one exchange or across the two.";
  return `${head}${moves.length ? ` Biggest move in the last hour: ${moves[0].title}.` : " No busy question moved 5 points in the last hour."}`;
}

// ------------------------------------------------------------------ Live
// Changes are shares (0.012 = +1.2%), as the feed and the board give them.

type PxLike = { id: string; change: number | null; status: string };
/** Up against down over the stocks that have a price, the largest move, and how many have none yet. */
export function liveLead(rows: readonly PxLike[], shut: boolean): string | null {
  const priced = rows.filter((r) => r.status !== "waiting" && fin(r.change));
  if (!priced.length) return null;
  const up = priced.filter((r) => r.change! > 0).length;
  const down = priced.filter((r) => r.change! < 0).length;
  const top = [...priced].sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!) || a.id.localeCompare(b.id))[0];
  const waiting = rows.length - priced.length;
  return `${s(up, "stock")} up and ${n0(down)} down ${shut ? "at their last price" : "so far"}; the biggest move is ${top.id}, ${signed(top.change!)}.${waiting ? ` ${n0(waiting)} of ${n0(rows.length)} have no price yet.` : ""}`;
}

// ------------------------------------------------------------------ Today

type QuoteLike = { symbol: string; change: number };
type YardLike = { name: string; change: number; vs50: number | null };
/** The two yardsticks with their place against the 50-day average, then the largest stock move of the newest session and coin move of the last 24 hours (e2e3). */
export function todayLead(yard: readonly YardLike[], stock: QuoteLike | null, coin: QuoteLike | null): string | null {
  const words = yard.map((y) => `${y.name} is ${signed(y.change, 2)}${fin(y.vs50) ? `, ${pct(Math.abs(y.vs50))} ${y.vs50 >= 0 ? "above" : "below"} its 50-day average` : ""}`);
  const moves = [stock ? `${stock.symbol} (${signed(stock.change)}) among stocks and funds` : null, coin ? `${coin.symbol} (${signed(coin.change)} in 24 h) among coins` : null].filter(Boolean);
  if (!words.length && !moves.length) return null;
  return `${words.length ? `${words.join("; ")}.` : ""}${moves.length ? `${words.length ? " " : ""}Biggest move on the board: ${moves.join(" and ")}.` : ""}`;
}

// ------------------------------------------------------------------ Swing

/** Who ranks first of how many, and whether the ranking passed its test. */
export function swingLead(first: { s: string; n: string } | null, qualified: number, read: number, day: string | null, passed: boolean): string | null {
  if (!first || !day) return null;
  return `${first.s} (${first.n}) ranks first of ${s(qualified, "stock")} that qualified at the ${day} close, out of ${n0(read)} read. ${passed ? "The ranking passed its test." : "The ranking did not pass its test, so first place is not a reason to buy."}`;
}

// ------------------------------------------------------------------ News

/** The most-named companies and coins over the last day. */
export function newsLead(rows: ReadonlyArray<{ symbol: string; count: number }>, items: number): string | null {
  const [a, ...rest] = rows;
  if (!a) return null;
  const more = rest.slice(0, 2).map((r) => `${r.symbol} (${n0(r.count)})`);
  return `${a.symbol} was named most in the last 24 hours: ${n0(a.count)} of ${s(items, "story", "stories")}${more.length ? `, then ${more.join(" and ")}` : ""}.`;
}

// ------------------------------------------------------------------ Undervalued

/** The top of the list in its own order, and how many of the ranked stocks carry the up reading. */
export function valueLead(first: { s: string; n: string; score: number } | null, up: { count: number; word: string }, ranked: number, day: string): string | null {
  if (!first) return null;
  return `First on the list at the ${day} close: ${first.s} (${first.n}), value score ${first.score.toFixed(1)} of 100. ${n0(up.count)} of the ${n0(ranked)} ranked stocks ${up.count === 1 ? "reads" : "read"} ${up.word}.`;
}

// ------------------------------------------------------------------ Politicians' trades

type LeanLike = { ticker: string; buyers: number; sellers: number };
/** The stock House members' recent disclosures lean to most and the one they lean away from most. */
export function congressLead(bought: readonly LeanLike[], sold: readonly LeanLike[]): string | null {
  const side = (x: LeanLike) => `${x.ticker} (${s(x.buyers, "buyer")}, ${s(x.sellers, "seller")})`;
  const parts = [bought[0] ? `lean most to buying ${side(bought[0])}` : null, sold[0] ? `lean most to selling ${side(sold[0])}` : null].filter(Boolean);
  return parts.length ? `House members' trades made public in the last 90 days ${parts.join(" and ")}.` : null;
}

// ------------------------------------------------------------------ NFL

type GameLike = { played: boolean; kickoff: number | null; home: { team: string }; away: { team: string }; market: { home: number | null } | null };
/** The next game and the clearest favourite still to play, by the betting market's own chance. */
export function nflLead(games: readonly GameLike[], now: number, when: (kickoff: number) => string): string | null {
  const open = games.filter((g) => !g.played && fin(g.kickoff) && g.kickoff > now && fin(g.market?.home)).sort((a, b) => a.kickoff! - b.kickoff!);
  if (!open.length) return null;
  const side = (g: GameLike) => {
    const home = g.market?.home ?? 0.5;
    return home >= 0.5 ? { t: g.home.team, o: g.away.team, p: home } : { t: g.away.team, o: g.home.team, p: 1 - home };
  };
  const next = side(open[0]);
  const clear = [...open].sort((a, b) => side(b).p - side(a).p)[0];
  const c = side(clear);
  return `Next game with a price: the market gives ${next.t} ${pct(next.p, 0)} over ${next.o} (${when(open[0].kickoff!)}).${clear === open[0] ? "" : ` Clearest favourite still to play: ${c.t}, ${pct(c.p, 0)} over ${c.o}.`}`;
}
