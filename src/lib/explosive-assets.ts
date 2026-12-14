// Coins, commodities, currencies, stock-index and rate futures on the Explosive tab (owner 2026-12-07: "I only see
// stocks in the explosive stocks and assets tab. I can't see assets or crypto. Fix this and upgrade it"). Pure; display
// only. Every figure comes from a loader the site already runs:
//   coins       the Crypto tab's exchange board (Coinbase 24-hour stats, Binance where Coinbase has none) and the coin
//               driver strip (the daily snapshot of flows, network, liquidity, funding, macro and mood);
//   futures     the Futures tab's "in context" loader (a year of Yahoo daily closes, 20-day realized volatility);
//   currencies  the Currencies tab's same loader;
//   tested      the breakout radar's after-close check (register 2026-12-05-breakout-rules-history): for futures the
//               trend template PASSED on history; for coins no rule did.
// Nothing here ranks for a list that is graded, and nothing is a forecast.
import type { ExtraRow } from "./tab-extras.server.ts";
import type { BoardRow } from "./outside/exchange-board.ts";
import type { AssetLiveRow } from "./explosive-v3.ts";
import { DIR_RULE, REASON_WORDS, tallyOf, votesOf, type DirInputs, type LeadReason, type LeadScope, type RowLead, type Tally, type Votes } from "./explosive-direction.ts";
import { breakoutForwardList } from "./breakout-forward-list.ts";
import type { HistReadings } from "./explosive-history.ts";

export type AssetClass = "coin" | "commodity" | "currency" | "index" | "rates";
export const CLASS_WORDS: Record<AssetClass, string> = { coin: "Coins", commodity: "Commodities", currency: "Currencies", index: "Stock indexes", rates: "Interest rates" };
export const CLASS_ONE: Record<AssetClass, string> = { coin: "coin", commodity: "commodity", currency: "currency", index: "stock index", rates: "rates" };

export type AssetRow = {
  key: string;
  cls: AssetClass;
  /** Display symbol and name. */
  symbol: string;
  name: string;
  /** The Yahoo feed of a future or currency ("CL=F"), the key the breakout collector reads it under. */
  feed?: string | null;
  /** How to open its chart: a coin id ("SOL-USD") or the price board's id. */
  open: { kind: "crypto"; id: string } | { kind: "board"; id: string };
  price: number | null;
  /** Change over the last day (coins: 24 hours), week and month. */
  d1: number | null;
  w1: number | null;
  m1: number | null;
  /** Where the price sits in its year, 0 (low) to 1 (high). */
  place52: number | null;
  /** How unusual today is, as a multiple: the day's move in typical daily moves (futures, currencies), or the 24-hour
   *  trading volume against the 30-day daily average (coins). */
  unusual: number | null;
  unusualKind: "move" | "volume" | null;
  /** The site's untested signals for it: coins only (the driver strip). */
  lean: "up" | "down" | "mixed" | null;
  leanWhy: string | null;
  /** The futures trend template (passed on history) at the last radar check: true, false, or null when not checked. */
  tested: boolean | null;
  /** Explosive round 3's readings at the last close (breakout collector), or null when not read. */
  x3?: AssetLiveRow | null;
  /** The same direction readings from the loader's own closes (futures, currencies: two years of Yahoo closes) or the
   *  coin's Coinbase daily candles, used where the collector has no reading (explosive-history.ts). */
  hist?: HistReadings | null;
  /** A currency fixed to another (the board names it "fixed to"): its day moves are quote noise, never unusual. */
  peg?: boolean;
  /** Currencies on an unfinished UTC day: today's early quote against the last close. The row's d1, place in the year
   *  and "unusual" are the last FULL day's; the early quote is shown beside them, never tested. */
  early?: number | null;
  /** Coins: both venues' 24-hour changes when they differ by 5 points or more (the busier venue's is shown). */
  venues?: { coinbase: number; binance: number; shown: "Coinbase" | "Binance" } | null;
  /** Coins: coins traded on Coinbase in the last 24 hours (the numerator of the volume multiple). */
  vol24?: number | null;
  /** Coins: days of daily history when fewer than 30, so no usual volume can be measured. */
  volumeDays?: number | null;
};

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

const CURRENCY_ROOTS = new Set(["6A", "6B", "6C", "6E", "6J", "6L", "6M", "6N", "6S", "M6A", "M6B", "M6C", "M6E", "MCD", "MJY", "MSF", "MIR", "E7", "J7"]);
const INDEX_ROOTS = new Set(["ES", "NQ", "YM", "RTY", "EMD", "MES", "MNQ", "MYM", "M2K"]);
const RATES_ROOTS = new Set(["ZB", "ZN", "ZF", "ZT", "UB", "TN", "ZQ", "SR3", "2YY", "5YY", "10Y", "30Y"]);
const COIN_ROOTS = new Set(["BTC", "ETH", "MBT", "MET"]);

/**
 * The class of a future: by its contract root first (the Futures tab files micro contracts under "Other", so the
 * micro Australian dollar and pound, M6A=F and M6B=F, read as commodities until 2026-12-07), then by its group.
 */
export function futuresClass(group: string, feed?: string | null): AssetClass {
  const root = String(feed ?? "").toUpperCase().replace(/=F$/, "");
  if (CURRENCY_ROOTS.has(root)) return "currency";
  if (INDEX_ROOTS.has(root)) return "index";
  if (RATES_ROOTS.has(root)) return "rates";
  if (COIN_ROOTS.has(root)) return "coin";
  if (group === "Stock indexes") return "index";
  if (group === "Interest rates") return "rates";
  if (group === "Currencies") return "currency";
  if (group === "Crypto") return "coin";
  return "commodity";
}

/**
 * Today's move in typical daily moves: |ln(1 + d1)| over the 20-day realized volatility / sqrt(252), the registered
 * event line (2026-12-07-explosive-direction-*: |ln(c_t/c_t-1)| at least 2 sd). Until 2026-12-07 the page divided the
 * plain change, which put KE=F's +3.68% at 2.02 (an event) when the registered rule gives 1.99 (not one).
 */
export function moveMultiple(d1: number | null, vol20: number | null | undefined, daysPerYear: 252 | 260 = 252): number | null {
  if (!fin(d1) || d1 <= -1 || !fin(vol20) || !(vol20 > 0)) return null;
  // vol20 is annualised x sqrt(252), a currency's x sqrt(260) (macro-markets.ts realizedVol, dataaudit3 B4): divide by
  // the same factor so the multiple is in daily sd, as registered (dataaudit4 M2).
  return Math.abs(Math.log(1 + d1)) / (vol20 / Math.sqrt(daysPerYear));
}

/** The markets the direction tests were scored on: the frozen breakout list's coins and futures (by board id and feed). */
export const DIRECTION_UNIVERSE: ReadonlySet<string> = new Set(breakoutForwardList.markets.filter((m) => m[3] !== "equity").flatMap(([id, yahoo]) => [id.toUpperCase(), yahoo.toUpperCase()]));

/** Whether a row is on the list the direction tests were scored on. */
export function inDirectionUniverse(r: Pick<AssetRow, "open" | "feed">): boolean {
  return DIRECTION_UNIVERSE.has(r.open.id.toUpperCase()) || (!!r.feed && DIRECTION_UNIVERSE.has(r.feed.toUpperCase()));
}

export function fromExtra(rows: readonly ExtraRow[], cls: ((r: ExtraRow) => AssetClass) | AssetClass, tested: ReadonlyMap<string, boolean> | null): AssetRow[] {
  return rows
    .filter((r) => r && r.changes && fin(r.changes.price))
    .map((r) => {
      const c = typeof cls === "function" ? cls(r) : cls;
      const peg = c === "currency" && /fixed to/i.test(r.name);
      // A currency on an unfinished day is judged on its last full day (tab-extras.server.ts `closed`).
      const full = r.closed && fin(r.closed.price) ? r.closed : null;
      const ch = full ?? r.changes;
      // The day's move against the spread of the 20 changes before it (dataaudit6 G13): the spread that includes the day
      // itself shrinks the multiple of a big move (a 5x day read about 3.4x). Older stored rows fall back as before.
      const unusual = peg ? null : moveMultiple(ch.d1, full ? (r.closedVol20Before ?? r.closedVol20 ?? r.vol20 ?? null) : (r.vol20Before ?? r.vol20 ?? null), c === "currency" ? 260 : 252);
      return {
        key: `x:${r.id}`,
        cls: c,
        symbol: r.symbol,
        name: r.name,
        feed: r.feed ?? null,
        open: { kind: "board", id: r.id },
        price: r.changes.price,
        d1: ch.d1,
        w1: ch.w1,
        m1: ch.m1,
        place52: peg ? null : ch.place52,
        unusual,
        unusualKind: unusual == null ? null : "move",
        lean: null,
        leanWhy: null,
        tested: tested && tested.has(r.feed.toUpperCase()) ? (tested.get(r.feed.toUpperCase()) as boolean) : null,
        hist: r.hist ?? null,
        peg,
        early: full ? r.changes.d1 : null,
      } satisfies AssetRow;
    });
}

export type StripLike = Record<string, Array<{ label: string; tone: "up" | "down" | "flat" | "missing" }>>;

/** The coin driver strip read as a lean: more groups pointing up than down, or the other way, or mixed. */
export function stripLean(items: StripLike[string] | undefined): { lean: AssetRow["lean"]; why: string | null } {
  if (!items?.length) return { lean: null, why: null };
  const up = items.filter((i) => i.tone === "up").map((i) => i.label);
  const down = items.filter((i) => i.tone === "down").map((i) => i.label);
  if (!up.length && !down.length) return { lean: null, why: null };
  const why = `${up.length ? `up: ${up.join(", ")}` : ""}${up.length && down.length ? "; " : ""}${down.length ? `down: ${down.join(", ")}` : ""}`;
  if (up.length > down.length) return { lean: "up", why };
  if (down.length > up.length) return { lean: "down", why };
  return { lean: "mixed", why };
}

/** Coins traded for at least this many dollars in 24 hours; thinner ones print wild moves on a few trades. */
export const MIN_COIN_TRADED = 1_000_000;

/** Two venues' 24-hour changes further apart than this are named on the row. */
export const VENUE_GAP = 0.05;

export function fromCoins(rows: readonly BoardRow[], strip: StripLike | null): AssetRow[] {
  const out: AssetRow[] = [];
  for (const r of rows) {
    if (!r || !(fin(r.traded) && r.traded >= MIN_COIN_TRADED)) continue;
    // tabs7-b: a Binance tokenised share (NVDAB) tracks a stock; it is not a coin.
    if (r.tokenised) continue;
    // The busier venue's 24 hours (until 2026-12-07 Coinbase's always: LINEA read -28.7% on $0.17M traded there while
    // Binance, with $1.9M, read +5.2%).
    const cbT = r.coinbase?.traded ?? 0;
    const bnT = r.binance?.traded ?? 0;
    const useBn = r.binance != null && fin(r.changeBinance) && (r.coinbase == null || !fin(r.changeCoinbase) || bnT > cbT);
    const side = useBn ? r.binance : (r.coinbase ?? r.binance);
    if (!side) continue;
    const d1 = useBn ? r.changeBinance : (r.changeCoinbase ?? r.changeBinance);
    const venues = fin(r.changeCoinbase) && fin(r.changeBinance) && Math.abs(r.changeCoinbase - r.changeBinance) >= VENUE_GAP ? { coinbase: r.changeCoinbase, binance: r.changeBinance, shown: useBn ? ("Binance" as const) : ("Coinbase" as const) } : null;
    // Coinbase alone gives a 30-day volume: today's coins traded against the 30-day daily average. Replaced by the
    // coin's own daily candles when they are read (withHistories), which also say when 30 days do not exist yet.
    const cb = r.coinbase;
    const today = cb && fin(cb.traded) && cb.last > 0 ? cb.traded / cb.last : null;
    const avg = cb && fin(cb.volume30d) && cb.volume30d > 0 ? cb.volume30d / 30 : null;
    const unusual = today != null && avg != null ? today / avg : null;
    const s = stripLean(strip?.[r.id] ?? strip?.[r.coin]);
    out.push({
      key: `c:${r.id}`,
      cls: "coin",
      symbol: r.coin,
      name: r.coin,
      open: { kind: "crypto", id: r.id },
      price: side.last,
      d1: fin(d1) ? d1 : null,
      w1: null,
      m1: null,
      place52: null,
      unusual,
      unusualKind: unusual == null ? null : "volume",
      lean: s.lean,
      leanWhy: s.why,
      tested: null,
      venues,
      vol24: today,
    });
  }
  return out;
}

/**
 * Joins each coin's own daily history (Coinbase daily candles, explosive-coin-history.server.ts) onto its row: the
 * readings, and the usual volume measured on the coin's last 30 full days. A coin with fewer than 30 days has no usual
 * volume yet (Coinbase's 30-day total of a coin listed a week ago is a week, not a usual month), so it is not unusual.
 */
export function withHistories(rows: readonly AssetRow[], hists: ReadonlyArray<HistReadings & { coin: string }> | null | undefined): AssetRow[] {
  if (!hists?.length) return [...rows];
  const by = new Map(hists.map((h) => [h.coin.toUpperCase(), h]));
  return rows.map((r) => {
    if (r.cls !== "coin" || r.open.kind !== "crypto") return r;
    const h = by.get(r.symbol.toUpperCase());
    if (!h || h.bars === 0) return r;
    const unusual = h.usualVol30 != null && h.usualVol30 > 0 && r.vol24 != null ? r.vol24 / h.usualVol30 : null;
    const short = h.usualVol30 == null;
    return { ...r, hist: h, unusual, unusualKind: unusual == null ? null : "volume", volumeDays: short ? h.bars : null };
  });
}

/** Most unusual first; rows with no measure last, by the size of the day's move. */
export function sortAssets(rows: readonly AssetRow[]): AssetRow[] {
  return [...rows].sort((a, b) => {
    if (a.unusual != null && b.unusual != null && a.unusual !== b.unusual) return b.unusual - a.unusual;
    if (a.unusual != null && b.unusual == null) return -1;
    if (a.unusual == null && b.unusual != null) return 1;
    return Math.abs(b.d1 ?? 0) - Math.abs(a.d1 ?? 0);
  });
}

const pct = (x: number, d = 1) => `${Math.abs(x * 100).toFixed(d)}%`;

/** One sentence: what it did and how unusual that is ("Up 8.2% today, 3.4 times its usual daily move; near its high for the year."). */
export function assetSentence(r: AssetRow): string {
  const parts: string[] = [];
  const span = r.cls === "coin" ? "in 24 hours" : r.early != null ? "on the last full day" : "on the day";
  if (fin(r.d1)) parts.push(`${r.d1 >= 0 ? "Up" : "Down"} ${pct(r.d1)} ${span}`);
  if (r.unusual != null && r.unusualKind === "move" && r.unusual >= 1.5) parts.push(`${r.unusual.toFixed(1)} times its usual daily move`);
  if (r.unusual != null && r.unusualKind === "volume" && r.unusual >= 1.5) parts.push(`on ${r.unusual.toFixed(1)} times its usual trading volume`);
  let s = parts.join(", ");
  if (fin(r.place52)) {
    const where = r.place52 >= 0.95 ? "at or near its high for the year" : r.place52 <= 0.05 ? "at or near its low for the year" : null;
    if (where) s += `${s ? "; " : ""}${where}`;
  }
  const notes: string[] = [];
  if (r.peg) notes.push("A fixed exchange rate: its day moves are quote noise, so it is never counted as unusual.");
  if (r.early != null && fin(r.early)) notes.push(`Today's early quote is ${r.early >= 0 ? "+" : "−"}${pct(r.early)} from that close; not a full day, not tested.`);
  if (r.venues) notes.push(`Coinbase ${r.venues.coinbase >= 0 ? "+" : "−"}${pct(r.venues.coinbase)}, Binance ${r.venues.binance >= 0 ? "+" : "−"}${pct(r.venues.binance)}: the venues disagree; ${r.venues.shown}'s is shown (more traded).`);
  if (r.volumeDays != null) notes.push(`Only ${r.volumeDays} ${r.volumeDays === 1 ? "day" : "days"} of trading history, too few for a usual volume (needs 30).`);
  if (!s && !notes.length) return "No move to report.";
  const head = s ? `${s[0].toUpperCase()}${s.slice(1)}.` : "";
  return [head, ...notes].filter(Boolean).join(" ");
}

/** Rows that look unusual right now: at least twice the usual move or volume, or at the year's edge. */
export function isUnusual(r: AssetRow): boolean {
  return (r.unusual != null && r.unusual >= 2) || (fin(r.place52) && (r.place52 >= 0.98 || r.place52 <= 0.02));
}

/** Joins the collector's round-3 readings onto the rows: coins by id ("SOL-USD"), futures by feed ("CL=F"). */
export function withReadings(rows: readonly AssetRow[], live: readonly AssetLiveRow[] | null | undefined): AssetRow[] {
  if (!live?.length) return [...rows];
  const by = new Map(live.map((x) => [x.id.toUpperCase(), x]));
  return rows.map((r) => {
    const id = r.open.id.toUpperCase();
    const hit = by.get(id) ?? (r.feed ? by.get(r.feed.toUpperCase()) : undefined) ?? null;
    return hit ? { ...r, x3: hit } : r;
  });
}

/** A row with a reading that passed its test, or the futures trend template: shown even when the day is quiet. */
export function hasTestedSignal(r: AssetRow, passed: (id: string, row: AssetRow) => boolean): boolean {
  if (r.tested === true) return true;
  const f = r.x3?.flags;
  if (!f) return false;
  return Object.entries(f).some(([id, on]) => on === true && passed(id, r));
}

// ------------------------------------------------------------------ up or down after an unusual move

/** The registered readings' inputs for a row: the collector's reading first, else the row's own history. */
export function rowInputs(r: AssetRow, vixPct: number | null): DirInputs {
  const x3 = r.x3?.reading ?? null;
  const h = x3 ? null : (r.hist ?? null);
  return {
    cls: r.cls,
    r1: fin(r.d1) ? r.d1 : null,
    r63: x3 ? x3.r63 : (h?.r63 ?? null),
    mom12: x3 ? x3.mom12 : (h?.mom12 ?? null),
    place52: r.cls === "coin" ? null : fin(r.place52) ? r.place52 : null,
    sd250: x3 ? x3.sd : (h?.sd250 ?? null),
    rvol: r.cls === "coin" ? (x3 ? x3.rvol : (h?.rvol ?? null)) : null,
    vixPct: fin(vixPct) ? vixPct : null,
  };
}

/** Where the row stands against the tests: on the scored list, and how much history (null: the collector's 272+). */
export function scopeOf(r: AssetRow): LeadScope {
  return { inScope: inDirectionUniverse(r), bars: r.x3 ? null : (r.hist?.bars ?? null), coin: r.cls === "coin" };
}

/** One row's direction readings (2026-12-07-explosive-direction-*): its inputs, each reading's vote and the tally. */
export function directionOf(r: AssetRow, vixPct: number | null): { x: DirInputs; votes: Votes; tally: Tally; isEvent: boolean; scope: LeadScope } {
  const x = rowInputs(r, vixPct);
  const votes = votesOf(x);
  return { x, votes, tally: tallyOf(votes, r.cls), isEvent: isUnusual(r) && fin(r.d1) && r.d1 !== 0, scope: scopeOf(r) };
}

/** Why a reading is not read for a row, in a few words. */
export function notReadWhy(r: AssetRow, id: "trend3m" | "year12" | "stretch" | "volume" | "place52" | "fear"): string {
  if (id === "fear") return "the VIX reading did not load";
  if (id === "place52") return r.peg ? "a fixed exchange rate" : "no year of closes";
  const h = r.x3 ? null : r.hist;
  if (!r.x3 && !h) return r.cls === "coin" && r.open.kind === "crypto" ? "no daily history read for this coin yet" : "the daily history did not load";
  const bars = h?.bars ?? DIR_RULE.minBars;
  const need = id === "trend3m" ? 64 : id === "year12" ? 253 : id === "stretch" ? 251 : 105;
  if (bars < need) return `too new: ${bars} ${r.cls === "coin" ? "days" : "sessions"} of history, needs ${need}`;
  if (id === "volume" && r.cls === "coin") return "no daily volume for this coin";
  return "too little history";
}

/** The list's order: rows with a tested lean, then unusual rows without one, then the rest; inside each, most unusual first. */
export function leadOrder(rows: readonly AssetRow[], leadOf: (r: AssetRow) => RowLead | undefined): AssetRow[] {
  const rank = (r: AssetRow) => {
    const l = leadOf(r);
    if (l?.trust === "passed") return 0;
    // By the move itself, not the lead's reason: a too-new coin with no unusual move is not "unusual".
    if (isUnusual(r)) return 1;
    return 2;
  };
  return sortAssets(rows).map((r, k) => ({ r, k, g: rank(r) })).sort((a, b) => a.g - b.g || a.k - b.k).map((x) => x.r);
}

/** "12 too new to read, 9 readings failed their test, ..." for the closed fold. */
export function reasonCounts(leads: ReadonlyArray<RowLead | undefined>): Array<{ reason: LeadReason; n: number; words: string }> {
  const m = new Map<LeadReason, number>();
  for (const l of leads) if (l && l.trust !== "passed") m.set(l.reason, (m.get(l.reason) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([reason, n]) => ({ reason, n, words: `${n} ${REASON_WORDS[reason]}` }));
}

/** The readings agree: at least two point one way and none the other. */
export function readingsAgree(t: Tally): boolean {
  return (t.up >= 2 && t.down === 0) || (t.down >= 2 && t.up === 0);
}

/** By the tally, most up first (up minus down), then the most unusual. */
export function sortByTally(rows: readonly AssetRow[], tallyFor: (r: AssetRow) => Tally): AssetRow[] {
  return [...rows].sort((a, b) => {
    const ta = tallyFor(a);
    const tb = tallyFor(b);
    return tb.up - tb.down - (ta.up - ta.down) || (b.unusual ?? 0) - (a.unusual ?? 0);
  });
}
