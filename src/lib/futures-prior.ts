// A future's "vs prior close" after its session has settled (dataaudit3 item 1, open item W8/W13). Pure.
//
// WHY. Yahoo's quote for a future whose session is over gives the day's SETTLEMENT as its price and the same session's
// last trade as its previous close: read on 2026-12-14 (Sunday evening, cotton not yet open), CT=F said 92.23 with a
// previous close of 92.39, so the board showed -0.17% "vs prior close" while the day had settled +1.03% above
// Thursday's 91.29 (src/lib/__fixtures__/dataaudit3/futures-after-settlement.json). While a session trades, Yahoo's
// previous close is the session before's settlement, as it should be (corn and the S&P future the same evening).
//
// THE RULE. A future's trade date runs from 18:00 New York time to 18:00 the next day (CME Globex; ICE softs open later
// but inside the same window). When the price's own trade date is over (the trade date now is later), the prior close
// is the daily bar before the price's session, taken from the daily bars, provided the bars carry that session at the
// price (within 0.5%: the bars and the quote are the same contract; corn's Friday bar on 2026-12-14 was still the
// December contract at 427.25 against March's 444). Otherwise Yahoo's own previous close stands.

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** The futures trade date of a moment: the New York date six hours later (so 18:00 ET starts the next date). */
export function futuresTradeDate(ms: number): string {
  return ET.format(new Date(ms + 6 * 3600_000));
}

/** The bars and the quote agree on the session when within this share of each other. */
export const SAME_CONTRACT = 0.005;

export type PriorInput = {
  /** Daily bars, oldest first: Yahoo stamps each at 00:00 of its trade date (New York), an unfinished one at its last trade. */
  bars: ReadonlyArray<{ t: number; c: number }>;
  price: number;
  /** When the price was printed (ms). */
  priceAt: number;
  now: number;
  /** Yahoo's own previous close for the quote. */
  yahooPrev: number | null | undefined;
};

export function futuresPrior(x: PriorInput): { prior: number; from: "bars" | "yahoo"; day: string | null } | null {
  const fallback = x.yahooPrev != null && Number.isFinite(x.yahooPrev) && x.yahooPrev > 0 ? { prior: x.yahooPrev, from: "yahoo" as const, day: null } : null;
  if (!(x.price > 0) || !Number.isFinite(x.priceAt)) return fallback;
  const session = futuresTradeDate(x.priceAt);
  if (futuresTradeDate(x.now) <= session) return fallback; // the session still trades: Yahoo's prior is the last settlement
  const byDay = new Map<string, number>();
  for (const b of x.bars) if (b && b.c > 0 && Number.isFinite(b.t)) byDay.set(futuresTradeDate(b.t), b.c);
  const own = byDay.get(session);
  if (own == null || Math.abs(own / x.price - 1) > SAME_CONTRACT) return fallback;
  const before = [...byDay.keys()].filter((d) => d < session).sort().at(-1);
  if (!before) return fallback;
  return { prior: byDay.get(before)!, from: "bars", day: before };
}

/**
 * tabs13 stage b (2026-12-20): a smaller contract whose own daily bars could not place its finished session (Yahoo's
 * daily series for a micro or mini contract is often missing or on another month) kept Yahoo's previous close, which
 * after the session is that same session's last trade. The live Futures list read on Sunday 2026-12-20 showed CL=F
 * and MCL=F both at 80.69 but -1.01% against -0.27%, and GC=F and MGC=F both at 3,677.90 but -1.52% against -0.98%.
 * The smaller contract settles at the full-size contract's price (signals/same-contract.ts), so when the full-size
 * contract's prior came from the bars, both are due (their session is over) and their prices agree within
 * SAME_CONTRACT, the smaller one takes that prior. Otherwise nothing changes.
 */
export function sameContractPriors(
  settled: ReadonlyMap<string, number>,
  due: ReadonlySet<string>,
  prices: ReadonlyMap<string, number>,
  pairs: Readonly<Record<string, string>>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [small, full] of Object.entries(pairs)) {
    if (settled.has(small) || !due.has(small) || !due.has(full)) continue;
    const prior = settled.get(full);
    const a = prices.get(small);
    const b = prices.get(full);
    if (prior == null || !(prior > 0) || a == null || b == null || !(a > 0) || !(b > 0)) continue;
    if (Math.abs(a / b - 1) > SAME_CONTRACT) continue;
    out.set(small, prior);
  }
  return out;
}

/**
 * tabs14 (2026-12-20): the words under a future's change when its session is over and neither its own daily bars nor a
 * full-size twin gave the settlement before it (HO=F and RB=F on Sunday 2026-12-20: -0.27% and -0.39% against the
 * session's own last trade). The figure stays, named for what it is, instead of passing as the day's change.
 */
export const SINCE_LAST_TRADE = {
  text: "since last trade",
  title: "The session is over and the settlement before it could not be read, so this is Yahoo's change since the session's own last trade, not the day's change from the prior close.",
} as const;

/** The due futures (session over) whose change still rests on Yahoo's same-session figure: no settled prior was found. */
export function sinceLastTradeOf(due: ReadonlySet<string>, settled: ReadonlyMap<string, number>): Set<string> {
  return new Set([...due].filter((symbol) => !settled.has(symbol)));
}
