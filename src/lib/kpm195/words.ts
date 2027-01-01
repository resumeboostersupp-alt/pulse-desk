// kpm195: words of a BUY put right where they are shown. Every figure stays the BUY's own; no BUY is added, dropped or moved, and
// what is stored and written to a record is not touched (best-bets-shown.ts and the boards' page layer call this). Pure.
import { payoff, type BestBet } from "../best-bets.ts";
import type { ShownVerdict } from "../bets6.ts";

const PCT = "(under 1%|over 99%|\\d+%)";
const flip = (p: string) => (p === "under 1%" ? "over 99%" : p === "over 99%" ? "under 1%" : p === "0%" ? "100%" : `${100 - Number(p.slice(0, -1))}%`);
const MARKET = new RegExp(`from the market's ${PCT}(?! for )`);
const ONE = new RegExp(`^(One outside source puts (?:Yes|No) at ${PCT} \\([^()]*? )${PCT}\\)`);
const AGREE = new RegExp(`(if the market moved to within [^%]*? of ${PCT})(?=, or if)`);

/** The outside view's sentence: the market's figure on the side the row is about, and one source's figure said one way. */
export function outsideSentence(sentence: string, side: "yes" | "no"): string {
  const t = sentence.replace(ONE, (_, head: string, said: string) => `${head}${said})`);
  return side === "no" ? t.replace(MARKET, (_, p: string) => `from the market's ${flip(p)} for No`) : t;
}
/** A price of 1 cent is the lowest PredictIt has, so it cannot say less than 1 in 100. */
export const FLOOR_WORDS = "PredictIt has no price under 1¢, so its 1% means 1% or less: this gap may be nothing at all.";
const atFloor = (r: BestBet) => r.leg.side === "yes" && r.implied != null && r.implied <= 0.01 + 1e-9 && /^One outside source puts Yes at \S+(?: 1%)? \(PredictIt /.test(r.reason.sentence);

/** A Best bets row with its words right. A row that needs nothing comes back as it is. */
export function rightWords(r: BestBet, now: number): BestBet {
  const outside = r.reason.type === "outside-view", also = r.also.map((a) => (a.type === "outside-view" ? { ...a, sentence: outsideSentence(a.sentence, r.leg.side) } : a));
  const first = outside ? outsideSentence(r.reason.sentence, r.leg.side) : r.reason.sentence, sentence = outside && atFloor(r) && !first.includes(FLOOR_WORDS) ? `${first} ${FLOOR_WORDS}` : first;
  const wrongIf = outside && r.leg.side === "no" ? r.wrongIf.replace(AGREE, "$1 for Yes") : r.wrongIf;
  const out = { ...r, also, wrongIf, reason: { ...r.reason, sentence } };
  // The rule runs on past the end the exchange lists: the money can be tied up until the rule's own last day.
  return r.until && !r.setLegs.length ? { ...out, payoff: payoff(r.cost, r.until, now) } : out;
}

const money = (x: number) => (x < 1 ? "under $1" : `$${Math.floor(x).toLocaleString("en-US")}`);
/**
 * "thin: $2 resting" under a BUY was the smaller of the two sides, so a No with $155,000 on offer was called thin for what
 * stood on Yes. Now it is the bought side's own, and a thin other side is said as what it is: few to sell to.
 */
export function thinAtSide(flags: readonly string[], side: "yes" | "no", q: { bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null }, under = 100): string[] {
  const rest = (s: "yes" | "no") => { const n = s === "yes" ? q.askSize : q.bidSize, p = s === "yes" ? q.ask : q.bid == null ? null : 1 - q.bid; return n != null && n > 0 && p != null ? n * p : null; };
  const mine = rest(side), theirs = rest(side === "yes" ? "no" : "yes"), said = [
    ...(mine != null && mine < under ? [`thin: ${money(mine)} on offer at this price`] : []),
    ...(theirs != null && theirs < under ? [`little to sell to: ${money(theirs)} rests on the other side`] : []),
  ];
  return flags.flatMap((f) => (/^thin: \S+ resting$/.test(f) ? said : [f]));
}
/** The boards' BUYs with that line right, for the page only. The map given is not changed. */
export function buysAtSide<V extends ShownVerdict>(rows: ReadonlyArray<{ venue: string; id: string; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null }>, verdicts: ReadonlyMap<string, V>): ReadonlyMap<string, V> {
  let out: Map<string, V> | null = null;
  for (const r of rows) {
    const key = `${r.venue}|${r.id}`, v = verdicts.get(key);
    if (!v || v.call === "NO BET" || !v.flags.some((f) => f.startsWith("thin: "))) continue;
    (out ??= new Map(verdicts)).set(key, { ...v, flags: thinAtSide(v.flags, v.call === "BUY YES" ? "yes" : "no", r) });
  }
  return out ?? verdicts;
}
