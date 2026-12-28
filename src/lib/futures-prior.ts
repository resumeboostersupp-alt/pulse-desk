// A future's "vs prior close" after its session has settled (dataaudit3 item 1, open item W8/W13). Pure.
//
// WHY. Yahoo's quote for a future whose session is over gives the day's SETTLEMENT as its price and the same session's
// last trade as its previous close: read on 2026-12-14 (Sunday evening, cotton not yet open), CT=F said 92.23 with a
// previous close of 92.39, so the board showed -0.17% "vs prior close" while the day had settled +1.03% above
// Thursday's 91.29 (src/lib/__fixtures__/dataaudit3/futures-after-settlement.json). While a session trades, Yahoo's
// previous close is the session before's settlement, as it should be (corn and the S&P future the same evening).
//
// THE RULE. A future's trade date runs from 18:00 New York time to 18:00 the next day (CME Globex; ICE softs open later
// but inside the same window). While the price's own trade date runs, Yahoo's previous close is the settlement before it.
// Once it is over, the settlement is the one kept while the session traded (sessionPrevOf, settleFutures), else the row
// says it is not known. Until e2e14 the daily bars' close before the session stood in for it.

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** The futures trade date of a moment: the New York date six hours later (so 18:00 ET starts the next date). */
export function futuresTradeDate(ms: number): string {
  return ET.format(new Date(ms + 6 * 3600_000));
}

/** Two contracts on one underlying settled at the same price when within this share of each other (tabs13). */
export const SAME_CONTRACT = 0.005;

/**
 * tabs14 (2026-12-20): the words under a future's change when its session is over and the settlement before it is not
 * known (HO=F and RB=F on Sunday 2026-12-20: -0.27% and -0.39% against the session's own last trade). The figure stays, named for what it is, instead of passing as the day's change.
 */
export const SINCE_LAST_TRADE = {
  text: "since last trade",
  title: "The session is over and the settlement before it could not be read, so this is Yahoo's change since the session's own last trade, not the day's change from the prior close.",
} as const;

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
 * e2e14 (2026-12-28): the close a finished session is measured from is KNOWN only from the kept store. The daily bars are a
 * guess: read back from the live check's 300 saved reports of 12-14 to 12-28 (research/e2e14/audit.md), after the
 * 2026-12-24 session the board's bars gave Brent -2.99% (right: -0.26%), aluminium -4.78% (-0.42%) and butter +8.40%
 * (+1.79%), with nothing on the row to say so. Yahoo's own previous close is then the session's last trade. So a finished
 * future takes its own kept close, else that of its twin on the same underlying at the same price (signals/
 * same-contract.ts, either way round), else its row says "since last trade" (Quote.sinceLastTrade). Never the bars.
 */
export type FutureRow = { feed?: string; price: number; change: number; asOf?: number | null; sinceLastTrade?: true };

/** Whether a quote's own session is over (its price is that session's last). */
export function sessionOver(asOf: number | null | undefined, now: number): boolean {
  return asOf != null && Number.isFinite(asOf) && futuresTradeDate(asOf) < futuresTradeDate(now);
}

/** audit29: the hour before the next trade date, when the feed's previous close is already the session's own settlement. */
export function sessionSettled(asOf: number | null | undefined, now: number): boolean {
  return asOf != null && Number.isFinite(asOf) && !sessionOver(asOf, now) && futuresTradeDate(asOf) < futuresTradeDate(now + SETTLED_LEAD_MS);
}

/** The kept close of the very session this price was printed in, or null. */
export function keptPrior(symbol: string, asOf: number, kept: SessionPrevs): number | null {
  const e = kept[symbol];
  return e && e.prev > 0 && e.session === futuresTradeDate(asOf) ? e.prev : null;
}

/**
 * Board rows with every finished future measured from its known settlement, or marked as not. Rows of a session still
 * trading, and every other market, pass through. Safe to run again on its own output once more closes are held (only the
 * price and the kept closes decide). Returns the input itself when nothing changes.
 */
export function settleFutures<T extends FutureRow>(rows: T[], kept: SessionPrevs, now: number, pairs: Readonly<Record<string, string>>): Array<T & { sinceLastTrade?: true }> {
  const over = new Map<string, T>();
  for (const r of rows) if (r.feed?.endsWith("=F") && r.price > 0 && sessionOver(r.asOf, now)) over.set(r.feed, r);
  const settled = (r: T) => Boolean(r.feed?.endsWith("=F")) && r.price > 0 && sessionSettled(r.asOf, now);
  if (!over.size && !rows.some(settled)) return rows;
  const twins = new Map<string, string[]>();
  for (const [small, full] of Object.entries(pairs)) {
    twins.set(small, [...(twins.get(small) ?? []), full]);
    twins.set(full, [...(twins.get(full) ?? []), small]);
  }
  let moved = false;
  const out = rows.map((r) => {
    // audit29: from 17:00 to 18:00 New York the kept settlement is used where it is held; without one the feed's own
    // figure stands (right for every future that stops at 17:00, a wrong 0% or so for the coins, which print on).
    if (r.feed && settled(r)) {
      const prior = keptPrior(r.feed, r.asOf!, kept);
      if (prior == null || r.price / prior - 1 === r.change) return r;
      moved = true;
      return { ...r, change: r.price / prior - 1 };
    }
    if (!r.feed || over.get(r.feed) !== r) return r;
    let prior = keptPrior(r.feed, r.asOf!, kept);
    for (const t of prior == null ? (twins.get(r.feed) ?? []) : []) {
      const q = over.get(t);
      if (!q || futuresTradeDate(q.asOf!) !== futuresTradeDate(r.asOf!) || Math.abs(q.price / r.price - 1) > SAME_CONTRACT) continue;
      prior ??= keptPrior(t, q.asOf!, kept);
    }
    if (prior == null) {
      if (r.sinceLastTrade) return r;
      moved = true;
      return { ...r, sinceLastTrade: true as const };
    }
    const change = r.price / prior - 1;
    if (!r.sinceLastTrade && change === r.change) return r;
    moved = true;
    const next = { ...r, change };
    delete next.sinceLastTrade;
    return next;
  });
  return moved ? out : rows;
}

/**
 * e2e2 (e2e1 next-round item 1): the Live poll's day-change base for a future, from what the poll already read. The
 * poll (live-monitor.functions.ts readSpark) took Yahoo's chartPreviousClose for every symbol; once a future's session
 * is over that is the same session's last trade, so a settled future read about 0% on the Live tiles while the Futures
 * board read its real day. While the session trades, the poll's own previous close is kept (sessionPrevOf, the store the
 * board shares); once it is over, the kept settlement is the base. e2e14: without a kept entry the base is not known, so
 * it is null and the tile shows no change; Yahoo's figure stood there with nothing to say it was not the day's. Pure.
 */
export function pollFuturesBase(q: { id: string; price: number; prevClose: number | null; asOf: number | null }, kept: SessionPrevs, now: number): { base: number | null; note: SessionPrev | null } {
  if (!q.id.endsWith("=F") || q.prevClose == null || !(q.prevClose > 0) || q.asOf == null || !(q.price > 0)) return { base: q.prevClose, note: null };
  if (sessionOver(q.asOf, now)) return { base: keptPrior(q.id, q.asOf, kept), note: null };
  if (sessionSettled(q.asOf, now)) return { base: keptPrior(q.id, q.asOf, kept) ?? q.prevClose, note: null };
  return { base: q.prevClose, note: sessionPrevOf({ price: q.price, change: q.price / q.prevClose - 1, asOf: q.asOf }, now) };
}
