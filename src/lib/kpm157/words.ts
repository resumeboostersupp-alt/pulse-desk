// kpm159: what a card says. Four short lines when closed, the rest behind "Show me more". The rule for easy words is hardWords()
// below and words.test.ts holds every card to it. Pure.
import { dayWords, orderCost, pays, type Card, type Practice, type State } from "./card.ts";
import { isMlb, isNba, isNfl, openKind, RULE } from "./kinds.ts";
import { clockWords } from "../card1/ids.ts";
import { checkFirst, coinMore } from "../card1/words.ts";
import { NBA_FIRST, nbaMore } from "../card7/words.ts";
import { NFL_FIRST, nflMore } from "../card8/words.ts";
import { MLB_FIRST, mlbMore } from "../card10/words.ts";
import { LINE_FIRST, lineMore, lineWhy } from "../card2/words.ts";
import { pastShare, wxFirst, wxMore, wxWhy } from "../card13/words.ts";

export const TITLE = "What to bet on";
export const HELP = { name: "National Problem Gambling Helpline (US)", phone: "1-800-697-3738", tel: "tel:+18006973738", url: "https://www.ncpgambling.org/help-treatment/" } as const;
export const FOOT = "This is general maths, the same for everybody. It is not advice for you. You can lose what you bet. The rules on age and place are the exchange's.";
export const NOTHING = "Nothing to bet on right now";

export const cents = (p: number) => { const c = Math.round(p * 1000) / 10; return `${Number.isInteger(c) ? c : c.toFixed(1)}¢`; };
export const usd = (x: number) => (Number.isInteger(x) ? `$${x}` : `$${x.toFixed(2)}`);
const venueName = (v: string) => (v === "kalshi" ? "Kalshi" : "Polymarket");
const timesOf = (p: number, of: number) => Math.min(of - 1, Math.max(1, Math.round(p * of)));
const say = (n: number) => `${n} ${n === 1 ? "time" : "times"}`;
/** A chance and the one it is set against, in the smallest of 10, 20 and 100 that tells them apart; the second is rounded up, so the gap is never made to look bigger by more than the first's rounding. */
export function inTen(p: number, other: number): { a: number; b: number; of: number } {
  for (const base of [10, 20, 100]) { const a = timesOf(p, base), b = Math.min(base - 1, Math.max(1, Math.ceil(other * base - 1e-9))); if (a !== b && a / base < 0.5 === p < 0.5 && Math.abs(a / base - p) <= 0.05 + 1e-9 && Math.abs(b / base - other) <= 0.05 + 1e-9) return { a, b, of: base }; }
  return { a: timesOf(p, 100), b: timesOf(other, 100), of: 100 };
}

/** card47: both ends of our range, each to the nearest: a top end rounded up made our number look better than it is. */
export function rangeTen(near: number, far: number): { a: number; b: number; of: number } {
  const [lo, hi] = near <= far ? [near, far] : [far, near];
  for (const n of [10, 20, 100]) { const a = timesOf(lo, n), b = timesOf(hi, n); if (a < b && Math.abs(a / n - lo) <= 0.05 + 1e-9 && Math.abs(b / n - hi) <= 0.05 + 1e-9) return { a, b, of: n }; }
  return { a: timesOf(lo, 100), b: timesOf(hi, 100), of: 100 };
}

/** The longest run of losses in n bets that is reached or beaten half the time, each bet won with chance p. Exact. */
export function usualLosingRun(p: number, n = 50): number {
  const q = 1 - p;
  for (let r = 1; r <= n; r++) {
    // ok[i]: chance that no run of r losses has come in i bets.
    const ok = [1];
    for (let i = 1; i <= n; i++) { let s = i < r ? q ** i : 0; for (let k = 0; k < Math.min(i, r); k++) s += q ** k * p * ok[i - k - 1]; ok.push(s); }
    if (1 - ok[n] < 0.5) return r - 1;
  }
  return n;
}

export type Closed = { state: State; note: string | null; what: string; pay: string; amount: string; why: string };
export function closedCard(c: Card, mine: Practice | null = null): Closed {
  const need = c.price + c.fee, t = inTen(c.chance, need), a = c.practice;
  const amount = c.state === "PASS" ? `$0. If you did not make this bet, you can lose $0. If you made the practice bet before, you can still lose all ${usd(a.cost)} of that made-up money.`
    : c.state === "DONE" ? `$0. It is over, so you can lose $0 more. The practice bet was ${usd(a.cost)} out of a made-up $${RULE.practice}.`
    : c.state === "BET" ? (mine == null ? "This kind made money in its test, so it may be real money. It can still lose. To see an amount, open \"Your budget and loss limit\" below." : mine.shares > 0 ? `${usd(mine.cost)} of real money at most. You can lose all of it.` : "$0. Your budget or loss limit leaves no room.")
    : `$0 of real money: not proven yet. For practice, buy nothing: write down ${usd(a.cost)} out of a made-up $${RULE.practice}. You can lose all ${usd(a.cost)}.`;
  return {
    state: c.state, note: (c.state === "PASS" && c.stateWhy ? `Skip this one. ${c.stateWhy}` : c.stateWhy) ?? (c.score && (c.state === "BET" || c.state === "PRACTICE ONLY") ? `Game on: ${c.score}. This card is good only at this score.` : c.coin && (c.state === "BET" || c.state === "PRACTICE ONLY") ? checkFirst(c.coin) : isNba(c.kind) && (c.state === "BET" || c.state === "PRACTICE ONLY") ? NBA_FIRST : isNfl(c.kind) && (c.state === "BET" || c.state === "PRACTICE ONLY") ? NFL_FIRST : isMlb(c.kind) && (c.state === "BET" || c.state === "PRACTICE ONLY") ? MLB_FIRST : c.line && (c.state === "BET" || c.state === "PRACTICE ONLY") ? LINE_FIRST : c.weather && (c.state === "BET" || c.state === "PRACTICE ONLY") ? wxFirst(c.weather) : null), what: `${c.what} ${c.state === "PASS" || c.state === "DONE" ? "The pick was" : "Pick"} ${c.pick} on ${venueName(c.venue)}.`,
    pay: c.state === "PASS" ? `Nothing now. Before, we said up to ${cents(c.limit)} a share, when it cost ${cents(c.price)}.`
      : c.state === "DONE" ? `Nothing now. We had said up to ${cents(c.limit)} a share, when it cost ${cents(c.price)}.`
      : `${cents(c.limit)} a share. It was ${cents(c.price)} at ${clockWords(Date.parse(c.priceAt))} (New York). A share pays $1 if right, $0 if wrong.`,
    amount, why: c.state === "PASS" ? "What we said before no longer holds. A new look may bring a new card." : c.state === "DONE" ? `${c.coin ? "The time is up" : c.weather ? "The day is over" : "The game is over"}, so there is nothing left to pick.` : c.weather ? wxWhy(say(timesOf(need, 100)), c.price) : `${c.line ? lineWhy(say(t.a), t.of) : `We think this pick is right about ${say(t.a)} in ${t.of}.`} At ${cents(c.price)} plus the fee, it must be right about ${say(t.b)} in ${t.of} to get your money back.${t.a / t.of < 0.5 ? " It is more likely wrong than right, but the price is low." : ""}`,
  };
}

export const clock = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " New York time";
export type More = { label: string; text: string };
export type SoFar = { cards: number; games: number; over: number };
/** Everything behind "Show me more". */
export function moreOf(c: Card, now: number, soFar: SoFar | null, mine: Practice | null = null): More[] {
  const a = c.state === "BET" && mine?.shares ? mine : c.practice, live = openKind(c.kind)?.live === true, t = rangeTen(c.near, c.far), right = c.weather ? pastShare(c.price) : c.chance, run = usualLosingRun(right);
  const lose = timesOf(1 - right, 10), hours = c.endsAt ? (Date.parse(c.endsAt) - now) / 3600_000 : null;
  const tied = hours == null ? "Until the game is over and the exchange pays." : hours > 24 * 365 ? `More than a year. The money is stuck until then unless you sell.` : hours > 24 * 60 ? `About ${Math.round(hours / 730)} months. The money is stuck until then unless you sell.` : hours > 36 ? `About ${Math.round(hours / 24)} days.` : "Less than two days.";
  const made = c.state === "BET" && mine?.shares ? "" : "Made-up money: ", coin = c.coin ? coinMore(c, c.coin) : null, nba = isNba(c.kind) ? nbaMore(cents(c.limit)) : isNfl(c.kind) ? nflMore(cents(c.limit)) : isMlb(c.kind) ? mlbMore(cents(c.limit)) : null, line = c.line ? lineMore(c, c.line) : null, wx = c.weather ? wxMore(c, c.weather) : null;
  return [
    { label: "If you are wrong", text: `${made}you lose ${usd(a.cost)}. That is ${a.shares} ${a.shares === 1 ? "share" : "shares"}, fee included.` },
    { label: "If you are right", text: `${made}you win ${usd(a.win)} on top of your ${usd(a.cost)}. The fee is already taken off.` },
    ...(pays(c) >= RULE.payout - 1e-9 ? [{ label: "Big payout, small chance", text: `It pays about ${Math.floor(pays(c) * 10) / 10} times the cost. Expect it to lose about ${say(lose)} in 10.` }] : []),
    { label: "How sure are we", text: wx ? wx.sure : `Not very. The true number could be anywhere from ${t.a} to ${t.b} times in ${t.of}. We use the worst end to set the most to pay.${coin || nba || line ? ` ${(coin ?? nba ?? line)!.lean}` : ""}` },
    ...(c.state === "PRACTICE ONLY" ? [{ label: "What \"not proven yet\" means", text: "Nobody has shown that cards like this one make money. So we put $0 of real money on it and only keep count." }] : []),
    ...(coin ? [{ label: "Who decides", text: coin.decides }] : wx ? [{ label: "What is measured", text: wx.decides }] : []),
    { label: "What it rests on", text: coin ? coin.rests : wx ? wx.rests : nba ? nba.rests : line ? line.rests : live ? `The score when we looked (${c.score ?? "not known"}), the time left, and how good each team has been. We do not know who is hurt or who is in goal.` : "How good each team has been, who plays at home, and thousands of past games. We do not know who is hurt or who is in goal." },
    { label: "When we looked", text: coin ? coin.looked : wx ? wx.looked : line ? line.looked : `Price: ${clock(c.priceAt)}.${c.scoreAt ? ` Score: ${clock(c.scoreAt)}.` : ""} This card is good until ${clock(c.goodUntil)}${live ? ", or until the score changes" : ""}.` },
    { label: "When it is decided", text: wx ? wx.ends : c.endsAt ? `${coin ? "At" : "Around"} ${clock(c.endsAt)}.` : "When the game is over." },
    { label: "How long your money is tied up", text: tied },
    { label: "A losing run is normal", text: wx ? `Say you make 50 bets like this one, and they do as well as the past ones. You should still expect about ${run} losses in a row at some point.` : `Say you make 50 bets like this one, and our number is right. You should still expect about ${run} losses in a row at some point.` },
    { label: "What would change our mind", text: coin ? coin.change : wx ? wx.change : nba ? nba.change : `A price above ${cents(c.limit)}${live ? ", or a new score" : ", or news about a player"}.` },
    { label: "How we have done so far", text: soFar == null ? "No count yet." : coin ? coin.soFar(soFar) : wx ? wx.soFar(soFar) : nba ? nba.soFar(soFar) : line ? line.soFar(soFar) : `${soFar.cards} practice ${soFar.cards === 1 ? "card" : "cards"} on ${soFar.games} ${soFar.games === 1 ? "game" : "games"}; ${soFar.over} ${soFar.over === 1 ? "is" : "are"} over. How they ended is counted once, on ${dayWords("2027-07-01")}, so that nobody stops at a lucky moment.` },
  ];
}

/** The cost of ten shares, for a reader who wants to check the sum. */
export const tenShares = (c: Card) => orderCost(c.venue, c.price, c.feeRate, 10);

const NEVER = /\b(kelly|edge|calibrat\w*|expected value|\bev\b|basis points?|bps|model|register\w*|algo\w*|kpm\w*|probabilit\w*|implied|variance|bankroll|hedg\w*|liquidity|spread|quote|contract|will win|sure thing|guarantee\w*|can't lose|safe bet)\b/i;
const syllables = (w: string) => Math.max(1, (w.toLowerCase().replace(/e$/, "").match(/[aeiouy]+/g) ?? []).length);
/**
 * The written rule for easy words: none of the words above; no sentence over 20 words; at most one word in ten of four
 * syllables or more (names of teams and exchanges aside). Returns what breaks it.
 */
export function hardWords(text: string, names: readonly string[] = []): string[] {
  const bad: string[] = [], m = NEVER.exec(text);
  if (m) bad.push(`word: ${m[0]}`);
  let plain = text;
  for (const n of [...names, "Polymarket", "Kalshi"]) plain = plain.split(n).join("Name");
  for (const s of plain.split(/(?<=[.!?:])\s+/)) if (s.split(/\s+/).filter(Boolean).length > 20) bad.push(`long: ${s}`);
  const words = plain.match(/[A-Za-z']+/g) ?? [], hard = words.filter((w) => syllables(w) >= 4);
  if (hard.length > Math.max(1, words.length / 10)) bad.push(`hard: ${hard.join(", ")}`);
  return bad;
}
