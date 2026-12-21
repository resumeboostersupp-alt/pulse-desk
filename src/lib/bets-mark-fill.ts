// learn7 (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas"; learn7-brief.md item 4).
// Pure: no database, no network, nothing can place an order.
//
// learn6's why-study (2026-12-21-learn6-bets-why-study) found that sides win about as often as their marked price says
// and that the whole loss is the cost of buying at the ask (1.2 to 4.8 cents of spread over the mark, plus the taker
// fee). This is the described-only study registered as 2026-12-21-learn7-bets-mark-fill-study: would a resting limit
// at the mark (inside the spread), which pays no spread and only the maker fee, have filled, and what did the fills
// earn when held to settlement? Read from the stored quotes (bet_ticks) and public trade tapes (bet_trades) of the
// tracked markets and the stored results (bet_results). Shown nowhere as a call; it decides only whether a forward
// test of quotes at the mark is registered (the trigger is fixed in the entry, MARK_FILL.trigger here).
import { bandOf, VALUE_BANDS } from "./bet-value.ts";
import { clusteredMean, halves, paperMakerFee, type Stat, type TapeTrade, type Tick } from "./bets-strategy.ts";

export const MARK_FILL_ID = "2026-12-21-learn7-bets-mark-fill-study";

/** The frozen study rule (register 2026-12-21-learn7-bets-mark-fill-study). */
export const MARK_FILL = {
  /** A quote is placed only when the spread leaves a whole cent strictly inside it (2 cents or more), at most 10 cents. */
  minSpread: 0.02,
  maxSpread: 0.1,
  /** A quote lives until the market's next stored tick, at most 30 minutes (the registered paper market-making life). */
  lifeMs: 30 * 60_000,
  trigger: { minFills: 60, minMarkets: 15 },
} as const;

const EPS = 1e-9;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** One less a price, to the tenth of a cent (prices are stored as floats). */
const oneLess = (p: number) => Math.round((1 - p) * 1000) / 1000;

/**
 * The two limit prices at the mark, in whole cents strictly inside the spread: a "yes" bid at the midpoint rounded down
 * and a "yes" offer (a "no" bid) at the midpoint rounded up; each moved one cent inward when the rounding lands on the
 * book's own bid or ask. Null when the spread is outside the rule.
 */
export function markQuotes(t: Pick<Tick, "bid" | "ask">, rule = MARK_FILL): { bid: number; ask: number } | null {
  if (!finite(t.bid) || !finite(t.ask) || !(t.bid > 0) || !(t.ask < 1) || t.ask < t.bid) return null;
  const spread = t.ask - t.bid;
  if (spread < rule.minSpread - EPS || spread > rule.maxSpread + EPS) return null;
  const midC = ((t.bid + t.ask) / 2) * 100;
  const bidC = Math.max(Math.round(t.bid * 100) + 1, Math.floor(midC + EPS));
  const askC = Math.min(Math.round(t.ask * 100) - 1, Math.ceil(midC - EPS));
  if (bidC / 100 >= t.ask - EPS || askC / 100 <= t.bid + EPS) return null;
  return { bid: bidC / 100, ask: askC / 100 };
}

export type MarkFill = {
  venue: string;
  id: string;
  /** When the quote was placed (the tick) and when the tape filled it. */
  placed: number;
  at: number;
  /** "yes": a yes bid at the mark filled; "no": a yes offer at the mark filled (a no bought at one less it). */
  side: "yes" | "no";
  /** The price paid for the side bought, and the book's ask for that side at the tick (what a taker would have paid). */
  price: number;
  takerPrice: number;
  /** Also filled under the strict rule (a trade strictly through the limit, not at it). */
  strict: boolean;
};

/**
 * The fill rule: a quote at the mark is alone at the best price inside the spread, so the first later trade on the tape
 * (inside its life) in which the taker sold "yes" at or below the yes bid fills it; the first in which the taker bought
 * "yes" at or above the offer fills that. `strict` marks fills where the trade printed strictly through the limit
 * (the queue-free reading is the main one; strict is the sensitivity).
 */
export function markFills(ticks: readonly Tick[], trades: readonly TapeTrade[], rule = MARK_FILL): { quotes: number; fills: MarkFill[] } {
  const byMarket = new Map<string, Tick[]>();
  for (const t of ticks) {
    const k = `${t.venue}|${t.id}`;
    const list = byMarket.get(k) ?? [];
    list.push(t);
    byMarket.set(k, list);
  }
  const tape = new Map<string, TapeTrade[]>();
  for (const tr of trades) {
    const k = `${tr.venue}|${tr.id}`;
    const list = tape.get(k) ?? [];
    list.push(tr);
    tape.set(k, list);
  }
  const fills: MarkFill[] = [];
  let quotes = 0;
  for (const [k, list0] of byMarket) {
    const tt = tape.get(k);
    if (!tt?.length) continue; // only markets with a stored tape can tell a fill
    const list = [...list0].sort((a, b) => a.at - b.at);
    tt.sort((a, b) => a.at - b.at);
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      const mq = markQuotes(q, rule);
      if (!mq) continue;
      quotes++;
      const end = Math.min(i + 1 < list.length ? list[i + 1].at : Infinity, q.at + rule.lifeMs);
      let yes = false;
      let no = false;
      let lo = 0;
      let hi = tt.length;
      while (lo < hi) {
        const md = (lo + hi) >> 1;
        if (tt[md].at <= q.at) lo = md + 1;
        else hi = md;
      }
      for (let j = lo; j < tt.length; j++) {
        const tr = tt[j];
        if (tr.at > end) break;
        if (!yes && tr.takerSide === "no" && tr.yesPrice <= mq.bid + EPS) {
          yes = true;
          fills.push({ venue: q.venue, id: q.id, placed: q.at, at: tr.at, side: "yes", price: mq.bid, takerPrice: q.ask as number, strict: tr.yesPrice < mq.bid - EPS });
        }
        if (!no && tr.takerSide === "yes" && tr.yesPrice >= mq.ask - EPS) {
          no = true;
          fills.push({ venue: q.venue, id: q.id, placed: q.at, at: tr.at, side: "no", price: oneLess(mq.ask), takerPrice: oneLess(q.bid as number), strict: tr.yesPrice > mq.ask + EPS });
        }
        if (yes && no) break;
      }
    }
  }
  return { quotes, fills };
}

/** One fill held to settlement, per contract, after the maker fee (Kalshi at its designated-series rate on every fill, the higher case; Polymarket none). */
export const markResult = (f: Pick<MarkFill, "venue" | "side" | "price">, yes: boolean): number => {
  const won = f.side === "yes" ? yes : !yes;
  return (won ? 1 : 0) - f.price - paperMakerFee(f.venue, f.price);
};

export type MarkCell = {
  venue: string;
  band: string;
  /** Settled fills: mean after the maker fee (cents a share), clustered by market; the same under the strict rule. */
  all: Stat;
  strict: Stat;
  early: Stat;
  late: Stat;
  /** How often the side won less the price paid at the mark (cents): the edge before the fee. */
  edgeC: number | null;
  /** What a taker at the same tick would have made on the same fills (cents a share, before its fee): the adverse-selection control. */
  takerC: number | null;
  markets: number;
  clears: boolean;
};

const cents = (x: number | null) => (x == null ? null : Math.round(x * 10000) / 100);
const statC = (s: Stat): Stat => ({ ...s, mean: cents(s.mean), se: cents(s.se) });

/** The study's table: exchange x price band of the side bought (learn6's bands), settled fills only, and the fixed trigger. */
export function markFillStudy(ticks: readonly Tick[], trades: readonly TapeTrade[], results: ReadonlyMap<string, boolean>, rule = MARK_FILL) {
  const { quotes, fills } = markFills(ticks, trades, rule);
  const settled = fills.filter((f) => results.has(`${f.venue}|${f.id}`));
  const quotedMarkets = new Set(ticks.map((t) => `${t.venue}|${t.id}`));
  const tapeMarkets = new Set(trades.map((t) => `${t.venue}|${t.id}`));
  const cells: MarkCell[] = [];
  for (const venue of [...new Set(settled.map((f) => f.venue))].sort()) {
    for (let b = 0; b < VALUE_BANDS.length; b++) {
      const these = settled.filter((f) => f.venue === venue && bandOf(f.price) === b);
      if (!these.length) continue;
      const rows = these.map((f) => ({ cluster: `${f.venue}|${f.id}`, x: markResult(f, results.get(`${f.venue}|${f.id}`) as boolean), at: f.at, f }));
      const [e, l] = halves(rows);
      const all = clusteredMean(rows);
      const strict = clusteredMean(rows.filter((r) => r.f.strict));
      const early = clusteredMean(e);
      const late = clusteredMean(l);
      const markets = new Set(rows.map((r) => r.cluster)).size;
      const won = (r: (typeof rows)[number]) => ((r.f.side === "yes") === (results.get(r.cluster) as boolean) ? 1 : 0);
      const edge = rows.reduce((a, r) => a + won(r) - r.f.price, 0) / rows.length;
      const taker = rows.reduce((a, r) => a + won(r) - r.f.takerPrice, 0) / rows.length;
      const clears = all.mean != null && all.mean > 0 && rows.length >= rule.trigger.minFills && markets >= rule.trigger.minMarkets && (early.mean ?? -1) > 0 && (late.mean ?? -1) > 0;
      const [lo, hi] = VALUE_BANDS[b];
      cells.push({ venue, band: `${Math.round(lo * 100)}-${Math.round(hi * 100)}¢`, all: statC(all), strict: statC(strict), early: statC(early), late: statC(late), edgeC: cents(edge), takerC: cents(taker), markets, clears });
    }
  }
  const byVenue = (v: string) => {
    const q = fills.filter((f) => f.venue === v);
    return { venue: v, fills: q.length, settled: settled.filter((f) => f.venue === v).length, strictShare: q.length ? Math.round((q.filter((f) => f.strict).length / q.length) * 1000) / 1000 : null };
  };
  const venues = [...new Set(fills.map((f) => f.venue))].sort().map(byVenue);
  const cleared = cells.filter((c) => c.clears).map((c) => `${c.venue} ${c.band}`);
  return {
    registerId: MARK_FILL_ID,
    rule,
    quotes,
    fills: fills.length,
    settled: settled.length,
    markets: { quoted: quotedMarkets.size, withTape: tapeMarkets.size, settledWithFill: new Set(settled.map((f) => `${f.venue}|${f.id}`)).size },
    venues,
    cells,
    trigger: cleared.length
      ? { met: true, bands: cleared, words: `A band cleared its cost at the mark (${cleared.join(", ")}): a forward test of quotes at the mark may be registered (a new entry; no orders).` }
      : { met: false, bands: [], words: "No band cleared its cost at the mark under the fixed trigger: no forward test is registered." },
  };
}
export type MarkFillStudy = ReturnType<typeof markFillStudy>;
