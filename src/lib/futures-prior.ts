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
import { sessionMissing } from "./prev-close.ts";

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
  /** accuracy2: the previous close Yahoo gave while this symbol's session still traded (sessionPrevOf), if kept. */
  kept?: SessionPrev | null;
};

export function futuresPrior(x: PriorInput): { prior: number; from: "bars" | "yahoo" | "kept"; day: string | null } | null {
  const fallback = x.yahooPrev != null && Number.isFinite(x.yahooPrev) && x.yahooPrev > 0 ? { prior: x.yahooPrev, from: "yahoo" as const, day: null } : null;
  if (!(x.price > 0) || !Number.isFinite(x.priceAt)) return fallback;
  const session = futuresTradeDate(x.priceAt);
  if (futuresTradeDate(x.now) <= session) return fallback; // the session still trades: Yahoo's prior is the last settlement
  // accuracy2: the settlement Yahoo gave as the previous close while this session traded is the same contract's, so it
  // comes before the bars, whose close before the session is the old contract's across a roll.
  const kept = x.kept;
  if (kept && kept.session === session && Number.isFinite(kept.prev) && kept.prev > 0) return { prior: kept.prev, from: "kept", day: null };
  const byDay = new Map<string, number>();
  for (const b of x.bars) if (b && b.c > 0 && Number.isFinite(b.t)) byDay.set(futuresTradeDate(b.t), b.c);
  const own = byDay.get(session);
  if (own == null || Math.abs(own / x.price - 1) > SAME_CONTRACT) return fallback;
  const before = [...byDay.keys()].filter((d) => d < session).sort().at(-1);
  if (!before) return fallback;
  // pipeline10: Yahoo's daily answer can leave out a day (the saved one lacks corn's 2026-02-25), and the bar
  // before is then two sessions old. No second store holds futures by contract, so Yahoo's own previous close stands.
  if (sessionMissing(before, session)) return fallback;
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

/**
 * accuracy2 (2026-12-21): after a session ends, the close before it was taken from the daily bars, and across a contract
 * roll that bar is the OLD contract's. The live check of Friday 2026-12-18 13:49 ET (run 50366114547, sessions
 * trading, Yahoo's previous close = Thursday's settlement of the quoted contract) against Sunday 2026-12-20 17:52 ET
 * (run 50691113709, every session over, the bars' prior) put 34 of 65 futures more than 0.3% apart, all in the
 * December roll week: GC=F and MGC=F both 3,734.7 on Friday, but on Sunday GC=F kept 3,734.7 (-1.52%, right) while
 * MGC=F's rolled bars gave 3,714.3 (-0.98%, wrong); CL=F's bars gave 81.51 (-1.01%) against Friday's 80.91 (-0.27%,
 * right), and tabs13 then copied CL=F's onto MCL=F; ES=F +2.44% against +1.53%. The fix keeps, per symbol, the
 * previous close Yahoo gives while the session still trades (constant through a session: the settlement before it,
 * of the same contract) and uses it once the session is over. Pure; the store is futures-session-prev.server.ts.
 */
export type SessionPrev = { session: string; prev: number; at: number };
export type SessionPrevs = Record<string, SessionPrev>;

/** How long a kept entry is worth keeping: a session over a long weekend is at most four days back. */
export const SESSION_PREV_KEEP_MS = 6 * 86_400_000;
/**
 * A print older than this is not taken: the market is halted or its own session has closed (ICE softs stop at 1:30 p.m.
 * New York inside the 18:00-to-18:00 trade date), and Yahoo's previous close may already be the session's last trade.
 * Yahoo's futures prints run about 10 minutes behind the exchange.
 */
export const SESSION_PREV_FRESH_MS = 20 * 60_000;

/** From this long before the next trade date starts (18:00), Yahoo's previous close is the session's own settlement. */
const SETTLED_LEAD_MS = 3600_000;

/**
 * The entry a quote gives while its session still trades: Yahoo's own previous close then (price / (1 + change)).
 * Null once the session is over (Yahoo's previous close is then the same session's last trade), when the print is
 * not fresh, or on unusable figures.
 *
 * audit29 (2026-12-28): over means from 17:00 New York, not 18:00. In the hour between, the live check's saved reports of
 * 12-16, 12-22 and 12-24 show the crypto futures, which still print, already measured from the session's own settlement
 * (SOL=F 59.30 all day, 61.40 at 17:52). Before 17:00 the figure given for one print changed on 2 of 8,084 prints.
 */
export function sessionPrevOf(q: { price: number; change: number; asOf?: number | null } | null | undefined, now: number): SessionPrev | null {
  if (!q || !(q.price > 0) || !Number.isFinite(q.change) || !(q.change > -1) || q.asOf == null || !Number.isFinite(q.asOf)) return null;
  if (now - q.asOf > SESSION_PREV_FRESH_MS || q.asOf - now > 60_000) return null;
  const session = futuresTradeDate(q.asOf);
  if (futuresTradeDate(now + SETTLED_LEAD_MS) > session) return null;
  const prev = q.price / (1 + q.change);
  return Number.isFinite(prev) && prev > 0 ? { session, prev, at: q.asOf } : null;
}

/**
 * Two stores merged: per symbol the later session wins, and within a session the LATEST read (sessionPrevOf takes none
 * from 17:00 on). Old entries dropped. audit29: it was the first read, but a symbol can move to the next contract inside a
 * session, and its previous close with it: LE=F on 2026-12-24 went from 222.50 against 219.50 to 226.83 against 224.33, so
 * the first read made the finished day +3.29% where it was +1.07%. The latest read is nearest the price it is set against.
 */
export function mergeSessionPrevs(a: SessionPrevs | null | undefined, b: SessionPrevs | null | undefined, now: number): SessionPrevs {
  const out: SessionPrevs = {};
  const cut = futuresTradeDate(now - SESSION_PREV_KEEP_MS);
  for (const src of [a, b]) {
    for (const [symbol, e] of Object.entries(src ?? {})) {
      if (!e || typeof e.session !== "string" || !(e.prev > 0) || !Number.isFinite(e.at) || e.session < cut) continue;
      const had = out[symbol];
      if (!had || e.session > had.session || (e.session === had.session && e.at > had.at)) out[symbol] = { session: e.session, prev: e.prev, at: e.at };
    }
  }
  return out;
}

/**
 * e2e2 (e2e1 next-round item 1): the Live poll's day-change base for a future, from what the poll already read. The
 * poll (live-monitor.functions.ts readSpark) took Yahoo's chartPreviousClose for every symbol; once a future's session
 * is over that is the same session's last trade, so a settled future read about 0% on the Live tiles while the Futures
 * board (market.functions.ts futuresPriors) read its real day. While the session trades, the poll's own previous close
 * is kept (sessionPrevOf, the store the board shares); once it is over, the kept settlement is the base. No daily bars
 * are asked here (no new request): without a kept entry Yahoo's figure stands, as before. Pure.
 */
export function pollFuturesBase(q: { id: string; price: number; prevClose: number | null; asOf: number | null }, kept: SessionPrevs, now: number): { base: number | null; note: SessionPrev | null } {
  if (!q.id.endsWith("=F") || q.prevClose == null || !(q.prevClose > 0) || q.asOf == null || !(q.price > 0)) return { base: q.prevClose, note: null };
  const note = sessionPrevOf({ price: q.price, change: q.price / q.prevClose - 1, asOf: q.asOf }, now);
  const got = futuresPrior({ bars: [], price: q.price, priceAt: q.asOf, now, yahooPrev: q.prevClose, kept: kept[q.id] ?? null });
  return { base: got?.prior ?? q.prevClose, note };
}
