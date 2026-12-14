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
